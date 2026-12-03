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

/// A file opened for editing: its text and whether it was read-only when opened.
#[derive(serde::Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct OpenedDocument {
    pub source: String,
    pub read_only: bool,
}

/// Reads a file for the editor in one call: size limit, strict UTF-8 (a BOM is kept as text), and the read-only flag.
pub fn read(path: &Path) -> Result<OpenedDocument, String> {
    let metadata = fs::metadata(path).map_err(|e| e.to_string())?;
    if metadata.len() > 2 * 1024 * 1024 {
        return Err("This file is larger than the 2 MB editor limit.".into());
    }
    let source = String::from_utf8(fs::read(path).map_err(|e| e.to_string())?).map_err(|_| "This file isn't UTF-8 text.".to_string())?;
    Ok(OpenedDocument { source, read_only: metadata.permissions().readonly() })
}

#[tauri::command]
pub async fn read_document(app: tauri::AppHandle, path: String) -> Result<OpenedDocument, String> {
    let path = PathBuf::from(path);
    if !app.fs_scope().is_allowed(&path) {
        return Err("Open this file's collection folder before opening it.".into());
    }
    tauri::async_runtime::spawn_blocking(move || read(&path)).await.map_err(|e| e.to_string())?
}

/// Create a new Hurl file within a picker-authorized folder, without overwriting.
#[tauri::command]
pub fn create_document(app: tauri::AppHandle, directory: String, name: String) -> Result<String, String> {
    if !crate::environments::is_editable_name(&name) {
        return Err("Enter a .hurl or environment (.env.<name>) filename, without folders or special characters.".into());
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

/// Every regular file in the collection, skipping symlinks, hidden folders (`.git`), `node_modules` and pending
/// deletions. Environment discovery walks the collection with it.
pub fn collection_files(root: &Path) -> Vec<PathBuf> {
    let mut files = Vec::new();
    let mut pending = vec![root.to_path_buf()];
    while let Some(directory) = pending.pop() {
        let Ok(entries) = fs::read_dir(&directory) else { continue };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let Ok(kind) = entry.file_type() else { continue };
            if kind.is_symlink() || name.starts_with(".hurli-deleted-") {
                continue;
            }
            if kind.is_dir() {
                if !name.starts_with('.') && name != "node_modules" {
                    pending.push(entry.path());
                }
            } else if kind.is_file() {
                files.push(entry.path());
            }
        }
    }
    files.sort();
    files
}

/// One tree row, shaped like the UI's `Entry`.
#[derive(serde::Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TreeEntry {
    pub path: String,
    pub name: String,
    pub is_directory: bool,
}

/// Every folder of the collection with its visible entries, keyed by folder path, in one walk. Folders are listed
/// except hidden ones (`.git`) and `node_modules`; files only when Hurli edits them (`.hurl` and environment files).
/// Symlinks and pending deletions are skipped. Paths are built from `root` as given, so they match the UI's paths.
pub fn scan(root: &Path) -> Result<std::collections::HashMap<String, Vec<TreeEntry>>, String> {
    let mut tree = std::collections::HashMap::new();
    let mut pending = vec![root.to_path_buf()];
    while let Some(directory) = pending.pop() {
        let entries = match fs::read_dir(&directory) {
            Ok(entries) => entries,
            Err(error) if directory == root => return Err(error.to_string()),
            Err(_) => continue, // an unreadable subfolder shows as empty
        };
        let mut rows = Vec::new();
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let Ok(kind) = entry.file_type() else { continue };
            if kind.is_symlink() || name.starts_with(".hurli-deleted-") {
                continue;
            }
            let path = entry.path();
            if kind.is_dir() && !name.starts_with('.') && name != "node_modules" {
                pending.push(path.clone());
                rows.push(TreeEntry { path: path.to_string_lossy().into_owned(), name, is_directory: true });
            } else if kind.is_file() && crate::environments::is_editable_name(&name) {
                rows.push(TreeEntry { path: path.to_string_lossy().into_owned(), name, is_directory: false });
            }
        }
        tree.insert(directory.to_string_lossy().into_owned(), rows);
    }
    Ok(tree)
}

/// Reads every listed file up to the editor limit once, a few at a time on a background thread, and drops the bytes.
/// In iCloud Drive with "Optimize Mac Storage", a file can be "dataless" (its contents evicted): the first read
/// downloads it, which took 1–2 s per file when it happened on the user's click. Reading the collection as it opens
/// moves that wait into the background; until 24 November the tree's method labels did this as a side effect.
/// ponytail: reads the whole collection; limit to recently used files if huge collections make opening busy.
fn prefetch(tree: &std::collections::HashMap<String, Vec<TreeEntry>>) {
    let files: Vec<PathBuf> = tree.values().flatten().filter(|entry| !entry.is_directory).map(|entry| PathBuf::from(&entry.path)).collect();
    std::thread::spawn(move || {
        for batch in files.chunks(8) {
            std::thread::scope(|scope| {
                for path in batch {
                    scope.spawn(move || {
                        if fs::metadata(path).is_ok_and(|metadata| metadata.len() <= 2 * 1024 * 1024) {
                            let _ = fs::read(path);
                        }
                    });
                }
            });
        }
    });
}

/// Scans the whole collection once, off the main thread, so folders open with their contents already known.
/// `prefetch` (when the collection opens) also brings every file's contents local in the background.
#[tauri::command]
pub async fn scan_collection(app: tauri::AppHandle, root: String, prefetch: Option<bool>) -> Result<std::collections::HashMap<String, Vec<TreeEntry>>, String> {
    let path = PathBuf::from(&root);
    if !path.exists() {
        return Err("No such file or directory".into());
    }
    if !app.fs_scope().is_allowed(&path) {
        return Err("Not allowed: open this folder again to grant access.".into());
    }
    let tree = tauri::async_runtime::spawn_blocking(move || scan(&path)).await.map_err(|e| e.to_string())??;
    if prefetch == Some(true) {
        self::prefetch(&tree);
        let folders: Vec<PathBuf> = tree.keys().map(PathBuf::from).collect();
        std::thread::spawn(move || sweep_deleted(&folders));
    }
    Ok(tree)
}

/// Deletes `.hurli-deleted-*` backups a crash left in the collection's folders. Normally a backup goes when its undo
/// period ends or the app exits; one left untouched for a day is past any undo, in this window or another.
pub fn sweep_deleted(folders: &[PathBuf]) -> usize {
    folders.iter().map(|folder| crate::execution::sweep_stale(folder, &[".hurli-deleted-"], std::time::Duration::from_secs(24 * 3600))).sum()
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
    // ponytail: any run blocks moves and deletes, since a run reads files next to its own; scope it to the run's folder if this gets in the way.
    if runner.is_running()? { return Err("Wait for running requests to finish before moving files.".into()); }
    let root = regular_path(Path::new(&root))?;
    let source = inside_root(&root, Path::new(&path))?;
    let directory = regular_path(Path::new(&directory))?;
    let folder = source.is_dir();
    let filename = name.as_deref().unwrap_or(source.file_name().and_then(|value| value.to_str()).ok_or("Invalid filename")?);
    let valid = if folder {
        !filename.is_empty() && filename.trim() == filename && !filename.starts_with('.') && !filename.chars().any(|c| c.is_control() || "/\\:*?\"<>|".contains(c))
    } else {
        crate::environments::is_editable_name(filename)
    };
    if !valid {
        return Err(if folder { "Enter a folder name without slashes or special characters." } else { "Enter a .hurl or environment (.env.<name>) filename without folders or special characters." }.into());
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
    if case_only(source, destination) {
        // On a case-insensitive disk the new name "exists" because it is the same entry, so the checks below would
        // refuse it. Only an entry the folder lists under exactly the new name (a case-sensitive disk) is another file.
        let name = destination.file_name();
        let taken = fs::read_dir(destination.parent().ok_or("Missing parent folder")?).map_err(|e| e.to_string())?.flatten().any(|entry| Some(entry.file_name().as_os_str()) == name);
        if taken { return Err("A file or folder with that name already exists there.".into()); }
        // ponytail: check-then-rename, like folders below.
        return fs::rename(source, destination).map_err(|e| format!("Could not rename: {e}"));
    }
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

/// The same folder and a name that differs only in letter case.
fn case_only(source: &Path, destination: &Path) -> bool {
    let (Some(from), Some(to)) = (source.file_name(), destination.file_name()) else { return false };
    source.parent() == destination.parent() && from != to && from.to_string_lossy().to_lowercase() == to.to_string_lossy().to_lowercase()
}

/// The paths the OS last dropped on the window (lib.rs records them), so `import_files` copies only what the user
/// dropped, whatever the page asks for.
#[derive(Default)]
pub struct Dropped(pub std::sync::Mutex<Vec<PathBuf>>);

/// Copies files and folders dropped from the file manager into `directory`, the collection root or a folder in it.
/// Nothing is replaced: a taken name gets " 2", " 3"… before its extension. Symlinks are skipped. Returns the new
/// top-level paths.
#[tauri::command]
pub async fn import_files(app: tauri::AppHandle, dropped: tauri::State<'_, Dropped>, root: String, directory: String, paths: Vec<String>) -> Result<Vec<String>, String> {
    let root = regular_path(Path::new(&root))?;
    let directory = regular_path(Path::new(&directory))?;
    if !directory.is_dir() || !directory.starts_with(&root) || !app.fs_scope().is_allowed(&directory) {
        return Err("Drop files on the open collection.".into());
    }
    let sources: Vec<PathBuf> = paths.iter().map(PathBuf::from).collect();
    let allowed = dropped.0.lock().map_err(|_| "Drop state unavailable")?.clone();
    if sources.is_empty() || sources.iter().any(|source| !allowed.contains(source)) {
        return Err("Drop the files again.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        sources.iter().map(|source| import(source, &directory).map(|path| path.to_string_lossy().into_owned())).collect()
    }).await.map_err(|e| e.to_string())?
}

/// Copies `source` into `directory` under a free name.
pub fn import(source: &Path, directory: &Path) -> Result<PathBuf, String> {
    let metadata = fs::symlink_metadata(source).map_err(|e| format!("Could not read {}: {e}", source.display()))?;
    if metadata.file_type().is_symlink() {
        return Err(format!("{} is a link. Drop what it points to instead.", source.display()));
    }
    if metadata.is_dir() && directory.starts_with(source.canonicalize().map_err(|e| e.to_string())?) {
        return Err("A folder can't be copied into itself.".into());
    }
    let name = source.file_name().ok_or("Invalid filename")?;
    let mut destination = directory.join(name);
    let stem = if metadata.is_dir() { name.to_string_lossy().into_owned() } else { Path::new(name).file_stem().unwrap_or(name).to_string_lossy().into_owned() };
    let extension = Path::new(name).extension().filter(|_| !metadata.is_dir()).map(|extension| format!(".{}", extension.to_string_lossy())).unwrap_or_default();
    for number in 2.. {
        if fs::symlink_metadata(&destination).is_err() { break; }
        if number > 1000 { return Err("Too many copies with that name.".into()); }
        destination = directory.join(format!("{stem} {number}{extension}"));
    }
    copy(source, &destination)?;
    Ok(destination)
}

/// Copies a file or a folder's contents, never replacing anything; symlinks inside a folder are skipped.
fn copy(source: &Path, destination: &Path) -> Result<(), String> {
    let failed = |error: std::io::Error| format!("Could not copy {}: {error}", source.display());
    if fs::symlink_metadata(source).map_err(failed)?.is_dir() {
        fs::create_dir(destination).map_err(failed)?;
        for entry in fs::read_dir(source).map_err(failed)?.flatten() {
            if entry.file_type().is_ok_and(|kind| !kind.is_symlink()) {
                copy(&entry.path(), &destination.join(entry.file_name()))?;
            }
        }
        return Ok(());
    }
    let mut target = fs::OpenOptions::new().write(true).create_new(true).open(destination).map_err(failed)?;
    std::io::copy(&mut fs::File::open(source).map_err(failed)?, &mut target).map_err(failed)?;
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
    // ponytail: any run blocks moves and deletes, since a run reads files next to its own; scope it to the run's folder if this gets in the way.
    if runner.is_running()? { return Err("Wait for running requests to finish before deleting files.".into()); }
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

    /// Dropped from the file manager: copies under a free name, folders whole without their symlinks, never into themselves.
    #[test]
    pub fn imports_dropped_files_without_replacing_anything() {
        let outside = tempfile::tempdir().unwrap();
        let collection = tempfile::tempdir().unwrap();
        let (outside, collection) = (outside.path().canonicalize().unwrap(), collection.path().canonicalize().unwrap());
        fs::write(outside.join("a.hurl"), "GET http://a\n").unwrap();
        fs::create_dir_all(outside.join("folder/nested")).unwrap();
        fs::write(outside.join("folder/nested/b.hurl"), "b").unwrap();
        fs::write(collection.join("a.hurl"), "mine").unwrap();
        assert_eq!(import(&outside.join("a.hurl"), &collection).unwrap(), collection.join("a 2.hurl"));
        assert_eq!(import(&outside.join("a.hurl"), &collection).unwrap(), collection.join("a 3.hurl"));
        assert_eq!(fs::read_to_string(collection.join("a.hurl")).unwrap(), "mine");
        assert_eq!(fs::read_to_string(collection.join("a 2.hurl")).unwrap(), "GET http://a\n");
        #[cfg(unix)]
        std::os::unix::fs::symlink(outside.join("a.hurl"), outside.join("folder/link.hurl")).unwrap();
        assert_eq!(import(&outside.join("folder"), &collection).unwrap(), collection.join("folder"));
        assert_eq!(fs::read_to_string(collection.join("folder/nested/b.hurl")).unwrap(), "b");
        assert!(!collection.join("folder/link.hurl").exists());
        assert_eq!(import(&outside.join("folder"), &collection).unwrap(), collection.join("folder 2"));
        assert!(import(&collection.join("folder"), &collection.join("folder/nested")).unwrap_err().contains("into itself"));
        #[cfg(unix)]
        assert!(import(&outside.join("folder/link.hurl"), &collection).unwrap_err().contains("link"));
    }

    /// S6.4 budget: the large sample folder (examples/samples/generate.ts) scans in under 500 ms.
    /// `cargo test --release scan_large_sample -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn scan_large_sample() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../examples/samples/large-folder");
        assert!(root.is_dir(), "run `bun examples/samples/generate.ts` first");
        let mut times = Vec::new();
        for _ in 0..5 {
            let start = std::time::Instant::now();
            let tree = scan(&root).unwrap();
            times.push(start.elapsed());
            assert_eq!(tree.values().flatten().filter(|entry| !entry.is_directory).count(), 2000);
        }
        times.sort();
        println!("scan large-folder: median {:?}", times[2]);
        assert!(times[2] < std::time::Duration::from_millis(500));
    }

    #[test]
    pub fn reads_documents_whole_or_not_at_all() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("a.hurl");
        fs::write(&path, "\u{feff}GET http://localhost\r\n").unwrap();
        let opened = read(&path).unwrap();
        assert_eq!((opened.source.as_str(), opened.read_only), ("\u{feff}GET http://localhost\r\n", false));
        fs::write(&path, [0xff, 0xfe, 0x00]).unwrap();
        assert!(read(&path).unwrap_err().contains("UTF-8"));
        fs::write(&path, vec![b'a'; 2 * 1024 * 1024 + 1]).unwrap();
        assert!(read(&path).unwrap_err().contains("2 MB"));
        assert!(read(&directory.path().join("missing.hurl")).is_err());
    }

    #[test]
    pub fn scans_the_whole_collection_in_one_walk() {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path();
        for folder in ["api/users", ".git", "node_modules/pkg", "empty"] {
            fs::create_dir_all(root.join(folder)).unwrap();
        }
        for file in ["a.hurl", ".env.local", "notes.txt", "api/users/get.hurl", ".git/x.hurl", "node_modules/pkg/y.hurl"] {
            fs::write(root.join(file), "").unwrap();
        }
        let tree = scan(root).unwrap();
        let names = |folder: &Path| {
            let mut names: Vec<_> = tree[&folder.to_string_lossy().into_owned()].iter().map(|entry| (entry.name.as_str(), entry.is_directory)).collect();
            names.sort();
            names
        };
        assert_eq!(names(root), [(".env.local", false), ("a.hurl", false), ("api", true), ("empty", true)]);
        assert_eq!(names(&root.join("api")), [("users", true)]);
        assert_eq!(names(&root.join("api/users")), [("get.hurl", false)]);
        assert!(names(&root.join("empty")).is_empty());
        assert_eq!(tree.len(), 4); // no .git or node_modules
        assert!(scan(&root.join("missing")).is_err());
    }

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

    /// A rename that changes only letter case works whether the disk ignores case or not, and never replaces a
    /// different file that a case-sensitive disk lists under the new name.
    #[test]
    pub fn renames_by_letter_case() {
        let temporary = tempfile::tempdir().unwrap();
        let root = temporary.path().canonicalize().unwrap();
        fs::write(root.join("get.hurl"), "GET http://localhost").unwrap();
        relocate(&root.join("get.hurl"), &root.join("Get.hurl")).unwrap();
        let names: Vec<_> = fs::read_dir(&root).unwrap().map(|entry| entry.unwrap().file_name().into_string().unwrap()).collect();
        assert_eq!(names, ["Get.hurl"]);
        assert_eq!(fs::read_to_string(root.join("Get.hurl")).unwrap(), "GET http://localhost");
        fs::create_dir(root.join("api")).unwrap();
        relocate(&root.join("api"), &root.join("API")).unwrap();
        assert!(fs::read_dir(&root).unwrap().any(|entry| entry.unwrap().file_name() == "API"));
        // A case-sensitive disk can hold both names; the other file must survive.
        if fs::write(root.join("GET.hurl"), "other").is_ok() && fs::read_dir(&root).unwrap().count() == 3 {
            assert!(relocate(&root.join("Get.hurl"), &root.join("GET.hurl")).unwrap_err().contains("already exists"));
            assert_eq!(fs::read_to_string(root.join("GET.hurl")).unwrap(), "other");
        }
    }

    /// Delete backups a crash left behind go once a day old; a fresh one (a live undo) and other hidden folders stay.
    #[test]
    pub fn sweeps_stale_delete_backups() {
        let temporary = tempfile::tempdir().unwrap();
        let root = temporary.path().to_path_buf();
        fs::create_dir(root.join("api")).unwrap();
        for folder in [".hurli-deleted-old", "api/.hurli-deleted-old", ".hurli-deleted-new", ".git"] {
            fs::create_dir(root.join(folder)).unwrap();
            fs::write(root.join(folder).join("get.hurl"), "x").unwrap();
        }
        let old = std::time::SystemTime::now() - std::time::Duration::from_secs(2 * 24 * 3600);
        for folder in [".hurli-deleted-old", "api/.hurli-deleted-old", ".git"] {
            fs::File::open(root.join(folder)).unwrap().set_modified(old).unwrap();
        }
        let folders: Vec<PathBuf> = scan(&root).unwrap().keys().map(PathBuf::from).collect();
        assert_eq!(sweep_deleted(&folders), 2);
        assert!(root.join(".hurli-deleted-new/get.hurl").is_file());
        assert!(root.join(".git/get.hurl").is_file());
        assert!(!root.join("api/.hurli-deleted-old").exists());
    }
}
