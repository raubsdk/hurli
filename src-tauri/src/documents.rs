//! Explicit saves preserve the previous file when validation or writing fails.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use tauri_plugin_fs::FsExt;

/// Reject symlinks in every component before authorizing a write.
pub fn regular_path(path: &Path) -> Result<PathBuf, String> {
    if !path.is_absolute()
        || path
            .components()
            .any(|part| matches!(part, std::path::Component::ParentDir))
    {
        return Err("Save requires an absolute file path without parent traversal.".into());
    }
    for ancestor in path.ancestors() {
        let metadata = fs::symlink_metadata(ancestor)
            .map_err(|_| "The file or its folder is missing or unreadable.")?;
        if metadata.file_type().is_symlink() {
            return Err("Saving through a symbolic link is not supported.".into());
        }
    }
    path.canonicalize().map_err(|e| e.to_string())
}

/// Resolves `path` and returns it only if it is strictly inside `root`; the root itself is refused.
/// Both are resolved with `regular_path`, so `..` and symlinks in either path are refused before comparing.
pub fn inside_root(root: &Path, path: &Path) -> Result<PathBuf, String> {
    let (root, path) = (regular_path(root)?, regular_path(path)?);
    if path == root || !path.starts_with(&root) {
        return Err("Change files only within the open collection.".into());
    }
    Ok(path)
}

/// Replace an existing file only if its bytes still match the opened/saved version.
/// `expected: None` is the user's explicit choice to overwrite a conflicting disk version.
pub fn save(path: &Path, source: &str, expected: Option<&str>) -> Result<(), String> {
    if source.len() > 2 * 1024 * 1024 || expected.is_some_and(|text| text.len() > 2 * 1024 * 1024) {
        return Err("The source exceeds the 2 MB editor limit.".into());
    }
    let metadata = fs::metadata(path).map_err(|e| e.to_string())?;
    if !metadata.is_file() || metadata.permissions().readonly() {
        return Err(
            "This file is read-only or is no longer a regular file. Your edits are still open."
                .into(),
        );
    }
    let unchanged = || -> Result<(), String> {
        let Some(expected) = expected else { return Ok(()) };
        if fs::metadata(path).map_err(|e| e.to_string())?.len() != expected.len() as u64
            || fs::read(path).map_err(|e| e.to_string())? != expected.as_bytes()
        {
            return Err("CONFLICT: The file changed on disk. Save was stopped to protect both versions. Your edits are still open.".into());
        }
        Ok(())
    };
    unchanged()?;
    let directory = path.parent().ok_or("The file has no parent folder")?;
    let mut temporary = tempfile::NamedTempFile::new_in(directory).map_err(|e| e.to_string())?;
    temporary
        .write_all(source.as_bytes())
        .map_err(|e| e.to_string())?;
    temporary
        .as_file()
        .set_permissions(metadata.permissions())
        .map_err(|e| e.to_string())?;
    temporary.as_file().sync_all().map_err(|e| e.to_string())?;
    // Check again after staging. An external writer racing the final rename remains
    // possible; portable filesystems do not offer a compare-and-swap rename.
    unchanged()?;
    temporary.persist(path).map_err(|e| e.to_string())?;
    Ok(())
}

/// Scope authorization is enforced natively, independently of the UI.
#[tauri::command]
pub fn save_document(
    app: tauri::AppHandle,
    path: String,
    source: String,
    expected_source: Option<String>,
) -> Result<(), String> {
    let path = regular_path(Path::new(&path))?;
    if !app.fs_scope().is_allowed(&path) {
        return Err("Open this file's collection folder before saving it.".into());
    }
    save(&path, &source, expected_source.as_deref())
}

/// Create a new Hurl file within a picker-authorized folder, without overwriting.
#[tauri::command]
pub fn create_document(app: tauri::AppHandle, directory: String, name: String) -> Result<String, String> {
    if name.trim() != name || name.is_empty() || name.starts_with('.')
        || name.chars().any(|c| c.is_control() || "/\\:*?\"<>|".contains(c))
        || !name.to_lowercase().ends_with(".hurl")
    {
        return Err("Enter a filename ending in .hurl, without folders or special characters.".into());
    }
    let directory = regular_path(Path::new(&directory))?;
    let path = directory.join(&name);
    if !directory.is_dir() || !app.fs_scope().is_allowed(&directory) || !app.fs_scope().is_allowed(&path) {
        return Err("Open this collection folder before creating a file.".into());
    }
    fs::OpenOptions::new().write(true).create_new(true).open(&path).map_err(|error| {
        if error.kind() == std::io::ErrorKind::AlreadyExists {
            "A file with that name already exists. Choose another name.".to_string()
        } else {
            format!("Could not create the file: {error}")
        }
    })?;
    Ok(path.to_string_lossy().into_owned())
}

/// Create an empty folder without replacing an existing file or folder.
#[tauri::command]
pub fn create_folder(app: tauri::AppHandle, directory: String, name: String) -> Result<String, String> {
    let directory = regular_path(Path::new(&directory))?;
    if !directory.is_dir() || !app.fs_scope().is_allowed(&directory) || !app.fs_scope().is_allowed(&directory.join(&name)) {
        return Err("Open this collection folder before creating a folder.".into());
    }
    Ok(make_folder(&directory, &name)?.to_string_lossy().into_owned())
}

fn make_folder(directory: &Path, name: &str) -> Result<std::path::PathBuf, String> {
    if name.trim() != name || name.is_empty() || name.starts_with('.') || name.chars().any(|c| c.is_control() || "/\\:*?\"<>|".contains(c)) {
        return Err("Enter a folder name without slashes or special characters.".into());
    }
    let path = directory.join(name);
    fs::create_dir(&path).map_err(|error| {
        if error.kind() == std::io::ErrorKind::AlreadyExists {
            "A file or folder with that name already exists. Choose another name.".to_string()
        } else {
            format!("Could not create the folder: {error}")
        }
    })?;
    Ok(path)
}

/// Move or rename a file or folder without replacing an existing destination.
#[tauri::command]
pub fn move_document(app: tauri::AppHandle, runner: tauri::State<'_, crate::execution::Runner>, root: String, path: String, directory: String, name: Option<String>) -> Result<String, String> {
    let active = runner.active.lock().map_err(|_| "Run state unavailable")?;
    if active.is_some() { return Err("Wait for the request to finish before moving files.".into()); }
    let root = regular_path(Path::new(&root))?;
    let source = inside_root(&root, Path::new(&path))?;
    let directory = regular_path(Path::new(&directory))?;
    let folder = source.is_dir();
    let filename = name.as_deref().unwrap_or(source.file_name().and_then(|value| value.to_str()).ok_or("Invalid filename")?);
    if filename.is_empty() || filename.trim() != filename || filename.starts_with('.') || (!folder && !filename.to_lowercase().ends_with(".hurl"))
        || filename.chars().any(|c| c.is_control() || "/\\:*?\"<>|".contains(c)) {
        return Err(if folder { "Enter a folder name without slashes or special characters." } else { "Enter a .hurl filename without folders or special characters." }.into());
    }
    let destination = directory.join(filename);
    if !(source.is_file() || folder) || !directory.is_dir() || !directory.starts_with(&root)
        || !app.fs_scope().is_allowed(&source) || !app.fs_scope().is_allowed(&destination) {
        return Err("Move files only within an authorized collection.".into());
    }
    if source == destination { return Ok(destination.to_string_lossy().into_owned()); }
    if folder && directory.starts_with(&source) { return Err("A folder can't be moved into itself.".into()); }
    relocate(&source, &destination)?;
    Ok(destination.to_string_lossy().into_owned())
}

/// Never replaces the destination. Files link first, which refuses collisions atomically and preserves bytes.
pub fn relocate(source: &Path, destination: &Path) -> Result<(), String> {
    if source.is_dir() {
        // ponytail: check-then-rename. A folder created at the destination in that gap is replaced only if it is
        // empty (POSIX rename). Use renameat2(RENAME_NOREPLACE) / renamex_np(RENAME_EXCL) if that ever matters.
        if fs::symlink_metadata(destination).is_ok() { return Err("A file or folder with that name already exists there.".into()); }
        return fs::rename(source, destination).map_err(|e| format!("Could not move the folder: {e}"));
    }
    fs::hard_link(source, destination).map_err(|e| format!("Could not move file (destination must be unused and on the same volume): {e}"))?;
    if let Err(error) = fs::remove_file(source) {
        let _ = fs::remove_file(destination);
        return Err(format!("Could not remove the original file: {error}"));
    }
    Ok(())
}

/// Recoverable deletions owned by this app session. Each backup is a hidden folder beside the original holding the
/// deleted file or folder; dropping it (undo period over, or app exit) removes it for good.
#[derive(Default)]
pub struct DeletedFiles {
    pub files: std::sync::Mutex<std::collections::HashMap<String, (PathBuf, tempfile::TempDir)>>,
}

/// Moves `path` into a new hidden backup folder in its parent, on the same volume.
pub fn stash(path: &Path) -> Result<tempfile::TempDir, String> {
    let backup = tempfile::Builder::new().prefix(".hurli-deleted-").tempdir_in(path.parent().ok_or("Missing parent folder")?).map_err(|e| e.to_string())?;
    fs::rename(path, backup.path().join(path.file_name().ok_or("Missing name")?)).map_err(|e| format!("Could not delete: {e}"))?;
    Ok(backup)
}

/// Puts a stashed item back without overwriting anything created at its original path since.
pub fn restore(path: &Path, backup: &tempfile::TempDir) -> Result<(), String> {
    regular_path(path.parent().ok_or("Missing parent folder")?)?;
    relocate(&backup.path().join(path.file_name().ok_or("Missing name")?), path)
        .map_err(|e| format!("Could not restore it. Its original name must be available: {e}"))
}

#[tauri::command]
pub fn undo_delete(pending: tauri::State<'_, DeletedFiles>, id: String) -> Result<(), String> {
    let mut files = pending.files.lock().map_err(|_| "Delete state unavailable")?;
    let (path, backup) = files.get(&id).ok_or("The undo period has ended.")?;
    restore(path, backup)?;
    files.remove(&id);
    Ok(())
}

/// Discard the backup after the undo timeout.
#[tauri::command]
pub fn finish_delete(pending: tauri::State<'_, DeletedFiles>, id: String) -> Result<(), String> {
    let mut files = pending.files.lock().map_err(|_| "Delete state unavailable")?;
    if let Some((_, backup)) = files.remove(&id) {
        backup.close().map_err(|e| format!("Could not remove the deletion backup: {e}"))?;
    }
    Ok(())
}

/// Delete a regular file or folder only inside the authorized collection.
#[tauri::command]
pub fn delete_document(app: tauri::AppHandle, pending: tauri::State<'_, DeletedFiles>, runner: tauri::State<'_, crate::execution::Runner>, root: String, path: String) -> Result<String, String> {
    let active = runner.active.lock().map_err(|_| "Run state unavailable")?;
    if active.is_some() { return Err("Wait for the request to finish before deleting files.".into()); }
    let path = inside_root(Path::new(&root), Path::new(&path))?;
    if !(path.is_file() || path.is_dir()) || !app.fs_scope().is_allowed(&path) {
        return Err("Delete files only within an authorized collection.".into());
    }
    let mut files = pending.files.lock().map_err(|_| "Delete state unavailable")?;
    let backup = stash(&path)?;
    let id = backup.path().file_name().ok_or("Missing backup name")?.to_string_lossy().into_owned();
    files.insert(id.clone(), (path, backup));
    Ok(id)
}

#[cfg(test)]
pub mod tests {
    use super::*;

    #[test]
    pub fn makes_folders_without_replacing_anything() {
        let directory = tempfile::tempdir().unwrap();
        let folder = make_folder(directory.path(), "New Folder").unwrap();
        assert!(folder.is_dir());
        fs::write(folder.join("keep.hurl"), "GET http://localhost").unwrap();
        assert!(make_folder(directory.path(), "New Folder").unwrap_err().contains("already exists"));
        assert!(folder.join("keep.hurl").is_file());
        fs::write(directory.path().join("file"), "").unwrap();
        assert!(make_folder(directory.path(), "file").unwrap_err().contains("already exists"));
        for bad in ["", " padded", ".hidden", "a/b", "a\\b", "../up"] {
            assert!(make_folder(directory.path(), bad).is_err(), "{bad:?} should be refused");
        }
    }

    #[test]
    pub fn saves_exact_bytes_and_rejects_conflicts() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("request.hurl");
        let original = "\u{feff}# café 🚀\r\nGET http://localhost\r\n";
        fs::write(&path, original).unwrap();
        let edited = original.replace("GET", "HEAD");
        save(&path, &edited, Some(original)).unwrap();
        assert_eq!(fs::read(&path).unwrap(), edited.as_bytes());
        assert!(
            save(&path, "new edit", Some(original))
                .unwrap_err()
                .starts_with("CONFLICT:")
        );
        assert_eq!(fs::read(&path).unwrap(), edited.as_bytes());
        save(&path, "overwrite", None).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "overwrite");
        assert_eq!(fs::read_dir(directory.path()).unwrap().count(), 1);
    }

    #[test]
    pub fn refuses_readonly_and_missing_files() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("request.hurl");
        assert!(save(&path, "edit", Some("")).is_err());
        fs::write(&path, "original").unwrap();
        let mut permissions = fs::metadata(&path).unwrap().permissions();
        permissions.set_readonly(true);
        fs::set_permissions(&path, permissions).unwrap();
        assert!(save(&path, "edit", None).is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), "original");
    }

    #[cfg(unix)]
    #[test]
    pub fn refuses_symlinks() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("request.hurl");
        let link = directory.path().join("link.hurl");
        fs::write(&path, "original").unwrap();
        std::os::unix::fs::symlink(&path, &link).unwrap();
        assert!(regular_path(&link).is_err());
    }

    #[cfg(unix)]
    #[test]
    pub fn mutations_stay_inside_the_collection() {
        let temporary = tempfile::tempdir().unwrap();
        let base = temporary.path().canonicalize().unwrap(); // macOS temp dirs sit behind the /var symlink
        let root = base.join("collection");
        let outside = base.join("outside");
        fs::create_dir_all(root.join("api")).unwrap();
        fs::create_dir(&outside).unwrap();
        fs::write(root.join("api/get.hurl"), "GET http://localhost").unwrap();
        fs::write(outside.join("secret.hurl"), "GET http://localhost").unwrap();
        std::os::unix::fs::symlink(&outside, root.join("escape")).unwrap();

        assert_eq!(inside_root(&root, &root.join("api/get.hurl")).unwrap(), root.join("api/get.hurl"));
        assert!(inside_root(&root, &root).is_err(), "the collection itself");
        assert!(inside_root(&root, &outside.join("secret.hurl")).is_err(), "a sibling folder");
        assert!(inside_root(&root, &root.join("../outside/secret.hurl")).is_err(), "parent traversal");
        assert!(inside_root(&root, &root.join("escape/secret.hurl")).is_err(), "a symlink out of the collection");
        assert!(inside_root(&root.join("escape"), &root.join("escape/secret.hurl")).is_err(), "a symlinked root");
        assert!(inside_root(&base.join("collection-2"), &root.join("api/get.hurl")).is_err(), "a missing root");
    }

    #[test]
    pub fn moves_deletes_and_restores_folders_without_overwriting() {
        let temporary = tempfile::tempdir().unwrap();
        let root = temporary.path().canonicalize().unwrap(); // macOS temp dirs sit behind the /var symlink
        let folder = root.join("api");
        fs::create_dir_all(folder.join("users")).unwrap();
        fs::write(folder.join("users/get.hurl"), "GET http://localhost").unwrap();
        fs::create_dir(root.join("taken")).unwrap();
        assert!(relocate(&folder, &root.join("taken")).is_err());
        let moved = root.join("renamed");
        relocate(&folder, &moved).unwrap();
        assert_eq!(fs::read_to_string(moved.join("users/get.hurl")).unwrap(), "GET http://localhost");

        let backup = stash(&moved).unwrap();
        assert!(!moved.exists());
        fs::create_dir(&moved).unwrap();
        assert!(restore(&moved, &backup).is_err());
        fs::remove_dir(&moved).unwrap();
        restore(&moved, &backup).unwrap();
        assert!(moved.join("users/get.hurl").is_file());
        backup.close().unwrap();
        assert!(moved.join("users/get.hurl").is_file());
    }
}
