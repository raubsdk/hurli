//! Bounded, cancellable execution of the two bundled engines; never use PATH.

use std::io;
use std::path::{Path, PathBuf};
use std::process::{ExitStatus, Stdio};
use std::time::Duration;

use tokio::io::{AsyncRead, AsyncReadExt, AsyncWriteExt};
use tokio::process::{ChildStdin, Command};
use tokio::sync::watch;

/// Output captured from one engine invocation.
pub struct Output {
    pub status: ExitStatus,
    pub stdout: Vec<u8>,
    pub stderr: String,
}

/// Resolve a known sidecar, using Tauri's adjacent-executable packaging layout.
pub fn binary(name: &str) -> Result<PathBuf, String> {
    if !matches!(name, "hurl" | "hurlfmt") {
        return Err("Unknown engine".into());
    }
    let suffix = if cfg!(windows) { ".exe" } else { "" };
    let executable = std::env::current_exe().map_err(|e| e.to_string())?;
    let adjacent = executable
        .parent()
        .ok_or("Cannot locate bundled engines")?
        .join(format!("{name}{suffix}"));
    let path = if adjacent.is_file() {
        adjacent
    } else if cfg!(debug_assertions) {
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("binaries")
            .join(format!("{name}-{}{suffix}", env!("HURLI_TARGET")))
    } else {
        adjacent
    };
    if !path.is_file() {
        return Err(
            "LAUNCH: The bundled Hurl engine is missing. Reinstall Hurli; in development, install the engines and restart.".into(),
        );
    }
    Ok(path)
}

/// Read at most `limit` bytes. A cap violation stops the engine instead of buffering forever.
pub async fn bounded(reader: impl AsyncRead + Unpin, limit: usize) -> io::Result<Vec<u8>> {
    let mut output = Vec::new();
    reader
        .take(limit as u64 + 1)
        .read_to_end(&mut output)
        .await?;
    if output.len() > limit {
        return Err(io::Error::other(
            "Engine output exceeded the Sprint 0 limit",
        ));
    }
    Ok(output)
}

/// Close stdin after sending the immutable source snapshot.
pub async fn input(mut stdin: ChildStdin, source: &str) -> io::Result<()> {
    if let Err(error) = stdin.write_all(source.as_bytes()).await {
        // A syntax error can close stdin early; keep collecting its diagnostics.
        if error.kind() == io::ErrorKind::BrokenPipe {
            return Ok(());
        }
        return Err(error);
    }
    stdin.shutdown().await
}

/// Execute an argv array with a wall-clock deadline, cancellation, and bounded pipes.
pub async fn execute(
    name: &str,
    arguments: &[&std::ffi::OsStr],
    directory: &Path,
    source: &str,
    cancel: &mut watch::Receiver<bool>,
) -> Result<Output, String> {
    // Errors that end a run before Hurl reports are prefixed with a kind the UI reads: CANCELLED, LIMIT or LAUNCH.
    if *cancel.borrow() {
        return Err("CANCELLED: Run cancelled.".into());
    }
    let mut command = Command::new(binary(name)?);
    command
        .args(arguments)
        .current_dir(directory)
        .env("NO_COLOR", "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    // Engine flags are owned by Hurli, not inherited from the launching terminal.
    for (key, _) in std::env::vars_os() {
        if key.to_string_lossy().starts_with("HURL_") {
            command.env_remove(key);
        }
    }
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    let mut child = command
        .spawn()
        .map_err(|e| format!("LAUNCH: Could not start the bundled {name}: {e}"))?;
    let stdin = child.stdin.take().ok_or("Engine stdin unavailable")?;
    let stdout = child.stdout.take().ok_or("Engine stdout unavailable")?;
    let stderr = child.stderr.take().ok_or("Engine stderr unavailable")?;
    let result = tokio::select! {
        result = async {
            tokio::try_join!(input(stdin, source), bounded(stdout, 8 * 1024 * 1024), bounded(stderr, 64 * 1024), child.wait())
        } => result.map_err(|e| format!("Engine stopped: {e}")),
        _ = cancel.changed() => Err("CANCELLED: Run cancelled.".into()),
        _ = tokio::time::sleep(Duration::from_secs(60)) => Err("LIMIT: Hurli stopped the run after 60 seconds.".into()),
    };
    match result {
        Ok(((), stdout, stderr, status)) => Ok(Output {
            status,
            stdout,
            stderr: String::from_utf8_lossy(&stderr).into_owned(),
        }),
        Err(error) => {
            let _ = child.kill().await;
            let _ = child.wait().await;
            Err(error)
        }
    }
}
