mod commands;

use commands::TauriSessionEvents;
use ngytree_core::session::SessionManager;
use std::sync::Arc;
use tauri::{Manager, RunEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            match app.path().app_log_dir() {
                Ok(dir) => {
                    let path = ngytree_core::logfile::init(&dir);
                    log::info!(target: "ngytree", "NgyTree {} started, logging to {}", app.package_info().version, path.display());
                }
                Err(e) => eprintln!("No log folder, logging is off: {e}"),
            }
            let events = Arc::new(TauriSessionEvents {
                app: app.handle().clone(),
            });
            app.manage(Arc::new(SessionManager::new(events)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_encodings,
            commands::list_dir,
            commands::read_file,
            commands::write_file,
            commands::create_entry,
            commands::git_status,
            commands::git_head_file,
            commands::session_spawn,
            commands::session_write,
            commands::session_resize,
            commands::session_kill,
            commands::chat_links,
            commands::chat_list,
            commands::chat_read,
            commands::chat_agents,
            commands::chat_read_agent,
            commands::log_write,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            handle.state::<Arc<SessionManager>>().kill_all();
        }
    });
}
