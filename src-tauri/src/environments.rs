//! Environments: Hurl variable files found in the collection, merged in a fixed order and passed to one run.
//!
//! Names (any folder of the collection):
//! - `.env.<name>` or `<name>.env`: that environment's variables.
//! - `.env.secrets.<name>` or `<name>.secrets.env`: that environment's secrets.
//! - `.env`: variables shared by every environment; `.env.secrets` or `secrets.env`: shared secrets.
//!
//! Shared files are read from the collection root, then from the environment's own folder. Precedence, lowest
//! first: shared variables, environment variables, shared secrets, environment secrets, then the environment's
//! keychain secrets (see keychain.rs). Rust merges the layers by key
//! into one variables file and one secrets file per run, so Hurl never sees duplicate definitions.

use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use serde::Serialize;
use tauri_plugin_fs::FsExt;

use crate::documents::{inside_root, regular_path};
use crate::report::RunResult;

/// What a file name means, if anything.
#[derive(Debug, PartialEq)]
pub enum Kind {
    SharedVariables,
    SharedSecrets,
    Variables(String),
    Secrets(String),
}

pub fn classify(name: &str) -> Option<Kind> {
    let valid = |env: &str| !env.is_empty() && !env.starts_with('.') && !env.chars().any(|c| c.is_control() || "/\\:*?\"<>|".contains(c));
    let kind = match name {
        ".env" => Kind::SharedVariables,
        ".env.secrets" | "secrets.env" => Kind::SharedSecrets,
        _ => {
            if let Some(env) = name.strip_prefix(".env.secrets.") {
                Kind::Secrets(env.into())
            } else if let Some(env) = name.strip_suffix(".secrets.env") {
                Kind::Secrets(env.into())
            } else if let Some(env) = name.strip_prefix(".env.") {
                Kind::Variables(env.into())
            } else if let Some(env) = name.strip_suffix(".env") {
                Kind::Variables(env.into())
            } else {
                return None;
            }
        }
    };
    match &kind {
        Kind::Variables(env) | Kind::Secrets(env) if !valid(env) => None,
        _ => Some(kind),
    }
}

/// Names Hurli creates, renames and edits: Hurl files and environment files.
pub fn is_editable_name(name: &str) -> bool {
    let plain = !name.is_empty() && name.trim() == name && !name.chars().any(|c| c.is_control() || "/\\:*?\"<>|".contains(c));
    plain && ((!name.starts_with('.') && name.to_lowercase().ends_with(".hurl")) || classify(name).is_some())
}

/// One selectable environment. `id` is its folder (relative, `/`-separated) and name, e.g. `production` or
/// `environments/local`.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Environment {
    pub id: String,
    pub name: String,
    /// The name, plus its folder when another folder defines the same name.
    pub label: String,
    /// Files in precedence order, lowest first.
    pub variables: Vec<PathBuf>,
    pub secrets: Vec<PathBuf>,
    /// "none" (no secrets files), "ignored" (all git-ignored), "tracked" (one isn't ignored), or "unknown" (no git
    /// answer). Filled by `list_environments`; discovery alone leaves "none".
    pub secrets_status: &'static str,
    /// Secrets files git doesn't ignore ("tracked") or can't answer for ("unknown"), so saving them warns first.
    pub unprotected: Vec<(PathBuf, &'static str)>,
}

#[derive(Default)]
struct Folder {
    shared_variables: Option<PathBuf>,
    shared_secrets: Vec<PathBuf>,
    variables: BTreeMap<String, PathBuf>,
    secrets: BTreeMap<String, PathBuf>,
}

/// Every environment in the collection. Symlinks, hidden folders (`.git`) and pending deletions are skipped.
pub fn discover(root: &Path) -> Vec<Environment> {
    let mut folders: BTreeMap<PathBuf, Folder> = BTreeMap::new();
    for path in crate::documents::collection_files(root) {
        let (Some(directory), Some(name)) = (path.parent(), path.file_name().and_then(|name| name.to_str())) else { continue };
        let folder = folders.entry(directory.to_path_buf()).or_default();
        match classify(name) {
            Some(Kind::SharedVariables) => folder.shared_variables = Some(path.clone()),
            Some(Kind::SharedSecrets) => folder.shared_secrets.push(path.clone()),
            Some(Kind::Variables(env)) => { folder.variables.insert(env, path.clone()); }
            Some(Kind::Secrets(env)) => { folder.secrets.insert(env, path.clone()); }
            None => {}
        }
    }
    for folder in folders.values_mut() {
        folder.shared_secrets.sort(); // `.env.secrets` before `secrets.env`, so the latter wins a tie
    }
    let empty = Folder::default();
    let base = folders.get(root).unwrap_or(&empty);
    let mut environments = Vec::new();
    for (directory, folder) in &folders {
        let names: std::collections::BTreeSet<&String> = folder.variables.keys().chain(folder.secrets.keys()).collect();
        let relative = directory.strip_prefix(root).unwrap_or(Path::new("")).to_string_lossy().replace('\\', "/");
        for name in names {
            let local = (directory != root).then_some(folder);
            let mut variables: Vec<PathBuf> = base.shared_variables.iter().cloned().collect();
            variables.extend(local.and_then(|folder| folder.shared_variables.clone()));
            variables.extend(folder.variables.get(name).cloned());
            let mut secrets = base.shared_secrets.clone();
            secrets.extend(local.map(|folder| folder.shared_secrets.clone()).unwrap_or_default());
            secrets.extend(folder.secrets.get(name).cloned());
            let id = if relative.is_empty() { name.clone() } else { format!("{relative}/{name}") };
            environments.push(Environment { id, name: name.clone(), label: name.clone(), variables, secrets, secrets_status: "none", unprotected: Vec::new() });
        }
    }
    let mut counts: HashMap<String, usize> = HashMap::new();
    for environment in &environments {
        *counts.entry(environment.name.clone()).or_default() += 1;
    }
    for environment in &mut environments {
        if counts[&environment.name] > 1 && environment.id != environment.name {
            let folder = environment.id.rsplit_once('/').map_or("", |(folder, _)| folder);
            environment.label = format!("{} ({folder})", environment.name);
        }
    }
    environments.sort_by(|a, b| a.label.cmp(&b.label));
    environments
}

/// Which of `paths` git ignores, asked in one `git check-ignore --stdin` call. None when git can't say (not installed,
/// not a repository).
fn git_ignored(root: &Path, paths: &[&PathBuf]) -> Option<std::collections::HashSet<PathBuf>> {
    use std::io::Write;
    use std::process::Stdio;
    let mut child = Command::new("git").arg("-C").arg(root).args(["check-ignore", "--stdin"])
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().ok()?;
    let mut input = String::new();
    for path in paths {
        input.push_str(&path.to_string_lossy());
        input.push('\n');
    }
    child.stdin.take()?.write_all(input.as_bytes()).ok()?;
    let output = child.wait_with_output().ok()?;
    // 0: some ignored, 1: none ignored, anything else: git couldn't answer.
    if !matches!(output.status.code(), Some(0 | 1)) {
        return None;
    }
    Some(String::from_utf8_lossy(&output.stdout).lines().map(PathBuf::from).collect())
}

/// Lists the collection's environments, with whether their secrets files are kept out of git. Async and off the
/// main thread: the walk and git must never stall the window while a folder opens.
#[tauri::command]
pub async fn list_environments(app: tauri::AppHandle, root: String) -> Result<Vec<Environment>, String> {
    let root = regular_path(Path::new(&root))?;
    if !root.is_dir() || !app.fs_scope().is_allowed(&root) {
        return Err("Open this collection folder again to read its environments.".into());
    }
    tauri::async_runtime::spawn_blocking(move || with_git_status(&root)).await.map_err(|e| e.to_string())
}

/// The variable names an environment defines (variables and secrets files), for `{{` completion. Names only: no
/// value leaves Rust. A file that can't be read gives no names rather than an error, so completion never fails.
#[tauri::command]
pub async fn environment_variable_names(app: tauri::AppHandle, root: String, environment: String) -> Result<Vec<String>, String> {
    let root = regular_path(Path::new(&root))?;
    if !root.is_dir() || !app.fs_scope().is_allowed(&root) {
        return Err("Open this collection folder again to read its environments.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let mut names = variable_names(&root, &environment);
        if let Ok(root) = root.canonicalize() {
            names.extend(crate::keychain::names(&root, &environment).unwrap_or_default());
            names.sort();
            names.dedup();
        }
        names
    }).await.map_err(|e| e.to_string())
}

/// The names the environment's files define (keychain names are added by the command).
fn variable_names(root: &Path, id: &str) -> Vec<String> {
    let Some(environment) = discover(root).into_iter().find(|environment| environment.id == id) else { return vec![] };
    let mut names: Vec<String> = [&environment.variables, &environment.secrets].into_iter()
        .flat_map(|files| merge(files, root).unwrap_or_default().into_keys())
        .collect();
    names.sort();
    names.dedup();
    names
}

fn with_git_status(root: &Path) -> Vec<Environment> {
    let mut environments = discover(root);
    let secrets: Vec<&PathBuf> = environments.iter().flat_map(|environment| &environment.secrets).collect();
    let ignored = if secrets.is_empty() { Some(Default::default()) } else { git_ignored(root, &secrets) };
    for environment in &mut environments {
        let answers: Vec<Option<bool>> = environment.secrets.iter()
            .map(|path| ignored.as_ref().map(|ignored| ignored.contains(path)))
            .collect();
        environment.secrets_status = if answers.is_empty() { "none" }
            else if answers.contains(&Some(false)) { "tracked" }
            else if answers.contains(&None) { "unknown" }
            else { "ignored" };
        environment.unprotected = environment.secrets.iter().zip(&answers)
            .filter_map(|(path, answer)| match answer { Some(true) => None, Some(false) => Some((path.clone(), "tracked")), None => Some((path.clone(), "unknown")) })
            .collect();
    }
    environments
}

/// The merged files for one run, written into the run's temporary folder.
#[derive(Debug)]
pub struct Prepared {
    pub variables: Option<PathBuf>,
    pub secrets: Option<PathBuf>,
    /// Secret values to mask in anything shown to the user.
    pub secret_values: Vec<String>,
}

/// Merges `key=value` files in order: a later file's key replaces an earlier one's line. Blank lines and `#` comments
/// are dropped; each kept line is written as-is, so Hurl still types its values.
fn merge(files: &[PathBuf], root: &Path) -> Result<BTreeMap<String, String>, String> {
    let mut lines = BTreeMap::new();
    for file in files {
        let path = inside_root(root, file)?;
        let text = fs::read_to_string(&path).map_err(|_| format!("Could not read {} as UTF-8 text.", display(root, file)))?;
        for (number, line) in text.lines().enumerate() {
            let line = line.trim_end_matches('\r');
            if line.trim().is_empty() || line.trim_start().starts_with('#') {
                continue;
            }
            let Some((key, _)) = line.split_once('=') else {
                return Err(format!("Line {} of {} isn't key=value.", number + 1, display(root, file)));
            };
            lines.insert(key.trim().to_string(), line.to_string());
        }
    }
    Ok(lines)
}

fn display(root: &Path, file: &Path) -> String {
    file.strip_prefix(root).unwrap_or(file).to_string_lossy().into_owned()
}

/// Resolves `id` by discovering again (the UI never passes paths), merges its layers with `keychain` (its keychain
/// secrets, name to value) on top, and writes `variables.env` and a private `secrets.env` into `folder`. A key in both
/// keeps the secret, so Hurl sees each name once.
pub fn prepare(root: &Path, id: &str, folder: &Path, keychain: &BTreeMap<String, String>) -> Result<Prepared, String> {
    let environment = discover(root).into_iter().find(|environment| environment.id == id)
        .ok_or_else(|| format!("The environment “{id}” is no longer in this collection. Choose another."))?;
    let mut secrets = merge(&environment.secrets, root)?;
    secrets.extend(keychain.iter().map(|(name, value)| (name.clone(), format!("{name}={value}"))));
    let mut variables = merge(&environment.variables, root)?;
    variables.retain(|key, _| !secrets.contains_key(key));
    let write = |name: &str, lines: &BTreeMap<String, String>, private: bool| -> Result<Option<PathBuf>, String> {
        if lines.is_empty() {
            return Ok(None);
        }
        let path = folder.join(name);
        let mut options = fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        if private {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let _ = private;
        let mut file = options.open(&path).map_err(|e| format!("Could not prepare the environment: {e}"))?;
        use std::io::Write;
        for line in lines.values() {
            writeln!(file, "{line}").map_err(|e| format!("Could not prepare the environment: {e}"))?;
        }
        Ok(Some(path))
    };
    let mut secret_values: Vec<String> = secrets.values()
        .filter_map(|line| line.split_once('=').map(|(_, value)| value.trim().to_string()))
        .flat_map(|value| {
            let unquoted = value.strip_prefix('"').and_then(|value| value.strip_suffix('"')).map(str::to_string);
            std::iter::once(value).chain(unquoted)
        })
        .filter(|value| !value.is_empty())
        .collect();
    secret_values.sort_by(|a, b| b.len().cmp(&a.len()).then(a.cmp(b))); // longest first, so a value inside another can't split it
    secret_values.dedup();
    Ok(Prepared { variables: write("variables.env", &variables, false)?, secrets: write("secrets.env", &secrets, true)?, secret_values })
}

/// Replaces every secret value in `text` with `***`, as Hurl does.
/// ponytail: very short secrets (one or two characters) also mask matching text elsewhere; Hurl does the same.
pub fn mask(text: &str, secrets: &[String]) -> String {
    secrets.iter().fold(text.to_string(), |text, secret| text.replace(secret.as_str(), "***"))
}

/// Masks secrets in everything a run shows: diagnostics, URLs, response headers and assertion messages.
/// Response bodies are left whole (they are the response); Save and Copy give them as received.
pub fn mask_result(result: &mut RunResult, secrets: &[String]) {
    if secrets.is_empty() {
        return;
    }
    result.diagnostics = mask(&result.diagnostics, secrets);
    for entry in &mut result.entries {
        for call in &mut entry.calls {
            call.request.url = mask(&call.request.url, secrets);
            for header in &mut call.response.headers {
                header.value = mask(&header.value, secrets);
            }
        }
        for capture in &mut entry.captures {
            capture.value = mask(&capture.value, secrets);
        }
        for assertion in &mut entry.asserts {
            if let Some(message) = &assertion.message {
                assertion.message = Some(mask(message, secrets));
            }
        }
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;

    fn collection(files: &[(&str, &str)]) -> tempfile::TempDir {
        let root = tempfile::tempdir().unwrap();
        for (path, text) in files {
            let path = root.path().join(path);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, text).unwrap();
        }
        root
    }

    #[test]
    pub fn classifies_names() {
        assert_eq!(classify(".env.production"), Some(Kind::Variables("production".into())));
        assert_eq!(classify("local.env"), Some(Kind::Variables("local".into())));
        assert_eq!(classify(".env"), Some(Kind::SharedVariables));
        assert_eq!(classify(".env.secrets"), Some(Kind::SharedSecrets));
        assert_eq!(classify("secrets.env"), Some(Kind::SharedSecrets));
        assert_eq!(classify(".env.secrets.production"), Some(Kind::Secrets("production".into())));
        assert_eq!(classify("production.secrets.env"), Some(Kind::Secrets("production".into())));
        for name in ["request.hurl", ".env.", ".envrc", "env", "..env", ".env..x", "a:b.env"] {
            assert_eq!(classify(name), None, "{name}");
        }
        assert!(is_editable_name("a.hurl") && is_editable_name(".env.local") && is_editable_name("staging.env"));
        for name in [".hidden.hurl", "a.txt", " a.hurl", "a/b.hurl", ".env.", ""] {
            assert!(!is_editable_name(name), "{name}");
        }
    }

    #[test]
    pub fn discovers_root_folder_and_nested_environments() {
        let root = collection(&[
            (".env.production", ""), (".env.local", ""), (".env.preview", ""), (".env", ""), (".env.secrets", ""),
            (".env.secrets.production", ""), ("environments/local.env", ""), ("environments/secrets.env", ""),
            ("api/qa.secrets.env", ""), (".git/x.env", ""), ("request.hurl", ""),
        ]);
        let found = discover(root.path());
        let ids: Vec<(&str, &str)> = found.iter().map(|e| (e.id.as_str(), e.label.as_str())).collect();
        assert_eq!(ids, [
            ("local", "local"), ("environments/local", "local (environments)"), ("preview", "preview"),
            ("production", "production"), ("api/qa", "qa"),
        ]);
        let production = found.iter().find(|e| e.id == "production").unwrap();
        let names = |paths: &[PathBuf]| paths.iter().map(|p| display(root.path(), p)).collect::<Vec<_>>();
        assert_eq!(names(&production.variables), [".env", ".env.production"]);
        assert_eq!(names(&production.secrets), [".env.secrets", ".env.secrets.production"]);
        let nested = found.iter().find(|e| e.id == "environments/local").unwrap();
        assert_eq!(names(&nested.variables), [".env", "environments/local.env"]);
        assert_eq!(names(&nested.secrets), [".env.secrets", "environments/secrets.env"]);
    }

    #[test]
    pub fn prepares_layers_in_precedence_order_with_private_secrets() {
        let root = collection(&[
            (".env", "# shared\nhost=shared.example\nlevel=shared\ntoken=plain\n"),
            (".env.production", "host=prod.example\r\nlevel=production\n\n"),
            (".env.secrets", "token=general-secret\napi_key=general-key\n"),
            (".env.secrets.production", "api_key=\"prod-key\"\n"),
            ("environments/.env", "host=folder.example\n"),
            ("environments/qa.env", "level=qa\n"),
        ]);
        let base = root.path().canonicalize().unwrap(); // run_hurl canonicalizes; macOS temp folders sit behind /var
        let run = tempfile::tempdir().unwrap();
        let prepared = prepare(&base, "production", run.path(), &BTreeMap::new()).unwrap();
        // Environment variables override shared ones; a key that is also a secret leaves the variables file.
        assert_eq!(fs::read_to_string(prepared.variables.unwrap()).unwrap(), "host=prod.example\nlevel=production\n");
        let secrets = prepared.secrets.unwrap();
        assert_eq!(fs::read_to_string(&secrets).unwrap(), "api_key=\"prod-key\"\ntoken=general-secret\n");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(fs::metadata(&secrets).unwrap().permissions().mode() & 0o777, 0o600);
        }
        assert_eq!(prepared.secret_values, ["general-secret", "\"prod-key\"", "prod-key"]);

        // A folder's shared file overrides the root's shared file.
        let qa = tempfile::tempdir().unwrap();
        let prepared = prepare(&base, "environments/qa", qa.path(), &BTreeMap::new()).unwrap();
        assert_eq!(fs::read_to_string(prepared.variables.unwrap()).unwrap(), "host=folder.example\nlevel=qa\n");

        // Completion gets names only, variables and secrets together.
        assert_eq!(variable_names(&base, "production"), ["api_key", "host", "level", "token"]);
        assert!(variable_names(&base, "../outside").is_empty());

        let other = tempfile::tempdir().unwrap();
        assert!(prepare(&base, "../outside", other.path(), &BTreeMap::new()).unwrap_err().contains("no longer in this collection"));
        fs::write(root.path().join(".env.broken"), "no equals sign\n").unwrap();
        assert!(prepare(&base, "broken", other.path(), &BTreeMap::new()).unwrap_err().contains("Line 1 of .env.broken"));

        // Keychain secrets go on top: they replace a file secret or variable of the same name, and are masked.
        let keyed = tempfile::tempdir().unwrap();
        let keychain = BTreeMap::from([("token".to_string(), "from-keychain".to_string()), ("level".to_string(), "kept".to_string())]);
        let prepared = prepare(&base, "production", keyed.path(), &keychain).unwrap();
        assert_eq!(fs::read_to_string(prepared.variables.unwrap()).unwrap(), "host=prod.example\n");
        assert_eq!(fs::read_to_string(prepared.secrets.unwrap()).unwrap(), "api_key=\"prod-key\"\nlevel=kept\ntoken=from-keychain\n");
        assert!(prepared.secret_values.contains(&"from-keychain".to_string()));
    }

    #[test]
    pub fn masks_longest_secret_first() {
        let secrets = vec!["abc-123".to_string(), "abc".to_string()];
        assert_eq!(mask("token abc-123 and abc", &secrets), "token *** and ***");
        assert_eq!(mask("nothing here", &[]), "nothing here");
    }

    #[test]
    pub fn reports_git_status_for_secrets_in_one_call() {
        if Command::new("git").arg("--version").output().is_err() {
            return; // no git here: the "unknown" path is all there is to see
        }
        let directory = collection(&[(".env.production", "a=1\n"), (".env.secrets", "t=1\n"), (".env.secrets.production", "t=2\n"), (".env.local", "a=2\n")]);
        let root = directory.path().canonicalize().unwrap();
        let status = |root: &Path| with_git_status(root).into_iter().map(|e| (e.id, e.secrets_status, e.unprotected.len())).collect::<Vec<_>>();
        assert_eq!(status(&root), [("local".to_string(), "unknown", 1), ("production".to_string(), "unknown", 2)]); // not a repository
        assert!(Command::new("git").arg("-C").arg(&root).args(["init", "-q"]).status().unwrap().success());
        fs::write(root.join(".gitignore"), ".env.secrets\n").unwrap();
        assert_eq!(status(&root), [("local".to_string(), "ignored", 0), ("production".to_string(), "tracked", 1)]);
    }
}

