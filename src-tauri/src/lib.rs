pub mod documents;
pub mod environments;
pub mod execution;
pub mod process;
pub mod report;
#[cfg(target_os = "macos")]
pub mod window_geometry;

use tauri::Manager;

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
        builder.plugin(plugin.build())
    };

    builder
        .manage(execution::Runner::default())
        .manage(documents::DeletedFiles::default())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_persisted_scope::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|_app| {
            #[cfg(target_os = "macos")]
            window_geometry::install(_app.handle())?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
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
            if let tauri::RunEvent::ExitRequested { api, .. } = event {
                // Route OS/menu Quit through the same unsaved-document prompt as Close.
                if let Some(window) = app.get_webview_window("main") {
                    api.prevent_exit();
                    let _ = window.close();
                } else {
                    let runner = app.state::<execution::Runner>();
                    let active = std::sync::Arc::clone(&runner.active);
                    let running = active
                        .lock()
                        .map(|slot| {
                            if let Some(run) = slot.as_ref() {
                                let _ = run.cancel.send(true);
                                true
                            } else {
                                false
                            }
                        })
                        .unwrap_or(false);
                    if running {
                        api.prevent_exit();
                        let app = app.clone();
                        tauri::async_runtime::spawn(async move {
                            // Let the command reap its child and delete its temporary report.
                            while active.lock().map(|slot| slot.is_some()).unwrap_or(false) {
                                tokio::time::sleep(std::time::Duration::from_millis(25)).await;
                            }
                            app.exit(0);
                        });
                    }
                }
            }
        });
}
