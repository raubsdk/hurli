//! Adapter for Hurl 8.1.0 JSON reports. Response bodies never become HTML.

use std::fs::File;
use std::io::Read;
use std::path::{Component, Path};

use serde::{Deserialize, Serialize};

/// A run result with bounded inline previews for the first sprint.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunResult {
    pub success: bool,
    pub exit_code: Option<i32>,
    pub diagnostics: String,
    pub entries: Vec<Entry>,
}

/// One Hurl entry; redirects remain separate calls within it.
#[derive(Deserialize, Serialize)]
pub struct Entry {
    pub index: usize,
    pub line: usize,
    pub time: u64,
    pub calls: Vec<Call>,
    pub asserts: Vec<Assertion>,
}

/// One HTTP exchange.
#[derive(Deserialize, Serialize)]
pub struct Call {
    pub request: Request,
    pub response: Response,
}

/// Request identity supplied by Hurl.
#[derive(Deserialize, Serialize)]
pub struct Request {
    pub method: String,
    pub url: String,
}

/// Duplicate headers are retained in wire order.
#[derive(Deserialize, Serialize)]
pub struct Header {
    pub name: String,
    pub value: String,
}

/// Response metadata and an optional bounded text preview.
#[derive(Deserialize, Serialize)]
pub struct Response {
    pub status: u32,
    pub headers: Vec<Header>,
    #[serde(skip_serializing)]
    pub body: Option<String>,
    #[serde(skip_deserializing)]
    pub preview: Option<String>,
    #[serde(skip_deserializing)]
    pub formatted: Option<String>,
    #[serde(skip_deserializing)]
    pub size: u64,
    #[serde(skip_deserializing)]
    pub truncated: bool,
    #[serde(skip_deserializing)]
    pub binary: bool,
}

/// The engine's assertion result and source location.
#[derive(Deserialize, Serialize)]
pub struct Assertion {
    pub success: bool,
    pub message: Option<String>,
    pub line: usize,
}

/// Report file envelope defined by the pinned engine.
#[derive(Deserialize)]
pub struct Report {
    pub entries: Vec<Entry>,
}

/// Load a report and bound the total body preview bytes passed through IPC.
pub fn read(directory: &Path) -> Result<Vec<Entry>, String> {
    let path = directory.join("report.json");
    if !path.exists() {
        return Ok(Vec::new());
    }
    let mut json = Vec::new();
    File::open(path)
        .map_err(|e| e.to_string())?
        .take(4 * 1024 * 1024 + 1)
        .read_to_end(&mut json)
        .map_err(|e| e.to_string())?;
    if json.len() > 4 * 1024 * 1024 {
        return Err("The response report exceeds the 4 MB Sprint 0 limit.".into());
    }
    let reports: Vec<Report> =
        serde_json::from_slice(&json).map_err(|e| format!("Could not read Hurl's report: {e}"))?;
    let mut entries: Vec<Entry> = reports
        .into_iter()
        .flat_map(|report| report.entries)
        .collect();
    let base = directory.canonicalize().map_err(|e| e.to_string())?;
    let mut remaining = 1024 * 1024;
    let mut formatting_remaining = 1024 * 1024;
    for entry in &mut entries {
        for call in &mut entry.calls {
            let response = &mut call.response;
            let Some(body) = &response.body else { continue };
            let relative = Path::new(body);
            if relative.is_absolute()
                || relative
                    .components()
                    .any(|part| !matches!(part, Component::Normal(_)))
            {
                return Err("Hurl returned an invalid response path.".into());
            }
            let path = base
                .join(relative)
                .canonicalize()
                .map_err(|e| e.to_string())?;
            if !path.starts_with(&base) {
                return Err("Hurl returned a response outside its report directory.".into());
            }
            let file = File::open(path).map_err(|e| e.to_string())?;
            response.size = file.metadata().map_err(|e| e.to_string())?.len();
            let limit = remaining.min(256 * 1024);
            let mut bytes = Vec::new();
            file.take(limit as u64)
                .read_to_end(&mut bytes)
                .map_err(|e| e.to_string())?;
            remaining -= bytes.len();
            response.truncated = response.size > bytes.len() as u64;
            // Only allow an incomplete UTF-8 code point at a clipped preview boundary.
            let valid = match std::str::from_utf8(&bytes) {
                Ok(_) => Some(bytes.len()),
                Err(e) if response.truncated && e.error_len().is_none() => Some(e.valid_up_to()),
                Err(_) => None,
            };
            response.binary = valid.is_none() || bytes.contains(&0);
            if !response.binary {
                response.preview =
                    Some(String::from_utf8_lossy(&bytes[..valid.unwrap_or(0)]).into_owned());
                // Only format complete JSON. Keep the original preview available as Raw.
                if !response.truncated
                    && let Ok(value) = serde_json::from_slice::<serde_json::Value>(&bytes)
                    && let Ok(formatted) = serde_json::to_string_pretty(&value)
                    && formatted.len() <= formatting_remaining
                {
                    formatting_remaining -= formatted.len();
                    response.formatted = Some(formatted);
                }
            }
        }
    }
    Ok(entries)
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use std::fs;

    /// Writes a report in the pinned engine's shape: an array of file results whose responses point into `store/`.
    pub fn report(entries: serde_json::Value, bodies: &[(&str, &[u8])]) -> tempfile::TempDir {
        let directory = tempfile::tempdir().unwrap();
        fs::create_dir(directory.path().join("store")).unwrap();
        for (name, bytes) in bodies {
            fs::write(directory.path().join("store").join(name), bytes).unwrap();
        }
        fs::write(directory.path().join("report.json"), serde_json::json!([{ "entries": entries }]).to_string()).unwrap();
        directory
    }

    pub fn call(status: u32, headers: serde_json::Value, body: Option<&str>) -> serde_json::Value {
        serde_json::json!({
            "request": { "method": "GET", "url": "http://localhost/" },
            "response": { "status": status, "headers": headers, "body": body },
        })
    }

    #[test]
    pub fn reads_bodies_duplicate_headers_assertions_and_every_entry() {
        let directory = report(
            serde_json::json!([
                {
                    "index": 1, "line": 1, "time": 12,
                    "calls": [call(200, serde_json::json!([{ "name": "X-Example", "value": "one" }, { "name": "X-Example", "value": "two" }]), Some("store/a.json"))],
                    "asserts": [{ "success": false, "message": "expected 201", "line": 2 }],
                },
                { "index": 2, "line": 4, "time": 3, "calls": [call(204, serde_json::json!([]), None)], "asserts": [] },
            ]),
            &[("a.json", "{\"message\":\"café 🚀\"}\n".as_bytes())],
        );
        let entries = read(directory.path()).unwrap();
        assert_eq!(entries.len(), 2);
        let response = &entries[0].calls[0].response;
        assert_eq!((response.status, response.size, response.truncated, response.binary), (200, 25, false, false));
        assert_eq!(response.preview.as_deref(), Some("{\"message\":\"café 🚀\"}\n"));
        assert_eq!(response.headers.iter().map(|h| h.value.as_str()).collect::<Vec<_>>(), ["one", "two"]);
        assert_eq!(entries[0].asserts[0].message.as_deref(), Some("expected 201"));
        assert_eq!(entries[1].calls[0].response.status, 204);
        assert!(entries[1].calls[0].response.preview.is_none());
    }

    #[test]
    pub fn flags_binary_clips_large_bodies_and_refuses_paths_outside_the_report() {
        let large = "é".repeat(200 * 1024); // 400 KB, clipped mid code point at 256 KB
        let directory = report(
            serde_json::json!([{
                "index": 1, "line": 1, "time": 1,
                "calls": [call(200, serde_json::json!([]), Some("store/binary")), call(200, serde_json::json!([]), Some("store/large"))],
                "asserts": [],
            }]),
            &[("binary", &[0, 159, 146, 150]), ("large", large.as_bytes())],
        );
        let entries = read(directory.path()).unwrap();
        assert!(entries[0].calls[0].response.binary);
        assert!(entries[0].calls[0].response.preview.is_none());
        let clipped = &entries[0].calls[1].response;
        assert!(clipped.truncated && !clipped.binary);
        assert_eq!(clipped.preview.as_ref().unwrap().len(), 256 * 1024);

        let escape = report(
            serde_json::json!([{ "index": 1, "line": 1, "time": 1, "calls": [call(200, serde_json::json!([]), Some("../secret"))], "asserts": [] }]),
            &[],
        );
        assert!(read(escape.path()).err().unwrap().contains("invalid response path"));
    }
}
