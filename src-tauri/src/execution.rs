//! Runs the current editor snapshot with explicit, user-triggered execution.

use std::ffi::OsStr;
use std::path::Path;
use std::sync::{Arc, Mutex};

use tauri_plugin_fs::FsExt;
use tokio::sync::watch;

use crate::process;
use crate::report::{self, RunResult};

/// Only one run can own the engine at a time in Sprint 0.
#[derive(Default)]
pub struct Runner {
    pub active: Arc<Mutex<Option<Running>>>,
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

/// Authorize the source path, then run its unsaved UTF-8 snapshot without writing it.
#[tauri::command]
pub async fn run_hurl(
    app: tauri::AppHandle,
    runner: tauri::State<'_, Runner>,
    id: String,
    path: String,
    source: String,
) -> Result<RunResult, String> {
    if source.len() > 2 * 1024 * 1024 {
        return Err("The source exceeds the 2 MB editor limit.".into());
    }
    let path = Path::new(&path)
        .canonicalize()
        .map_err(|_| "The source file is missing or unreadable")?;
    if !path.is_file() || !app.fs_scope().is_allowed(&path) {
        return Err("Open this file's collection folder before running it.".into());
    }
    let directory = path
        .parent()
        .ok_or("The source file has no parent directory")?;
    let (sender, mut cancel) = watch::channel(false);
    {
        let mut active = runner.active.lock().map_err(|_| "Run state unavailable")?;
        if active.is_some() {
            return Err("A request is already running. Cancel it or wait for it to finish.".into());
        }
        *active = Some(Running { id, cancel: sender });
    }
    let _lease = Lease {
        active: Arc::clone(&runner.active),
    };
    run_snapshot(directory, &source, &mut cancel).await
}

/// Execute a snapshot after the command has authorized its source directory.
pub async fn run_snapshot(
    directory: &Path,
    source: &str,
    cancel: &mut watch::Receiver<bool>,
) -> Result<RunResult, String> {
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
        return Ok(RunResult {
            success: false,
            exit_code: formatted.status.code(),
            diagnostics: formatted.stderr,
            entries: Vec::new(),
        });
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
    let temporary = tempfile::Builder::new()
        .prefix("hurli-run-")
        .tempdir()
        .map_err(|e| e.to_string())?;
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
            OsStr::new("--max-filesize"),
            OsStr::new("10485760"),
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
    Ok(RunResult {
        success: output.status.success(),
        exit_code: output.status.code(),
        diagnostics: output.stderr,
        entries,
    })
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
        let result = run_snapshot(directory.path(), "GET\nHTTP not-a-status\n", &mut cancel)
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
        let result = run_snapshot(directory.path(), &source, &mut cancel)
            .await
            .unwrap();
        assert!(result.success);
        assert_eq!(
            result.entries[0].calls[0].response.preview.as_deref(),
            Some("ok")
        );
        assert_eq!(
            std::fs::read_to_string(path).unwrap(),
            "# original on disk\n"
        );
        assert_eq!(std::fs::read_dir(directory.path()).unwrap().count(), 1);
        server.join().unwrap();
    }
}
