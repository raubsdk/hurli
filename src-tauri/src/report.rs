//! Adapter for Hurl 8.1.0 JSON reports. Response bodies never become HTML.

use std::fs::File;
use std::io::Read;
use std::path::{Component, Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::decoding;

/// A run result. Bodies stay in the run's report folder; the UI reads them with `read_body`.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunResult {
    pub success: bool,
    pub exit_code: Option<i32>,
    pub diagnostics: String,
    pub entries: Vec<Entry>,
    /// Why the run failed; None when it passed.
    pub failure: Option<Failure>,
}

/// A failed run's cause, from the engine's exit code and the curl error code in its diagnostics.
#[derive(Debug, PartialEq, Serialize)]
pub struct Failure {
    /// syntax, assertion, timeout, tls, connection, dns, variable, file, runtime or engine.
    pub kind: &'static str,
    /// The source line Hurl points at, when it names one.
    pub line: Option<usize>,
}

/// Classifies a finished engine. Observed against Hurl 8.1.0: exit 2 is a parse error, 4 an assertion failure and
/// 3 a runtime error whose diagnostics carry libcurl's code, e.g. "(7) Failed to connect…" or "(28) Operation timed out…".
pub fn classify(formatter: bool, code: Option<i32>, diagnostics: &str) -> Option<Failure> {
    if code == Some(0) {
        return None;
    }
    // "  --> -:4:5" names the source line; the source arrives on stdin, hence "-".
    let line = diagnostics.lines().find_map(|text| text.trim_start().strip_prefix("--> -:")?.split(':').next()?.parse().ok());
    let curl = diagnostics.lines().filter(|text| text.trim_start().starts_with('|')).find_map(|text| {
        let (_, rest) = text.split_once('(')?;
        let (number, after) = rest.split_once(')')?;
        if after.starts_with(' ') { number.parse::<u32>().ok() } else { None }
    });
    let kind = match (formatter, code) {
        (true, _) | (false, Some(2)) => "syntax",
        (false, Some(4)) => "assertion",
        // "error: Undefined variable … you must set the variable name": no environment or capture gives it a value.
        (false, Some(3)) if diagnostics.lines().any(|text| text.trim_start().starts_with("error: Undefined variable")) => "variable",
        // "error: Unauthorized file access": a body or multipart file outside --file-root (the request's own folder).
        // Hurl refuses `..`, absolute paths, symlinks and templated paths that lead out of it.
        (false, Some(3)) if diagnostics.lines().any(|text| text.trim_start().starts_with("error: Unauthorized file access")) => "file",
        (false, Some(3)) => match curl {
            Some(28) => "timeout",
            Some(5 | 6) => "dns",
            Some(7) => "connection",
            Some(35 | 51 | 53 | 54 | 58 | 59 | 60 | 64 | 66 | 77 | 80 | 82 | 83 | 90 | 91 | 98) => "tls",
            _ => "runtime", // captures, filters, missing files and other non-transfer errors
        },
        _ => "engine",
    };
    Some(Failure { kind, line })
}

/// One Hurl entry; redirects remain separate calls within it.
#[derive(Deserialize, Serialize)]
pub struct Entry {
    pub index: usize,
    pub line: usize,
    pub time: u64,
    pub calls: Vec<Call>,
    pub asserts: Vec<Assertion>,
    /// Values the entry captured, for the requests after it. Hurl writes `redact` captures as `***`.
    #[serde(default)]
    pub captures: Vec<Capture>,
}

/// One captured value, as text: a string as itself, anything else (number, list, object) as JSON.
#[derive(Deserialize, Serialize)]
pub struct Capture {
    pub name: String,
    #[serde(deserialize_with = "as_text")]
    pub value: String,
}

fn as_text<'de, D: serde::Deserializer<'de>>(deserializer: D) -> Result<String, D::Error> {
    Ok(match serde_json::Value::deserialize(deserializer)? {
        serde_json::Value::String(text) => text,
        other => other.to_string(),
    })
}

/// One HTTP exchange.
#[derive(Deserialize, Serialize)]
pub struct Call {
    pub request: Request,
    pub response: Response,
    pub timings: Option<Timings>,
}

/// libcurl's phase marks for one call: cumulative microseconds from its start. `app_connect` is 0 without TLS.
#[derive(Deserialize, Serialize)]
#[serde(rename_all(serialize = "camelCase"))]
pub struct Timings {
    pub name_lookup: u64,
    pub connect: u64,
    pub app_connect: u64,
    pub pre_transfer: u64,
    pub start_transfer: u64,
    pub total: u64,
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

/// Response metadata. `body` is the body file's path inside the run's report folder, as Hurl wrote it.
#[derive(Deserialize, Serialize)]
pub struct Response {
    pub status: u32,
    pub headers: Vec<Header>,
    pub body: Option<String>,
    #[serde(skip_deserializing)]
    pub size: u64,
    /// The start of the body isn't UTF-8 text (after decoding, when it was decoded). The UI also checks the rest as it reads.
    #[serde(skip_deserializing)]
    pub binary: bool,
    /// The body with its Content-Encoding undone, for the viewer; `body` stays the bytes as received.
    #[serde(skip_deserializing)]
    pub decoded: Option<Decoded>,
    /// Why the Content-Encoding couldn't be undone; the viewer then shows the bytes as received.
    #[serde(skip_deserializing)]
    pub undecoded: Option<String>,
}

/// A decoded copy of a body, written beside it in the report folder and cut at the viewer limit.
#[derive(Serialize)]
pub struct Decoded {
    /// Its path inside the report folder; read it with `read_body` like `body`.
    pub body: String,
    /// The Content-Encoding undone, e.g. "br" or "gzip, br".
    pub encoding: String,
    pub size: u64,
    /// False when decoding stopped at the viewer limit with more to come.
    pub complete: bool,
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

/// Resolves a body path from the report strictly inside the report folder.
pub fn body_path(directory: &Path, relative: &str) -> Result<PathBuf, String> {
    let base = directory.canonicalize().map_err(|e| e.to_string())?;
    let relative = Path::new(relative);
    if relative.is_absolute() || relative.components().any(|part| !matches!(part, Component::Normal(_))) {
        return Err("Hurl returned an invalid response path.".into());
    }
    let path = base.join(relative).canonicalize().map_err(|e| e.to_string())?;
    if !path.starts_with(&base) {
        return Err("Hurl returned a response outside its report directory.".into());
    }
    Ok(path)
}

/// Load a report's metadata. Bodies are not read beyond a short sniff, whatever their size.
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
        // ponytail: metadata only (headers, asserts); bodies are separate files. Raise if a huge workflow hits it.
        return Err("Hurl's report metadata exceeds 4 MB.".into());
    }
    let reports: Vec<Report> =
        serde_json::from_slice(&json).map_err(|e| format!("Could not read Hurl's report: {e}"))?;
    let mut entries: Vec<Entry> = reports
        .into_iter()
        .flat_map(|report| report.entries)
        .collect();
    for entry in &mut entries {
        for call in &mut entry.calls {
            let response = &mut call.response;
            let Some(body) = &response.body else { continue };
            let path = body_path(directory, body)?;
            response.size = path.metadata().map_err(|e| e.to_string())?.len();
            // Every Content-Encoding header, in order: two headers mean the same as one listing both.
            let encoding = response.headers.iter().filter(|header| header.name.eq_ignore_ascii_case("content-encoding")).map(|header| header.value.trim()).collect::<Vec<_>>().join(", ");
            let mut sniffed = path.clone();
            if encoding.split(',').any(|coding| !matches!(coding.trim().to_ascii_lowercase().as_str(), "" | "identity")) {
                let name = format!("{body}.decoded");
                let destination = directory.join(&name);
                match decoding::decode_to(&path, &encoding, &destination, decoding::VIEW_LIMIT) {
                    Ok((size, complete)) => {
                        response.decoded = Some(Decoded { body: name, encoding, size, complete });
                        sniffed = destination;
                    }
                    Err(reason) => response.undecoded = Some(reason),
                }
            }
            let file = File::open(sniffed).map_err(|e| e.to_string())?;
            let mut start = Vec::new();
            file.take(64 * 1024).read_to_end(&mut start).map_err(|e| e.to_string())?;
            // An incomplete code point at the end of the sniff is text cut short, not binary.
            response.binary = start.contains(&0) || std::str::from_utf8(&start).is_err_and(|e| e.error_len().is_some());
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
            "timings": { "begin_call": "2026-11-23T22:40:30.431135Z", "end_call": "2026-11-23T22:40:30.432310Z", "name_lookup": 75, "connect": 341, "app_connect": 0, "pre_transfer": 413, "start_transfer": 1140, "total": 1147 },
        })
    }

    #[test]
    pub fn classifies_failures_from_exit_codes_and_curl_codes() {
        let undefined = "error: Undefined variable\n  --> -:1:26\n   |\n 1 | GET http://a/{{nope}}\n   |                          ^^^^ you must set the variable nope\n";
        assert_eq!(classify(false, Some(3), undefined).map(|failure| (failure.kind, failure.line)), Some(("variable", Some(1))));
        let unauthorized = "error: Unauthorized file access\n  --> -:2:6\n   |\n 2 | file,../a.txt;\n   |      ^^^^^^^^ unauthorized access to file ../a.txt, check --file-root option\n";
        assert_eq!(classify(false, Some(3), unauthorized).map(|failure| (failure.kind, failure.line)), Some(("file", Some(2))));
        // Diagnostics as Hurl 8.1.0 prints them, written inline.
        let curl = |line: usize, code: u32, message: &str| format!("error: HTTP connection\n  --> -:{line}:5\n   |\n {line} | GET http://127.0.0.1/\n   |     ^^^^ ({code}) {message}\n   |\n");
        assert_eq!(classify(false, Some(0), ""), None);
        assert_eq!(classify(true, Some(1), "error: Parsing method\n  --> -:1:1\n"), Some(Failure { kind: "syntax", line: Some(1) }));
        let assertion = "error: Assert status code\n  --> -:2:6\n   |\n 2 | HTTP 201\n   |      ^^^ actual value is <200>\n";
        assert_eq!(classify(false, Some(4), assertion), Some(Failure { kind: "assertion", line: Some(2) }));
        assert_eq!(classify(false, Some(3), &curl(4, 7, "Failed to connect to 127.0.0.1 port 1 after 0 ms: Couldn't connect to server")), Some(Failure { kind: "connection", line: Some(4) }));
        assert_eq!(classify(false, Some(3), &curl(1, 28, "Operation timed out after 1 milliseconds with 0 bytes received")).unwrap().kind, "timeout");
        assert_eq!(classify(false, Some(3), &curl(1, 35, "LibreSSL/3.3.6: error:1404B42E:SSL routines:ST_CONNECT:tlsv1 alert protocol version")).unwrap().kind, "tls");
        assert_eq!(classify(false, Some(3), &curl(1, 6, "Could not resolve host: example.invalid")).unwrap().kind, "dns");
        assert_eq!(classify(false, Some(3), "error: File read access\n  --> -:1:10\n").unwrap().kind, "runtime");
        assert_eq!(classify(false, Some(1), "error: unexpected argument").unwrap().kind, "engine");
    }

    #[test]
    pub fn reads_bodies_duplicate_headers_assertions_and_every_entry() {
        let directory = report(
            serde_json::json!([
                {
                    "index": 1, "line": 1, "time": 12,
                    "calls": [call(200, serde_json::json!([{ "name": "X-Example", "value": "one" }, { "name": "X-Example", "value": "two" }]), Some("store/a.json"))],
                    "asserts": [{ "success": false, "message": "expected 201", "line": 2 }],
                    "captures": [{ "name": "token", "value": "abc" }, { "name": "count", "value": 3 }],
                },
                { "index": 2, "line": 4, "time": 3, "calls": [call(204, serde_json::json!([]), None)], "asserts": [] },
            ]),
            &[("a.json", "{\"message\":\"café 🚀\"}\n".as_bytes())],
        );
        let entries = read(directory.path()).unwrap();
        assert_eq!(entries.len(), 2);
        let response = &entries[0].calls[0].response;
        assert_eq!((response.status, response.size, response.binary), (200, 25, false));
        assert_eq!(fs::read(body_path(directory.path(), response.body.as_deref().unwrap()).unwrap()).unwrap(), "{\"message\":\"café 🚀\"}\n".as_bytes());
        assert_eq!(response.headers.iter().map(|h| h.value.as_str()).collect::<Vec<_>>(), ["one", "two"]);
        assert_eq!(entries[0].asserts[0].message.as_deref(), Some("expected 201"));
        assert_eq!(entries[0].captures.iter().map(|c| (c.name.as_str(), c.value.as_str())).collect::<Vec<_>>(), [("token", "abc"), ("count", "3")]);
        assert!(entries[1].captures.is_empty());
        let timings = entries[0].calls[0].timings.as_ref().unwrap();
        assert_eq!((timings.name_lookup, timings.start_transfer, timings.total), (75, 1140, 1147));
        assert_eq!(entries[1].calls[0].response.status, 204);
        assert!(entries[1].calls[0].response.body.is_none());
    }

    #[test]
    pub fn decodes_content_encoding_beside_the_body_and_says_why_when_it_cant() {
        use std::io::Write;
        let mut gzip = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default());
        gzip.write_all(b"{\"hello\": \"world\"}").unwrap();
        let gzip = gzip.finish().unwrap();
        let encoded = |value: &str| serde_json::json!([{ "name": "Content-Encoding", "value": value }]);
        let directory = report(
            serde_json::json!([{
                "index": 1, "line": 1, "time": 1,
                "calls": [call(200, encoded("gzip"), Some("store/gzip")), call(200, encoded("compress"), Some("store/compress")), call(200, encoded("identity"), Some("store/plain"))],
                "asserts": [],
            }]),
            &[("gzip", &gzip), ("compress", &gzip), ("plain", b"plain")],
        );
        let entries = read(directory.path()).unwrap();
        let [gzipped, unknown, plain] = &entries[0].calls[..] else { panic!() };
        let decoded = gzipped.response.decoded.as_ref().unwrap();
        assert_eq!((gzipped.response.size, gzipped.response.binary), (gzip.len() as u64, false));
        assert_eq!((decoded.encoding.as_str(), decoded.size, decoded.complete), ("gzip", 18, true));
        assert_eq!(fs::read(body_path(directory.path(), &decoded.body).unwrap()).unwrap(), b"{\"hello\": \"world\"}");
        assert_eq!(fs::read(body_path(directory.path(), gzipped.response.body.as_deref().unwrap()).unwrap()).unwrap(), gzip, "the bytes as received stay");
        assert!(unknown.response.decoded.is_none() && unknown.response.binary);
        assert!(unknown.response.undecoded.as_deref().unwrap().contains("compress"));
        assert!(plain.response.decoded.is_none() && plain.response.undecoded.is_none());
    }

    #[test]
    pub fn flags_binary_keeps_large_bodies_whole_and_refuses_paths_outside_the_report() {
        let large = format!("a{}", "é".repeat(5 * 1024 * 1024)); // just over 10 MB; the leading byte makes the 64 KB sniff end mid code point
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
        let large = &entries[0].calls[1].response;
        assert!(!large.binary);
        assert_eq!(large.size, 10 * 1024 * 1024 + 1);

        let escape = report(
            serde_json::json!([{ "index": 1, "line": 1, "time": 1, "calls": [call(200, serde_json::json!([]), Some("../secret"))], "asserts": [] }]),
            &[],
        );
        assert!(read(escape.path()).err().unwrap().contains("invalid response path"));
    }
}
