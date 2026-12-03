//! Response history, off unless the user turns it on (Settings). Each run of a saved file is copied from its temporary
//! report folder into Hurli's app-data folder, never the collection: the result as the UI got it (secrets already
//! masked) and the bodies it names, each up to BODY_LIMIT. Hurl's own report.json, the merged variables and the
//! secrets file are not copied.
//!
//! Layout: `history/<hash of the file's path>/<milliseconds>-<run id>/{result.json, report/…}`. A file keeps its last
//! PER_FILE runs, and all files together at most TOTAL bytes, oldest dropped first. A renamed or moved file starts a
//! new history.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use serde_json::Value;
use tauri::Manager;

use crate::execution::{RunFolder, Runner};
use crate::report::{self, RunResult};

pub const BODY_LIMIT: u64 = 64 * 1024 * 1024;
pub const PER_FILE: usize = 20;
pub const TOTAL: u64 = 1024 * 1024 * 1024;

pub fn base(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("history"))
}

/// A file's history folder. FNV-1a of its path: std's hasher may change between Rust releases.
fn folder(base: &Path, file: &Path) -> PathBuf {
    let hash = file.to_string_lossy().bytes().fold(0xcbf2_9ce4_8422_2325_u64, |hash, byte| (hash ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3));
    base.join(format!("{hash:016x}"))
}

/// Copies a finished run into `file`'s history, then drops what's past the limits. A body over BODY_LIMIT is left out
/// and its response marked `notKept`.
pub fn keep(base: &Path, file: &Path, id: &str, result: &RunResult, run: &Path) -> Result<(), String> {
    let at = SystemTime::now().duration_since(UNIX_EPOCH).map_err(|e| e.to_string())?.as_millis();
    let history = folder(base, file);
    let destination = history.join(format!("{at:013}-{id}"));
    let report = run.join("report");
    let mut value = serde_json::to_value(result).map_err(|e| e.to_string())?;
    let mut bodies = Vec::new();
    for response in responses(&mut value) {
        if let Some(body) = response["body"].as_str().map(str::to_string) {
            if response["size"].as_u64().unwrap_or(0) > BODY_LIMIT {
                response["body"] = Value::Null;
                response["notKept"] = Value::Bool(true);
            } else {
                bodies.push(body);
            }
        }
        // The decoded copy is already cut at the viewer limit, which is BODY_LIMIT.
        if let Some(decoded) = response["decoded"]["body"].as_str() {
            bodies.push(decoded.to_string());
        }
    }
    let copy = || -> Result<(), String> {
        for body in &bodies {
            let target = destination.join("report").join(body);
            fs::create_dir_all(target.parent().ok_or("Invalid body path")?).map_err(|e| e.to_string())?;
            fs::copy(report::body_path(&report, body)?, target).map_err(|e| e.to_string())?;
        }
        fs::write(destination.join("result.json"), value.to_string()).map_err(|e| e.to_string())
    };
    if let Err(error) = copy() {
        let _ = fs::remove_dir_all(&destination);
        return Err(error);
    }
    prune(base, &history);
    Ok(())
}

fn responses(value: &mut Value) -> impl Iterator<Item = &mut Value> {
    value["entries"].as_array_mut().into_iter().flatten()
        .flat_map(|entry| entry["calls"].as_array_mut().into_iter().flatten())
        .map(|call| &mut call["response"])
}

/// A file's saved runs, oldest first: (milliseconds, run id, folder).
fn runs(history: &Path) -> Vec<(u64, String, PathBuf)> {
    let mut runs: Vec<_> = fs::read_dir(history).into_iter().flatten().flatten()
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            let (at, id) = name.split_once('-')?;
            Some((at.parse().ok()?, id.to_string(), entry.path()))
        })
        .collect();
    runs.sort();
    runs
}

fn size(path: &Path) -> u64 {
    fs::read_dir(path).into_iter().flatten().flatten().map(|entry| match entry.file_type() {
        Ok(kind) if kind.is_dir() => size(&entry.path()),
        _ => entry.metadata().map(|metadata| metadata.len()).unwrap_or(0),
    }).sum()
}

/// Keeps `history`'s newest PER_FILE runs, then the newest runs of every file within TOTAL.
fn prune(base: &Path, history: &Path) {
    let mine = runs(history);
    for (_, _, path) in &mine[..mine.len().saturating_sub(PER_FILE)] {
        let _ = fs::remove_dir_all(path);
    }
    let mut all: Vec<_> = fs::read_dir(base).into_iter().flatten().flatten().flat_map(|entry| runs(&entry.path())).collect();
    all.sort();
    let mut total: u64 = all.iter().map(|(_, _, path)| size(path)).sum();
    for (_, _, path) in &all {
        if total <= TOTAL { break; }
        total -= size(path);
        let _ = fs::remove_dir_all(path);
    }
}

/// One saved run, for the history menu.
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Saved {
    pub id: String,
    /// Milliseconds since the Unix epoch.
    pub at: u64,
    pub success: bool,
    /// The last response's status.
    pub status: Option<u64>,
    pub failure: Option<String>,
}

/// A file's saved runs, newest first.
pub fn list(base: &Path, file: &Path) -> Vec<Saved> {
    runs(&folder(base, file)).into_iter().rev().filter_map(|(at, id, path)| {
        let result: Value = serde_json::from_slice(&fs::read(path.join("result.json")).ok()?).ok()?;
        let status = result["entries"].as_array()?.iter().rev()
            .find_map(|entry| entry["calls"].as_array()?.last()?["response"]["status"].as_u64());
        Some(Saved { id, at, success: result["success"].as_bool()?, status, failure: result["failure"]["kind"].as_str().map(str::to_string) })
    }).collect()
}

/// A saved run's folder and result.
pub fn open(base: &Path, file: &Path, id: &str) -> Result<(PathBuf, u64, Value), String> {
    let (at, _, path) = runs(&folder(base, file)).into_iter().find(|(_, run, _)| run == id)
        .ok_or("That run is no longer in the history.")?;
    let result = serde_json::from_slice(&fs::read(path.join("result.json")).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    Ok((path, at, result))
}

fn file(path: &str) -> Result<PathBuf, String> {
    Path::new(path).canonicalize().map_err(|_| "The file is missing, so its history can't be found.".into())
}

#[tauri::command]
pub async fn list_history(app: tauri::AppHandle, path: String) -> Result<Vec<Saved>, String> {
    let (base, file) = (base(&app)?, file(&path)?);
    tauri::async_runtime::spawn_blocking(move || list(&base, &file)).await.map_err(|e| e.to_string())
}

/// Opens a saved run for the response pane: its bodies read like a live run's, under the returned id.
#[tauri::command]
pub async fn open_history(app: tauri::AppHandle, runner: tauri::State<'_, Runner>, path: String, id: String) -> Result<Value, String> {
    let (base, file) = (base(&app)?, file(&path)?);
    let run = id.clone();
    let (folder, at, result) = tauri::async_runtime::spawn_blocking(move || open(&base, &file, &run)).await.map_err(|e| e.to_string())??;
    let key = format!("history-{id}");
    runner.runs.lock().map_err(|_| "Run state unavailable")?.insert(key.clone(), RunFolder::Kept(folder));
    Ok(serde_json::json!({ "id": key, "at": at, "result": result }))
}

#[tauri::command]
pub async fn clear_history(app: tauri::AppHandle) -> Result<(), String> {
    let base = base(&app)?;
    tauri::async_runtime::spawn_blocking(move || match fs::remove_dir_all(&base) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(format!("Could not clear the response history: {error}")),
        _ => Ok(()),
    }).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use crate::report::tests::{call, report};

    #[test]
    pub fn keeps_results_and_small_bodies_and_drops_old_runs() {
        let run = tempfile::tempdir().unwrap();
        let store = report(serde_json::json!([{
            "index": 1, "line": 1, "time": 1,
            "calls": [call(200, serde_json::json!([]), Some("store/small")), call(404, serde_json::json!([]), Some("store/large"))],
            "asserts": [],
        }]), &[("small", &b"ok"[..]), ("large", &b"big"[..])]);
        fs::rename(store.path(), run.path().join("report")).unwrap();
        let mut result = RunResult { success: true, exit_code: Some(0), diagnostics: String::new(), entries: report::read(&run.path().join("report")).unwrap(), failure: None };
        result.entries[0].calls[1].response.size = BODY_LIMIT + 1; // stands in for a body over the limit

        let base = tempfile::tempdir().unwrap();
        let file = Path::new("/collection/a.hurl");
        keep(base.path(), file, "first", &result, run.path()).unwrap();
        let saved = list(base.path(), file);
        assert_eq!(saved.len(), 1);
        assert_eq!((saved[0].id.as_str(), saved[0].success, saved[0].status), ("first", true, Some(404)));
        let (path, _, value) = open(base.path(), file, "first").unwrap();
        let calls = &value["entries"][0]["calls"];
        assert_eq!(fs::read(path.join("report/store/small")).unwrap(), b"ok");
        assert_eq!((calls[1]["response"]["body"].is_null(), calls[1]["response"]["notKept"].as_bool()), (true, Some(true)));
        assert!(!path.join("report/store/large").exists() && !path.join("report/report.json").exists());
        assert!(list(base.path(), Path::new("/collection/b.hurl")).is_empty());
        assert!(open(base.path(), file, "missing").is_err());

        // Only the newest PER_FILE runs stay.
        for index in 0..PER_FILE + 2 {
            std::thread::sleep(std::time::Duration::from_millis(2)); // distinct timestamps
            keep(base.path(), file, &format!("run{index}"), &result, run.path()).unwrap();
        }
        let saved = list(base.path(), file);
        assert_eq!(saved.len(), PER_FILE);
        assert_eq!(saved[0].id, format!("run{}", PER_FILE + 1));
        assert!(saved.iter().all(|run| run.id != "first" && run.id != "run0"));
    }
}
