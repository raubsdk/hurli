//! Undoes a response's Content-Encoding. Hurl keeps bodies as received (a gzip body's file starts 1f 8b; checked
//! against Hurl 8.1), so text sent compressed would otherwise show as binary.

use std::fs::File;
use std::io::{self, BufRead, BufReader, Read};
use std::path::Path;

/// The viewer reads this much of a body (useBody.ts `VIEW_LIMIT`); decoding for it stops here, so a small body that
/// inflates enormously can't fill the disk or memory.
pub const VIEW_LIMIT: u64 = 64 * 1024 * 1024;

/// Wraps `source` in one decoder per coding in `encoding` (a Content-Encoding value, e.g. "gzip, br"), undoing them in
/// reverse order. Err names a coding Hurli can't undo, or a stream that doesn't start like its coding.
pub fn decoder<'a>(source: impl Read + 'a, encoding: &str) -> Result<Box<dyn Read + 'a>, String> {
    let codings: Vec<String> = encoding.split(',').map(|coding| coding.trim().to_ascii_lowercase()).filter(|coding| !coding.is_empty() && coding != "identity").collect();
    let mut reader: Box<dyn Read + 'a> = Box::new(source);
    for coding in codings.iter().rev() {
        reader = match coding.as_str() {
            "gzip" | "x-gzip" => Box::new(flate2::read::MultiGzDecoder::new(reader)),
            "deflate" => deflate(reader)?,
            "br" => Box::new(brotli_decompressor::Decompressor::new(reader, 64 * 1024)),
            // ponytail: one zstd frame; concatenated frames (rare over HTTP) stop after the first.
            "zstd" => Box::new(ruzstd::decoding::StreamingDecoder::new(reader).map_err(|e| format!("Not valid zstd: {e}"))?),
            other => return Err(format!("Hurli can’t decode “{other}” bodies.")),
        };
    }
    Ok(reader)
}

/// HTTP's "deflate" is zlib-wrapped, but some servers send raw deflate; the zlib header tells them apart.
fn deflate<'a>(reader: Box<dyn Read + 'a>) -> Result<Box<dyn Read + 'a>, String> {
    let mut reader = BufReader::new(reader);
    let start = reader.fill_buf().map_err(|e| e.to_string())?;
    let zlib = start.len() >= 2 && start[0] & 0x0f == 8 && (u16::from(start[0]) << 8 | u16::from(start[1])) % 31 == 0;
    Ok(if zlib { Box::new(flate2::read::ZlibDecoder::new(reader)) } else { Box::new(flate2::read::DeflateDecoder::new(reader)) })
}

/// Decodes the file `source` into `destination`, stopping after `limit` bytes. Returns the bytes written and whether
/// they are the whole decoded body. A failure removes the partial file.
pub fn decode_to(source: &Path, encoding: &str, destination: &Path, limit: u64) -> Result<(u64, bool), String> {
    let result = (|| {
        let mut reader = decoder(BufReader::new(File::open(source).map_err(|e| e.to_string())?), encoding)?;
        let mut out = File::create(destination).map_err(|e| e.to_string())?;
        let failed = |e: io::Error| format!("The {encoding} body didn’t decode: {e}");
        let written = io::copy(&mut (&mut reader).take(limit), &mut out).map_err(failed)?;
        let complete = written < limit || reader.read(&mut [0u8]).map_err(failed)? == 0;
        Ok((written, complete))
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(destination);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    const TEXT: &[u8] = br#"{"hello": "world"}"#;

    fn gzip(bytes: &[u8]) -> Vec<u8> {
        let mut encoder = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default());
        encoder.write_all(bytes).unwrap();
        encoder.finish().unwrap()
    }

    fn brotli(bytes: &[u8]) -> Vec<u8> {
        let mut out = Vec::new();
        brotli::CompressorWriter::new(&mut out, 4096, 5, 22).write_all(bytes).unwrap();
        out
    }

    fn decode(bytes: &[u8], encoding: &str) -> Result<Vec<u8>, String> {
        let mut out = Vec::new();
        decoder(bytes, encoding)?.read_to_end(&mut out).map_err(|e| e.to_string())?;
        Ok(out)
    }

    #[test]
    fn undoes_each_coding_and_stacks_in_reverse_order() {
        let mut zlib = flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::default());
        zlib.write_all(TEXT).unwrap();
        let mut raw = flate2::write::DeflateEncoder::new(Vec::new(), flate2::Compression::default());
        raw.write_all(TEXT).unwrap();
        let zstd = ruzstd::encoding::compress_to_vec(TEXT, ruzstd::encoding::CompressionLevel::Fastest);
        assert_eq!(decode(&gzip(TEXT), "gzip").unwrap(), TEXT);
        assert_eq!(decode(&gzip(TEXT), " X-GZIP ").unwrap(), TEXT);
        assert_eq!(decode(&zlib.finish().unwrap(), "deflate").unwrap(), TEXT);
        assert_eq!(decode(&raw.finish().unwrap(), "deflate").unwrap(), TEXT);
        assert_eq!(decode(&brotli(TEXT), "br").unwrap(), TEXT);
        assert_eq!(decode(&zstd, "zstd").unwrap(), TEXT);
        // "gzip, br": gzip was applied first, so br comes off first.
        assert_eq!(decode(&brotli(&gzip(TEXT)), "gzip, br").unwrap(), TEXT);
        assert_eq!(decode(TEXT, "identity").unwrap(), TEXT);
        assert!(decode(TEXT, "compress").unwrap_err().contains("compress"));
        assert!(decode(TEXT, "gzip").is_err());
    }

    #[test]
    fn stops_at_the_limit_and_says_whether_that_was_everything() {
        let directory = tempfile::tempdir().unwrap();
        let source = directory.path().join("body");
        let destination = directory.path().join("body.decoded");
        std::fs::write(&source, gzip(&[b'a'; 1000])).unwrap();
        assert_eq!(decode_to(&source, "gzip", &destination, 100).unwrap(), (100, false));
        assert_eq!(std::fs::metadata(&destination).unwrap().len(), 100);
        assert_eq!(decode_to(&source, "gzip", &destination, 1000).unwrap(), (1000, true));
        std::fs::write(&source, b"not gzip").unwrap();
        assert!(decode_to(&source, "gzip", &destination, 1000).is_err());
        assert!(!destination.exists());
    }
}
