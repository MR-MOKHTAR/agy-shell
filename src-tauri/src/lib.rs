mod agy;
mod export;
mod install;
mod pty;
mod skills;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .manage(agy::AgyState::default())
        .manage(pty::PtyState::default())
        .manage(install::InstallState::default())
        .setup(|_app| {
            export::cleanup_temp_exports();
            Ok(())
        })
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
            export::export_docx,
            export::export_text,
            export::temp_export_path,
            export::pdf::export_pdf,
            export::pdf::pdf_browser_available,
            install::install_agy,
            install::install_agy_cancel,
            pty::pty_start,
            pty::pty_write,
            pty::pty_resize,
            pty::pty_kill,
            pty::probe_account_tui,
            skills::ensure_skills,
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
