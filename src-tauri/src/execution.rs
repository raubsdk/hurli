//! Runs the current editor snapshot with explicit, user-triggered execution.

use std::collections::HashMap;
use std::ffi::OsStr;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::sync::{Arc, Mutex};

use tauri_plugin_dialog::DialogExt;
use tauri_plugin_fs::FsExt;
use tokio::sync::watch;

use crate::environments;
use crate::process;
use crate::report::{self, RunResult};

/// Runs in progress, keyed by run ID, so different files run at once; each has its own cancel, time limits and
/// report folder. A saved file has at most one run (`path`); the UI also keeps Send from starting a second.
/// Finished runs keep their report folder, keyed by run ID, so the UI can read and save whole bodies; the UI
/// releases them, and exit clears the rest.
#[derive(Default)]
pub struct Runner {
    pub active: Arc<Mutex<HashMap<String, Running>>>,
    pub runs: Mutex<HashMap<String, RunFolder>>,
}

/// Where a shown run's bodies are: its temporary folder (deleted on release), or a saved run in the response history
/// (see history.rs; release only forgets it).
pub enum RunFolder {
    Temporary(tempfile::TempDir),
    Kept(std::path::PathBuf),
}

impl RunFolder {
    pub fn path(&self) -> &Path {
        match self {
            Self::Temporary(folder) => folder.path(),
            Self::Kept(path) => path,
        }
    }
}

/// Cancellation is registered before either sidecar starts.
pub struct Running {
    /// The saved file being run; None for an untitled request.
    pub path: Option<std::path::PathBuf>,
    pub cancel: watch::Sender<bool>,
}

impl Runner {
    /// Asks every run to stop (app exit); each reaps its engine and drops its entry when it ends.
    pub fn cancel_all(&self) -> bool {
        self.active.lock().map(|active| {
            active.values().for_each(|run| { let _ = run.cancel.send(true); });
            !active.is_empty()
        }).unwrap_or(false)
    }

    pub fn is_running(&self) -> Result<bool, String> {
        Ok(!self.active.lock().map_err(|_| "Run state unavailable")?.is_empty())
    }
}

/// Removes its run from the registry even if the command future is dropped.
pub struct Lease {
    pub active: Arc<Mutex<HashMap<String, Running>>>,
    pub id: String,
}

impl Drop for Lease {
    fn drop(&mut self) {
        if let Ok(mut active) = self.active.lock() {
            active.remove(&self.id);
        }
    }
}

/// Cancel one run by its ID; an unknown or finished ID does nothing.
#[tauri::command]
pub fn cancel_run(id: String, runner: tauri::State<'_, Runner>) -> Result<(), String> {
    let active = runner.active.lock().map_err(|_| "Run state unavailable")?;
    if let Some(run) = active.get(&id) {
        let _ = run.cancel.send(true);
    }
    Ok(())
}

/// Authorize where the snapshot runs, then run it without writing it. Referenced files resolve from that folder:
/// a saved file's own folder (`path`), an unsaved request's collection root (`directory`), or, with neither,
/// an empty scratch folder. `environment` is an id from `list_environments` for the collection at `root`.
#[tauri::command]
pub async fn run_hurl(
    app: tauri::AppHandle,
    runner: tauri::State<'_, Runner>,
    id: String,
    path: Option<String>,
    directory: Option<String>,
    source: String,
    root: Option<String>,
    environment: Option<String>,
    to_entry: Option<usize>,
    from_entry: Option<usize>,
    history: Option<bool>,
) -> Result<RunResult, String> {
    if source.len() > 2 * 1024 * 1024 {
        return Err("The source exceeds the 2 MB editor limit.".into());
    }
    let scratch = tempfile::Builder::new().prefix("hurli-scratch-").tempdir().map_err(|e| e.to_string())?;
    let mut file = None;
    let directory = match (path, directory) {
        (Some(path), _) => {
            let path = Path::new(&path).canonicalize().map_err(|_| "The source file is missing or unreadable")?;
            if !path.is_file() || !app.fs_scope().is_allowed(&path) {
                return Err("Open this file's collection folder before running it.".into());
            }
            let parent = path.parent().ok_or("The source file has no parent directory")?.to_path_buf();
            file = Some(path);
            parent
        }
        (None, Some(directory)) => {
            let directory = Path::new(&directory).canonicalize().map_err(|_| "The collection folder is missing or unreadable")?;
            if !directory.is_dir() || !app.fs_scope().is_allowed(&directory) {
                return Err("Open the collection folder again before running this request.".into());
            }
            directory
        }
        (None, None) => scratch.path().to_path_buf(),
    };
    let directory = directory.as_path();
    let environment = match (root, environment) {
        (Some(root), Some(id)) => {
            let root = Path::new(&root).canonicalize().map_err(|_| "The collection folder is missing or unreadable")?;
            if !root.is_dir() || !app.fs_scope().is_allowed(&root) {
                return Err("Open the collection folder again before running with an environment.".into());
            }
            Some((root, id))
        }
        (None, Some(_)) => return Err("Open a collection to use its environments.".into()),
        _ => None,
    };
    let (sender, mut cancel) = watch::channel(false);
    {
        let mut active = runner.active.lock().map_err(|_| "Run state unavailable")?;
        if active.contains_key(&id) || (file.is_some() && active.values().any(|run| run.path == file)) {
            return Err("This file is already running. Cancel it or wait for it to finish.".into());
        }
        active.insert(id.clone(), Running { path: file.clone(), cancel: sender });
    }
    let _lease = Lease { active: Arc::clone(&runner.active), id: id.clone() };
    let environment = environment.as_ref().map(|(root, id)| (root.as_path(), id.as_str()));
    let entries = to_entry.map(|to| (from_entry.unwrap_or(1), to));
    let (result, folder) = run_snapshot(directory, &source, environment, entries, &mut cancel).await?;
    // A saved file's run goes into the response history when it's on. Losing that copy never fails the run.
    let mut result = result;
    if let (Some(true), Some(file)) = (history, file) {
        let base = crate::history::base(&app)?;
        let (run, key) = (folder.path().to_path_buf(), id.clone());
        let (back, kept) = tauri::async_runtime::spawn_blocking(move || {
            let kept = crate::history::keep(&base, &file, &key, &result, &run);
            (result, kept)
        }).await.map_err(|e| e.to_string())?;
        if let Err(error) = kept { eprintln!("Response history: {error}"); }
        result = back;
    }
    runner.runs.lock().map_err(|_| "Run state unavailable")?.insert(id, RunFolder::Temporary(folder));
    Ok(result)
}

/// The temp-folder names of runs (`run_snapshot`) and untitled requests' scratch folders (`run_hurl`).
pub const RUN_FOLDERS: &[&str] = &["hurli-run-", "hurli-scratch-"];

/// Deletes folders a crash left in `directory` whose names start with one of `prefixes`: run and scratch folders
/// (normally they go when their run is released or the app exits; they can hold response bodies and environment
/// secrets) and delete backups (`documents::sweep_deleted`). Only folders untouched for `age` go, so another Hurli
/// window's live runs and undos stay. ponytail: one day; lower it if leftovers matter sooner.
pub fn sweep_stale(directory: &Path, prefixes: &[&str], age: std::time::Duration) -> usize {
    let Ok(entries) = std::fs::read_dir(directory) else { return 0 };
    entries
        .flatten()
        .filter(|entry| {
            let name = entry.file_name();
            let name = name.to_string_lossy();
            prefixes.iter().any(|prefix| name.starts_with(prefix))
                && entry.file_type().is_ok_and(|kind| kind.is_dir())
                && entry.metadata().and_then(|metadata| metadata.modified()).is_ok_and(|modified| modified.elapsed().is_ok_and(|elapsed| elapsed >= age))
        })
        .filter(|entry| std::fs::remove_dir_all(entry.path()).is_ok())
        .count()
}

/// Resolves a response body of a kept run.
pub fn kept_body(runner: &Runner, run: &str, body: &str) -> Result<std::path::PathBuf, String> {
    let runs = runner.runs.lock().map_err(|_| "Run state unavailable")?;
    let folder = runs.get(run).ok_or("This response is no longer available. Send the request again.")?;
    report::body_path(&folder.path().join("report"), body)
}

/// Up to `length` bytes of a body from `offset`, as raw bytes: no JSON encoding and no UTF-8 decoding.
#[tauri::command]
pub fn read_body(runner: tauri::State<'_, Runner>, run: String, body: String, offset: u64, length: u64) -> Result<tauri::ipc::Response, String> {
    let mut file = std::fs::File::open(kept_body(&runner, &run, &body)?).map_err(|e| e.to_string())?;
    file.seek(SeekFrom::Start(offset)).map_err(|e| e.to_string())?;
    let mut bytes = Vec::new();
    file.take(length.min(16 * 1024 * 1024)).read_to_end(&mut bytes).map_err(|e| e.to_string())?;
    Ok(tauri::ipc::Response::new(bytes))
}

/// Copies a body's original bytes to a file the user picks in the native save dialog, or, given its `encoding`, the
/// body with that Content-Encoding undone (all of it: the viewer's limit doesn't apply). False when they cancel.
#[tauri::command]
pub async fn save_body(app: tauri::AppHandle, runner: tauri::State<'_, Runner>, run: String, body: String, name: String, encoding: Option<String>) -> Result<bool, String> {
    let source = kept_body(&runner, &run, &body)?;
    let (sender, receiver) = tokio::sync::oneshot::channel();
    app.dialog().file().set_file_name(name).save_file(move |path| { let _ = sender.send(path); });
    let Some(destination) = receiver.await.map_err(|_| "The save dialog closed unexpectedly.")? else { return Ok(false) };
    let destination = destination.into_path().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || match encoding {
        Some(encoding) => crate::decoding::decode_to(&source, &encoding, &destination, u64::MAX).map(|_| ()),
        None => std::fs::copy(source, destination).map(|_| ()).map_err(|e| e.to_string()),
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| format!("Could not save the response: {e}"))?;
    Ok(true)
}

/// Deletes a finished run's report folder once the UI no longer shows it.
#[tauri::command]
pub fn release_run(runner: tauri::State<'_, Runner>, run: String) -> Result<(), String> {
    runner.runs.lock().map_err(|_| "Run state unavailable")?.remove(&run);
    Ok(())
}

/// A syntax problem hurlfmt found: its message and, when it names one, the source line (1-based).
#[derive(serde::Serialize, Debug)]
pub struct Diagnostic {
    pub line: Option<usize>,
    pub message: String,
}

/// Validates `source` with hurlfmt only: nothing is formatted, written or sent. None when the source is valid.
pub async fn check(source: &str) -> Result<Option<Diagnostic>, String> {
    if source.len() > 2 * 1024 * 1024 {
        return Ok(None);
    }
    let (_sender, mut cancel) = watch::channel(false);
    let output = process::execute(
        "hurlfmt",
        &[OsStr::new("--no-color"), OsStr::new("--out"), OsStr::new("json")],
        &std::env::temp_dir(),
        source,
        &mut cancel,
    )
    .await?;
    if output.status.success() {
        return Ok(None);
    }
    let line = report::classify(true, output.status.code(), &output.stderr).and_then(|failure| failure.line);
    Ok(Some(Diagnostic { line, message: output.stderr.trim().to_string() }))
}

/// The visual editor's validation (S4.5), separate from runs so it never needs a run slot.
#[tauri::command]
pub async fn check_hurl(source: String) -> Result<Option<Diagnostic>, String> {
    check(&source).await
}

/// Execute a snapshot after the command has authorized its source directory, with an environment `(root, id)` if
/// one is chosen, and only the entries `(from, to)` (1-based, inclusive) when given. Returns the result, with secret
/// values masked, and the report folder holding its response bodies.
pub async fn run_snapshot(
    directory: &Path,
    source: &str,
    environment: Option<(&Path, &str)>,
    entries: Option<(usize, usize)>,
    cancel: &mut watch::Receiver<bool>,
) -> Result<(RunResult, tempfile::TempDir), String> {
    let temporary = tempfile::Builder::new()
        .prefix("hurli-run-")
        .tempdir()
        .map_err(|e| e.to_string())?;
    // hurlfmt validates syntax and exports an AST. It never rewrites the source.
    let formatted = process::execute(
        "hurlfmt",
        &[
            OsStr::new("--no-color"),
            OsStr::new("--out"),
            OsStr::new("json"),
        ],
        directory,
        source,
        cancel,
    )
    .await?;
    if !formatted.status.success() {
        return Ok((RunResult {
            success: false,
            exit_code: formatted.status.code(),
            failure: report::classify(true, formatted.status.code(), &formatted.stderr),
            diagnostics: formatted.stderr,
            entries: Vec::new(),
        }, temporary));
    }
    let ast: serde_json::Value = serde_json::from_slice(&formatted.stdout)
        .map_err(|_| "Could not read hurlfmt's syntax result")?;
    if let Some(entries) = ast["entries"].as_array() {
        for entry in entries {
            if let Some(options) = entry["request"]["options"].as_array()
                && options.iter().any(|option| option["name"] == "output")
            {
                return Err("Remove the output option before sending. Hurli displays responses without writing to your collection.".into());
            }
        }
    }
    let report_path = temporary.path().join("report");
    let null = if cfg!(windows) { "NUL" } else { "/dev/null" };
    let prepared = match environment {
        Some((root, id)) => {
            // The keychain can block, or ask the user for access, so it's read off the async workers.
            let (account, name) = (root.to_path_buf(), id.to_string());
            let keychain = tokio::task::spawn_blocking(move || crate::keychain::values(&account, &name)).await.map_err(|e| e.to_string())??;
            Some(environments::prepare(root, id, temporary.path(), &keychain)?)
        }
        None => None,
    };
    let mut arguments: Vec<&OsStr> = Vec::new();
    if let Some(path) = prepared.as_ref().and_then(|prepared| prepared.variables.as_ref()) {
        arguments.extend([OsStr::new("--variables-file"), path.as_os_str()]);
    }
    if let Some(path) = prepared.as_ref().and_then(|prepared| prepared.secrets.as_ref()) {
        arguments.extend([OsStr::new("--secrets-file"), path.as_os_str()]);
    }
    // "Run to here" is entries 1..=N, so a flow can be checked up to one request; "Run only this request" is N..=N.
    // Hurl's report keeps each entry's own index either way.
    let (from, to) = entries.map(|(from, to)| (from.to_string(), to.to_string())).unzip();
    if let Some(from) = from.as_ref().filter(|from| from.as_str() != "1") {
        arguments.extend([OsStr::new("--from-entry"), OsStr::new(from.as_str())]);
    }
    if let Some(to) = &to {
        arguments.extend([OsStr::new("--to-entry"), OsStr::new(to.as_str())]);
    }
    let output = process::execute(
        "hurl",
        &[
            &arguments[..],
            &[OsStr::new("--no-color"),
            OsStr::new("--connect-timeout"),
            OsStr::new("10"),
            OsStr::new("--max-time"),
            OsStr::new("30"),
            OsStr::new("--file-root"),
            directory.as_os_str(),
            OsStr::new("--report-json"),
            report_path.as_os_str(),
            OsStr::new("--output"),
            OsStr::new(null)],
        ].concat(),
        directory,
        source,
        cancel,
    )
    .await;
    // The run folder outlives the run (it holds the bodies); the merged secrets must not.
    if let Some(path) = prepared.as_ref().and_then(|prepared| prepared.secrets.as_ref()) {
        let _ = std::fs::remove_file(path);
    }
    let output = output?;
    let mut result = RunResult {
        success: output.status.success(),
        exit_code: output.status.code(),
        failure: report::classify(false, output.status.code(), &output.stderr),
        diagnostics: output.stderr,
        entries: report::read(&report_path)?,
    };
    if let Some(prepared) = &prepared {
        environments::mask_result(&mut result, &prepared.secret_values);
    }
    Ok((result, temporary))
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::time::Duration;

    #[tokio::test]
    pub async fn malformed_source_returns_diagnostics_without_a_request() {
        let directory = tempfile::tempdir().unwrap();
        let (_sender, mut cancel) = watch::channel(false);
        let (result, _folder) = run_snapshot(directory.path(), "GET\nHTTP not-a-status\n", None, None, &mut cancel)
            .await
            .unwrap();
        assert!(!result.success);
        assert!(!result.diagnostics.is_empty());
        assert!(result.entries.is_empty());
        assert_eq!(std::fs::read_dir(directory.path()).unwrap().count(), 0);
    }

    #[tokio::test]
    pub async fn rejects_output_option_without_writing() {
        let directory = tempfile::tempdir().unwrap();
        let (_sender, mut cancel) = watch::channel(false);
        let error = run_snapshot(
            directory.path(),
            "GET http://127.0.0.1:1\n[Options]\noutput: overwritten.txt\n",
            None,
            None,
            &mut cancel,
        )
        .await
        .err()
        .unwrap();
        assert!(error.contains("output option"));
        assert_eq!(std::fs::read_dir(directory.path()).unwrap().count(), 0);
    }

    /// S6.6: two runs in flight at once; cancelling one leaves the other running, and its result intact.
    #[tokio::test]
    pub async fn concurrent_runs_cancel_independently() {
        let slow = TcpListener::bind("127.0.0.1:0").unwrap();
        let fast = TcpListener::bind("127.0.0.1:0").unwrap();
        let (slow_address, fast_address) = (slow.local_addr().unwrap(), fast.local_addr().unwrap());
        let (slow_seen, slow_received) = tokio::sync::oneshot::channel();
        let (fast_seen, fast_received) = tokio::sync::oneshot::channel();
        let (cancelled, cancel_done) = std::sync::mpsc::channel::<()>();
        let slow_server = std::thread::spawn(move || {
            let (mut stream, _) = slow.accept().unwrap();
            stream.set_read_timeout(Some(Duration::from_secs(10))).unwrap();
            let mut buffer = [0; 4096];
            assert!(stream.read(&mut buffer).unwrap() > 0);
            slow_seen.send(()).unwrap();
            assert_eq!(stream.read(&mut buffer).unwrap(), 0); // closed by the cancel
        });
        let fast_server = std::thread::spawn(move || {
            let (mut stream, _) = fast.accept().unwrap();
            stream.set_read_timeout(Some(Duration::from_secs(10))).unwrap();
            let mut buffer = [0; 4096];
            assert!(stream.read(&mut buffer).unwrap() > 0);
            fast_seen.send(()).unwrap();
            // Answer only after the other run has been cancelled, so both were in flight together.
            cancel_done.recv_timeout(Duration::from_secs(10)).unwrap();
            stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok").unwrap();
        });
        let (slow_directory, fast_directory) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let (slow_cancel, mut slow_receiver) = watch::channel(false);
        let (_fast_cancel, mut fast_receiver) = watch::channel(false);
        let slow_source = format!("GET http://{slow_address}/\n");
        let fast_source = format!("GET http://{fast_address}/\nHTTP 200\n");
        let slow_run = run_snapshot(slow_directory.path(), &slow_source, None, None, &mut slow_receiver);
        let fast_run = run_snapshot(fast_directory.path(), &fast_source, None, None, &mut fast_receiver);
        let control = async {
            slow_received.await.unwrap();
            fast_received.await.unwrap();
            slow_cancel.send(true).unwrap();
        };
        let (slow_result, fast_result, ()) = tokio::join!(slow_run, fast_run, async {
            control.await;
            // The slow run's engine is reaped before the fast server answers.
            tokio::time::sleep(Duration::from_millis(200)).await;
            cancelled.send(()).unwrap();
        });
        assert!(slow_result.err().unwrap().contains("cancelled"));
        let (result, folder) = fast_result.unwrap();
        assert!(result.success);
        let body = result.entries[0].calls[0].response.body.as_deref().unwrap();
        assert_eq!(std::fs::read(report::body_path(&folder.path().join("report"), body).unwrap()).unwrap(), b"ok");
        slow_server.join().unwrap();
        fast_server.join().unwrap();
    }

    /// Crash leftovers older than the age go; fresh ones and anything not Hurli's stay.
    #[test]
    pub fn sweeps_only_stale_run_folders() {
        let directory = tempfile::tempdir().unwrap();
        for name in ["hurli-run-old", "hurli-scratch-old", "hurli-run-new", "other-run-old"] {
            std::fs::create_dir(directory.path().join(name)).unwrap();
            std::fs::write(directory.path().join(name).join("secret"), "x").unwrap();
        }
        std::fs::write(directory.path().join("hurli-run-file"), "not a folder").unwrap();
        let old = std::time::SystemTime::now() - Duration::from_secs(2 * 24 * 3600);
        for name in ["hurli-run-old", "hurli-scratch-old", "other-run-old"] {
            std::fs::File::open(directory.path().join(name)).unwrap().set_modified(old).unwrap();
        }
        assert_eq!(sweep_stale(directory.path(), RUN_FOLDERS, Duration::from_secs(24 * 3600)), 2);
        let mut left: Vec<_> = std::fs::read_dir(directory.path()).unwrap().map(|entry| entry.unwrap().file_name().into_string().unwrap()).collect();
        left.sort();
        assert_eq!(left, ["hurli-run-file", "hurli-run-new", "other-run-old"]);
    }

    /// The referenced-file contract: Hurl (with `--file-root` set to the request's folder) sends files from that folder
    /// and below, and refuses `..`, absolute paths, symlinks and templated paths that lead out of it, before sending
    /// anything. Nothing listens on port 1, so a file it accepts fails as a connection error instead.
    #[tokio::test]
    pub async fn sends_only_files_inside_the_request_folder() {
        let temporary = tempfile::tempdir().unwrap();
        let base = temporary.path().canonicalize().unwrap();
        let folder = base.join("collection");
        std::fs::create_dir_all(folder.join("data")).unwrap();
        std::fs::write(base.join("outside.txt"), "secret").unwrap();
        std::fs::write(folder.join("data/inside.txt"), "ok").unwrap();
        let outside = base.join("outside.txt");
        #[cfg(unix)]
        std::os::unix::fs::symlink(&outside, folder.join("link.txt")).unwrap();
        let (_sender, mut cancel) = watch::channel(false);
        let mut cases = vec![
            ("file,data/inside.txt;".to_string(), "connection"),
            ("file,../outside.txt;".to_string(), "file"),
            (format!("file,{};", outside.display()), "file"),
            ("[Multipart]\npart: file,../outside.txt;".to_string(), "file"),
        ];
        if cfg!(unix) { cases.push(("file,link.txt;".to_string(), "file")); }
        for (body, expected) in cases {
            let source = format!("POST http://127.0.0.1:1/\n{body}\n");
            let (result, _folder) = run_snapshot(&folder, &source, None, None, &mut cancel).await.unwrap();
            assert_eq!(result.failure.map(|failure| failure.kind), Some(expected), "{body}");
        }
    }

    /// "Run only this request": entry 2 of 3 alone, reported under its own index.
    #[tokio::test]
    pub async fn runs_one_entry_alone() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut buffer = [0; 4096];
            let read = stream.read(&mut buffer).unwrap();
            let request = String::from_utf8_lossy(&buffer[..read]).to_string();
            stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").unwrap();
            request
        });
        let directory = tempfile::tempdir().unwrap();
        let source = format!("GET http://{address}/first\n\nGET http://{address}/second\nHTTP 200\n\nGET http://{address}/third\n");
        let (_sender, mut cancel) = watch::channel(false);
        let (result, _folder) = run_snapshot(directory.path(), &source, None, Some((2, 2)), &mut cancel).await.unwrap();
        assert!(result.success);
        assert_eq!(result.entries.iter().map(|entry| entry.index).collect::<Vec<_>>(), [2]);
        assert!(server.join().unwrap().starts_with("GET /second "));
    }

    /// The registry: cancel reaches only its run, a lease removes only its own entry, and exit cancels all.
    #[test]
    pub fn registry_tracks_runs_by_id() {
        let runner = Runner::default();
        let (first, first_cancel) = watch::channel(false);
        let (second, second_cancel) = watch::channel(false);
        runner.active.lock().unwrap().insert("a".into(), Running { path: None, cancel: first });
        runner.active.lock().unwrap().insert("b".into(), Running { path: None, cancel: second });
        let lease = Lease { active: Arc::clone(&runner.active), id: "a".into() };
        if let Some(run) = runner.active.lock().unwrap().get("b") { run.cancel.send(true).unwrap(); }
        assert!(!*first_cancel.borrow() && *second_cancel.borrow());
        drop(lease);
        assert_eq!(runner.active.lock().unwrap().keys().collect::<Vec<_>>(), ["b"]);
        assert!(runner.is_running().unwrap());
        assert!(runner.cancel_all());
        runner.active.lock().unwrap().clear();
        assert!(!runner.is_running().unwrap() && !runner.cancel_all());
    }

    #[tokio::test]
    pub async fn runs_unsaved_snapshot_cancels_and_retries() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let (accepted, received) = tokio::sync::oneshot::channel();
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(10)))
                .unwrap();
            let mut buffer = [0; 4096];
            assert!(stream.read(&mut buffer).unwrap() > 0);
            accepted.send(()).unwrap();
            // Cancellation must close the socket, not merely update the UI.
            assert_eq!(stream.read(&mut buffer).unwrap(), 0);
            let (mut stream, _) = listener.accept().unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(10)))
                .unwrap();
            assert!(stream.read(&mut buffer).unwrap() > 0);
            stream
                .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok")
                .unwrap();
        });
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("request.hurl");
        std::fs::write(&path, "# original on disk\n").unwrap();
        let source = format!("GET http://{address}/\nHTTP 200\n");
        let (sender, mut cancel) = watch::channel(false);
        let execution = run_snapshot(directory.path(), &source, None, None, &mut cancel);
        let cancellation = async {
            received.await.unwrap();
            sender.send(true).unwrap();
        };
        let (result, ()) = tokio::join!(execution, cancellation);
        assert!(result.err().unwrap().contains("cancelled"));
        let (_sender, mut cancel) = watch::channel(false);
        let (result, folder) = run_snapshot(directory.path(), &source, None, None, &mut cancel)
            .await
            .unwrap();
        assert!(result.success);
        let body = result.entries[0].calls[0].response.body.as_deref().unwrap();
        let body = report::body_path(&folder.path().join("report"), body).unwrap();
        assert_eq!(std::fs::read(body).unwrap(), b"ok");
        assert_eq!(
            std::fs::read_to_string(path).unwrap(),
            "# original on disk\n"
        );
        assert_eq!(std::fs::read_dir(directory.path()).unwrap().count(), 1);
        server.join().unwrap();
    }

    #[tokio::test]
    pub async fn sends_environment_values_and_masks_secrets_in_results() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            stream.set_read_timeout(Some(Duration::from_secs(10))).unwrap();
            let mut request = Vec::new();
            let mut buffer = [0; 4096];
            while !request.windows(4).any(|window| window == b"\r\n\r\n") {
                let read = stream.read(&mut buffer).unwrap();
                assert!(read > 0);
                request.extend_from_slice(&buffer[..read]);
            }
            let request = String::from_utf8(request).unwrap();
            let authorization = request.lines().find_map(|line| line.strip_prefix("authorization: ").or(line.strip_prefix("Authorization: "))).unwrap().to_string();
            let response = format!("HTTP/1.1 200 OK\r\nX-Echo: {authorization}\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok");
            stream.write_all(response.as_bytes()).unwrap();
            request
        });
        let root = tempfile::tempdir().unwrap();
        std::fs::write(root.path().join(".env"), format!("host={address}\npath=shared\n")).unwrap();
        std::fs::write(root.path().join(".env.production"), "path=prod\n").unwrap();
        std::fs::write(root.path().join(".env.secrets"), "token=general-value\n").unwrap();
        std::fs::write(root.path().join(".env.secrets.production"), "token=s3cr3t-value\n").unwrap();
        let source = "GET http://{{host}}/{{path}}?t={{token}}\nAuthorization: Bearer {{token}}\nHTTP 200\n[Captures]\necho: header \"X-Echo\"\n[Asserts]\nheader \"X-Echo\" == \"nope\"\n";
        let (_sender, mut cancel) = watch::channel(false);
        let base = root.path().canonicalize().unwrap();
        let (result, folder) = run_snapshot(&base, source, Some((&base, "production")), None, &mut cancel).await.unwrap();
        let request = server.join().unwrap();
        // The environment's own values, with its secret overriding the shared one, reached the wire.
        assert!(request.starts_with("GET /prod?t=s3cr3t-value "), "{request}");
        assert!(request.contains("Bearer s3cr3t-value"), "{request}");
        // Nothing shown to the user carries the secret, and the merged secrets file is gone.
        assert!(!result.success);
        let call = &result.entries[0].calls[0];
        assert_eq!(result.entries[0].captures[0].name, "echo");
        let shown = format!("{} {} {:?} {:?} {}", result.diagnostics, call.request.url,
            call.response.headers.iter().map(|header| &header.value).collect::<Vec<_>>(),
            result.entries[0].asserts.iter().map(|assertion| &assertion.message).collect::<Vec<_>>(),
            result.entries[0].captures[0].value);
        assert!(!shown.contains("s3cr3t-value") && shown.contains("***"), "{shown}");
        assert!(!folder.path().join("secrets.env").exists());
        assert!(folder.path().join("variables.env").exists());
    }

    #[tokio::test]
    pub async fn checks_syntax_without_running_or_formatting() {
        assert!(check("GET http://localhost\nAccept: x\n").await.unwrap().is_none());
        let diagnostic = check("GET http://localhost\nHTTP 200\n[Asserts]\nstatus ==\n").await.unwrap().unwrap();
        assert_eq!(diagnostic.line, Some(4), "{diagnostic:?}");
        assert!(!diagnostic.message.is_empty());
    }
}
