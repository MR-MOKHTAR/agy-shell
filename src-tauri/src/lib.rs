mod agy;
mod batch;
mod export;
mod install;
mod pty;
mod skills;
mod storage;
mod tray;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();
    #[cfg(desktop)]
    {
        builder = builder
            .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
                tray::show_main_window(app);
            }))
            .plugin(tauri_plugin_updater::Builder::new().build())
            .plugin(tauri_plugin_process::init());
    }
    builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .manage(agy::AgyState::default())
        .manage(pty::PtyState::default())
        .manage(install::InstallState::default())
        .manage(tray::TrayState::default())
        .setup(|app| {
            export::cleanup_temp_exports();
            tray::setup(app)?;
            Ok(())
        })
        .on_window_event(tray::handle_window_event)
        .invoke_handler(tauri::generate_handler![
            agy::detect_agy,
            agy::list_models,
            agy::get_quota,
            agy::get_account_info,
            agy::check_agy_update,
            agy::run_agy,
            agy::cancel_agy,
            agy::read_text_file,
            agy::write_text_file,
            agy::file_info,
            batch::scan_folder,
            batch::inspect_files,
            batch::pdf_info,
            batch::pdf_split,
            batch::read_document_text,
            batch::clear_pdf_chunks,
            export::export_docx,
            export::export_text,
            export::temp_export_path,
            export::pdf::export_pdf,
            export::pdf::pdf_browser_available,
            install::install_agy,
            install::update_agy,
            install::install_agy_cancel,
            pty::pty_start,
            pty::pty_write,
            pty::pty_resize,
            pty::pty_kill,
            pty::probe_account_tui,
            skills::ensure_skills,
            storage::appdata_root,
            storage::appdata_write,
            storage::appdata_read,
            storage::appdata_remove,
            storage::appdata_list,
            storage::appdata_size,
            tray::set_tray_labels,
            tray::set_close_to_tray,
            tray::quit_app,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app_handle, event| {
            if let tauri::RunEvent::Exit = event {
                app_handle.state::<pty::PtyState>().kill_all();
                app_handle.state::<install::InstallState>().cancel();
            }
        });
}
