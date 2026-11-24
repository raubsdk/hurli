//! Runs the current editor snapshot with explicit, user-triggered execution.

use std::collections::HashMap;
use std::ffi::OsStr;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::sync::{Arc, Mutex};

use tauri_plugin_dialog::DialogExt;
use tauri_plugin_fs::FsExt;
use tokio::sync::watch;

use crate::process;
use crate::report::{self, RunResult};

/// Only one run can own the engine at a time. Finished runs keep their report folder, keyed by run ID,
/// so the UI can read and save whole bodies; the UI releases them, and exit clears the rest.
#[derive(Default)]
pub struct Runner {
    pub active: Arc<Mutex<Option<Running>>>,
    pub runs: Mutex<HashMap<String, tempfile::TempDir>>,
}

/// Cancellation is registered before either sidecar starts.
pub struct Running {
    pub id: String,
    pub cancel: watch::Sender<bool>,
}

/// Release the run slot even if its command future is dropped.
pub struct Lease {
    pub active: Arc<Mutex<Option<Running>>>,
}

impl Drop for Lease {
    fn drop(&mut self) {
        if let Ok(mut active) = self.active.lock() {
            active.take();
        }
    }
}

/// Cancel only the caller's current run; stale requests cannot cancel a newer run.
#[tauri::command]
pub fn cancel_run(id: String, runner: tauri::State<'_, Runner>) -> Result<(), String> {
    let active = runner.active.lock().map_err(|_| "Run state unavailable")?;
    if let Some(run) = active.as_ref().filter(|run| run.id == id) {
        let _ = run.cancel.send(true);
    }
    Ok(())
}

/// Authorize where the snapshot runs, then run it without writing it. Referenced files resolve from that folder:
/// a saved file's own folder (`path`), an unsaved request's collection root (`directory`), or, with neither,
/// an empty scratch folder.
#[tauri::command]
pub async fn run_hurl(
    app: tauri::AppHandle,
    runner: tauri::State<'_, Runner>,
    id: String,
    path: Option<String>,
    directory: Option<String>,
    source: String,
) -> Result<RunResult, String> {
    if source.len() > 2 * 1024 * 1024 {
        return Err("The source exceeds the 2 MB editor limit.".into());
    }
    let scratch = tempfile::Builder::new().prefix("hurli-scratch-").tempdir().map_err(|e| e.to_string())?;
    let directory = match (path, directory) {
        (Some(path), _) => {
            let path = Path::new(&path).canonicalize().map_err(|_| "The source file is missing or unreadable")?;
            if !path.is_file() || !app.fs_scope().is_allowed(&path) {
                return Err("Open this file's collection folder before running it.".into());
            }
            path.parent().ok_or("The source file has no parent directory")?.to_path_buf()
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
    let (sender, mut cancel) = watch::channel(false);
    {
        let mut active = runner.active.lock().map_err(|_| "Run state unavailable")?;
        if active.is_some() {
            return Err("A request is already running. Cancel it or wait for it to finish.".into());
        }
        *active = Some(Running { id: id.clone(), cancel: sender });
    }
    let _lease = Lease {
        active: Arc::clone(&runner.active),
    };
    let (result, folder) = run_snapshot(directory, &source, &mut cancel).await?;
    runner.runs.lock().map_err(|_| "Run state unavailable")?.insert(id, folder);
    Ok(result)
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

/// Copies a body's original bytes to a file the user picks in the native save dialog. False when they cancel.
#[tauri::command]
pub async fn save_body(app: tauri::AppHandle, runner: tauri::State<'_, Runner>, run: String, body: String, name: String) -> Result<bool, String> {
    let source = kept_body(&runner, &run, &body)?;
    let (sender, receiver) = tokio::sync::oneshot::channel();
    app.dialog().file().set_file_name(name).save_file(move |path| { let _ = sender.send(path); });
    let Some(destination) = receiver.await.map_err(|_| "The save dialog closed unexpectedly.")? else { return Ok(false) };
    let destination = destination.into_path().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || std::fs::copy(source, destination))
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

/// Execute a snapshot after the command has authorized its source directory.
/// Returns the result and the report folder holding its response bodies.
pub async fn run_snapshot(
    directory: &Path,
    source: &str,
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
    let output = process::execute(
        "hurl",
        &[
            OsStr::new("--no-color"),
            OsStr::new("--connect-timeout"),
            OsStr::new("10"),
            OsStr::new("--max-time"),
            OsStr::new("30"),
            OsStr::new("--file-root"),
            directory.as_os_str(),
            OsStr::new("--report-json"),
            report_path.as_os_str(),
            OsStr::new("--output"),
            OsStr::new(null),
        ],
        directory,
        source,
        cancel,
    )
    .await?;
    let entries = report::read(&report_path)?;
    Ok((RunResult {
        success: output.status.success(),
        exit_code: output.status.code(),
        failure: report::classify(false, output.status.code(), &output.stderr),
        diagnostics: output.stderr,
        entries,
    }, temporary))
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
        let (result, _folder) = run_snapshot(directory.path(), "GET\nHTTP not-a-status\n", &mut cancel)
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
            &mut cancel,
        )
        .await
        .err()
        .unwrap();
        assert!(error.contains("output option"));
        assert_eq!(std::fs::read_dir(directory.path()).unwrap().count(), 0);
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
        let execution = run_snapshot(directory.path(), &source, &mut cancel);
        let cancellation = async {
            received.await.unwrap();
            sender.send(true).unwrap();
        };
        let (result, ()) = tokio::join!(execution, cancellation);
        assert!(result.err().unwrap().contains("cancelled"));
        let (_sender, mut cancel) = watch::channel(false);
        let (result, folder) = run_snapshot(directory.path(), &source, &mut cancel)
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
}
