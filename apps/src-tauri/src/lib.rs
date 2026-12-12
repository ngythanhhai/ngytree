mod commands;
mod media;

use commands::TauriSessionEvents;
use ngytree_core::session::SessionManager;
use std::sync::Arc;
use tauri::webview::PageLoadEvent;
use tauri::{Manager, RunEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        // Image, video and audio files for the viewer; see media.rs.
        .register_asynchronous_uri_scheme_protocol(media::SCHEME, |_ctx, request, responder| {
            // Reading a large range must not hold up the thread that runs the webview.
            tauri::async_runtime::spawn_blocking(move || responder.respond(media::respond(&request)));
        })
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
        // A page that (re)loads has lost track of every terminal, so nothing could
        // read their output or close them any more: end them.
        .on_page_load(|webview, payload| {
            if payload.event() == PageLoadEvent::Started
                && let Some(sessions) = webview.try_state::<Arc<SessionManager>>()
            {
                sessions.kill_all();
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_encodings,
            commands::list_dir,
            commands::read_file,
            commands::write_file,
            commands::file_stamp,
            commands::create_entry,
            commands::rename_entry,
            commands::move_entry,
            commands::copy_entry,
            commands::search_text,
            commands::list_files,
            commands::delete_entry,
            commands::git_status,
            commands::git_branches,
            commands::github_pulls,
            commands::github_issues,
            commands::git_stage,
            commands::git_unstage,
            commands::git_commit,
            commands::git_head_file,
            commands::session_spawn,
            commands::session_write,
            commands::session_resize,
            commands::session_kill,
            commands::chat_links,
            commands::paths_missing,
            commands::files_among,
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
