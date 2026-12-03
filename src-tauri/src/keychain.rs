//! Environment secrets kept in the OS keychain (macOS Keychain, Windows Credential Manager, the Secret Service on
//! Linux) instead of a file. They layer over the environment's secrets files: a name in both takes the keychain's value.
//!
//! One keychain item per secret, plus one per environment listing its names (keychains can't be listed by service on
//! every platform). Items are keyed by the collection's folder, so a moved or renamed collection starts without them.
//! Values never leave Rust: the UI sets and removes them and reads names only.

use std::collections::BTreeMap;
use std::path::Path;

use tauri_plugin_fs::FsExt;

use crate::documents::regular_path;

const SERVICE: &str = "Hurli";

fn entry(account: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(SERVICE, account).map_err(|e| format!("The keychain is unavailable: {e}"))
}

fn index(root: &Path, environment: &str) -> String {
    format!("{} | {environment}", root.display())
}

fn item(root: &Path, environment: &str, name: &str) -> String {
    format!("{} | {environment} | {name}", root.display())
}

/// A missing item reads as None; anything else the keychain refuses is an error.
fn get(account: &str) -> Result<Option<String>, String> {
    match entry(account)?.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(format!("Could not read the keychain: {e}")),
    }
}

fn delete(account: &str) -> Result<(), String> {
    match entry(account)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("Could not change the keychain: {e}")),
    }
}

/// The environment's keychain secret names, sorted.
pub fn names(root: &Path, environment: &str) -> Result<Vec<String>, String> {
    Ok(get(&index(root, environment))?.map(|text| text.lines().map(str::to_string).collect()).unwrap_or_default())
}

/// The environment's keychain secrets, name to value. A name whose item has gone is skipped.
pub fn values(root: &Path, environment: &str) -> Result<BTreeMap<String, String>, String> {
    let mut values = BTreeMap::new();
    for name in names(root, environment)? {
        if let Some(value) = get(&item(root, environment, &name))? {
            values.insert(name, value);
        }
    }
    Ok(values)
}

/// Hurl variable names: letters, digits, `_` and `-`. Values are one line, as in a secrets file.
pub fn validate(name: &str, value: &str) -> Result<(), String> {
    if name.is_empty() || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
        return Err("A secret's name can use letters, digits, _ and - only.".into());
    }
    if value.is_empty() || value.contains(['\n', '\r']) {
        return Err("A secret's value must be one line and not empty.".into());
    }
    Ok(())
}

fn write_index(root: &Path, environment: &str, names: &[String]) -> Result<(), String> {
    if names.is_empty() {
        return delete(&index(root, environment));
    }
    entry(&index(root, environment))?.set_password(&names.join("\n")).map_err(|e| format!("Could not change the keychain: {e}"))
}

fn authorized(app: &tauri::AppHandle, root: &str) -> Result<std::path::PathBuf, String> {
    let root = regular_path(Path::new(root))?;
    if !root.is_dir() || !app.fs_scope().is_allowed(&root) {
        return Err("Open this collection folder again to change its secrets.".into());
    }
    // Runs key items by the canonical folder too (run_hurl), so both name the same items.
    root.canonicalize().map_err(|e| e.to_string())
}

/// Keychain calls can block (or ask the user for access), so they run off the main thread.
async fn blocking<T: Send + 'static>(work: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn keychain_names(app: tauri::AppHandle, root: String, environment: String) -> Result<Vec<String>, String> {
    let root = authorized(&app, &root)?;
    blocking(move || names(&root, &environment)).await
}

/// Adds the secret, or replaces its value.
#[tauri::command]
pub async fn keychain_set(app: tauri::AppHandle, root: String, environment: String, name: String, value: String) -> Result<(), String> {
    let root = authorized(&app, &root)?;
    validate(&name, &value)?;
    blocking(move || {
        entry(&item(&root, &environment, &name))?.set_password(&value).map_err(|e| format!("Could not save to the keychain: {e}"))?;
        let mut list = names(&root, &environment)?;
        if !list.contains(&name) {
            list.push(name);
            list.sort();
            write_index(&root, &environment, &list)?;
        }
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn keychain_remove(app: tauri::AppHandle, root: String, environment: String, name: String) -> Result<(), String> {
    let root = authorized(&app, &root)?;
    blocking(move || {
        delete(&item(&root, &environment, &name))?;
        let list: Vec<String> = names(&root, &environment)?.into_iter().filter(|other| *other != name).collect();
        write_index(&root, &environment, &list)
    })
    .await
}

#[cfg(test)]
pub mod tests {
    use super::*;

    #[test]
    pub fn validates_names_and_values() {
        assert!(validate("api_key-2", "abc def").is_ok());
        for (name, value) in [("", "x"), ("a b", "x"), ("a=b", "x"), ("{{a}}", "x"), ("a", ""), ("a", "x\ny"), ("a", "x\r")] {
            assert!(validate(name, value).is_err(), "{name:?} {value:?}");
        }
    }
}
