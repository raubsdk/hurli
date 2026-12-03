pub mod decoding;
pub mod documents;
pub mod environments;
pub mod execution;
pub mod history;
pub mod keychain;
pub mod process;
pub mod report;
#[cfg(target_os = "macos")]
pub mod window_geometry;

use tauri::Manager;

/// Whether this copy can install updates itself: macOS and Windows, and on Linux only the AppImage (a .deb or .rpm
/// install is the package manager's to update).
fn updatable() -> bool {
    cfg!(not(target_os = "linux")) || std::env::var_os("APPIMAGE").is_some()
}

/// The UI asks before offering to install an update; elsewhere it points to the download page instead.
#[tauri::command]
fn can_update() -> bool {
    cfg!(desktop) && updatable()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // Register before Tauri creates configured windows so restoration and tracking attach.
    #[cfg(desktop)]
    let builder = {
        let plugin = tauri_plugin_window_state::Builder::default();
        // macOS coordinates are restored separately in logical points.
        #[cfg(target_os = "macos")]
        let plugin = plugin.with_state_flags(tauri_plugin_window_state::StateFlags::all()
            - tauri_plugin_window_state::StateFlags::POSITION
            - tauri_plugin_window_state::StateFlags::SIZE);
        // The updater (see can_update) reads latest.json from the latest GitHub release; process relaunches after it.
        builder.plugin(plugin.build()).plugin(tauri_plugin_process::init())
    };

    builder
        .manage(execution::Runner::default())
        .manage(documents::DeletedFiles::default())
        .manage(documents::Dropped::default())
        // Files dropped from the file manager: remember what was dropped, so import_files copies only those. A
        // webview window reports drops as a window or a webview event depending on the platform, so listen to both.
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = event
                && let Ok(mut dropped) = window.state::<documents::Dropped>().0.lock()
            {
                *dropped = paths.clone();
            }
        })
        .on_webview_event(|webview, event| {
            if let tauri::WebviewEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = event
                && let Ok(mut dropped) = webview.state::<documents::Dropped>().0.lock()
            {
                *dropped = paths.clone();
            }
        })
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_persisted_scope::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|_app| {
            #[cfg(target_os = "macos")]
            window_geometry::install(_app.handle())?;
            #[cfg(desktop)]
            if updatable() {
                _app.handle().plugin(tauri_plugin_updater::Builder::new().build())?;
            }
            // Run folders a crash left behind (see execution::sweep_stale), off the startup path.
            std::thread::spawn(|| execution::sweep_stale(&std::env::temp_dir(), execution::RUN_FOLDERS, std::time::Duration::from_secs(24 * 3600)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            can_update,
            execution::run_hurl,
            execution::cancel_run,
            execution::check_hurl,
            execution::read_body,
            execution::save_body,
            execution::release_run,
            documents::save_document,
            documents::read_document,
            documents::create_document,
            environments::list_environments,
            environments::environment_variable_names,
            keychain::keychain_names,
            keychain::keychain_set,
            keychain::keychain_remove,
            history::list_history,
            history::open_history,
            history::clear_history,
            documents::import_files,
            documents::create_folder,
            documents::move_document,
            documents::scan_collection,
            documents::delete_document,
            documents::undo_delete,
            documents::finish_delete
        ])
        .build(tauri::generate_context!())
        .expect("Hurli must initialize its desktop runtime")
        .run(|app, event| {
            // Managed state isn't dropped on exit, so delete kept response bodies explicitly.
            if let tauri::RunEvent::Exit = event
                && let Ok(mut runs) = app.state::<execution::Runner>().runs.lock()
            {
                runs.clear();
            }
            if let tauri::RunEvent::ExitRequested { api, code, .. } = event {
                // Route OS/menu Quit through the same unsaved-document prompt as Close. A restart to finish an update
                // asked about unsaved edits before installing, so it only stops the runs.
                if code != Some(tauri::RESTART_EXIT_CODE)
                    && let Some(window) = app.get_webview_window("main")
                {
                    api.prevent_exit();
                    let _ = window.close();
                } else {
                    let runner = app.state::<execution::Runner>();
                    let active = std::sync::Arc::clone(&runner.active);
                    let running = runner.cancel_all();
                    if running {
                        api.prevent_exit();
                        let app = app.clone();
                        tauri::async_runtime::spawn(async move {
                            // Let every run reap its engine and delete its temporary report.
                            while active.lock().map(|runs| !runs.is_empty()).unwrap_or(false) {
                                tokio::time::sleep(std::time::Duration::from_millis(25)).await;
                            }
                            app.exit(0);
                        });
                    }
                }
            }
        });
}
