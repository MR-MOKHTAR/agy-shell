mod agy;
mod export;
mod files;
mod install;
mod pty;
mod skills;
mod stt;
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
        .manage(stt::SttState::default())
        .setup(|app| {
            export::cleanup_temp_exports();
            stt::cleanup_tmp();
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
            export::export_docx,
            files::open_file,
            files::reveal_file,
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
            stt::stt_keys_list,
            stt::stt_key_add,
            stt::stt_key_remove,
            stt::stt_key_rename,
            stt::stt_key_reorder,
            stt::stt_key_test,
            stt::stt_prepare_audio,
            stt::stt_release_audio,
            stt::stt_gemini_upload,
            stt::stt_gemini_cached_file,
            stt::stt_gemini_release_audio,
            stt::stt_gemini_request,
            stt::stt_gemini_stream,
            stt::stt_gemini_live,
            stt::stt_groq_transcribe,
            stt::stt_cohere_transcribe,
            stt::record_devices,
            stt::record_default_folder,
            stt::record_cleanup,
            stt::record_start,
            stt::record_pause,
            stt::record_stop,
            stt::record_discard,
            stt::local::local_stt_catalog,
            stt::local::local_stt_download,
            stt::local::local_stt_download_cancel,
            stt::local::local_stt_remove,
            stt::local::local_stt_run,
            stt::local::local_stt_cancel,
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
                app_handle.state::<stt::SttState>().cancel_all();
            }
        });
}
