//! System tray icon, menu localization, and close-to-tray lifecycle management.
//!
//! On Linux the tray uses the `linux-ksni` feature (StatusNotifierItem over D-Bus) instead of
//! libappindicator, whose GTK/dbusmenu menu could open empty on some desktops. With ksni a
//! left click emits `TrayIconEvent::Click` (shows the window) and the menu opens on right click.

use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

use serde::Deserialize;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{App, AppHandle, Emitter, Manager, State, Window, WindowEvent};

pub const MAIN_WINDOW_LABEL: &str = "main";
pub const TRAY_ID: &str = "main";

const ID_SHOW_HIDE: &str = "show_hide";
const ID_NEW_CHAT: &str = "new_chat";
const ID_SETTINGS: &str = "settings";
const ID_CHECK_UPDATE: &str = "check_update";
const ID_QUIT: &str = "quit";

const EVENT_TRAY_ACTION: &str = "tray-action";
const EVENT_WINDOW_HIDDEN_TO_TRAY: &str = "window-hidden-to-tray";

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrayLabels {
    #[serde(alias = "show_hide")]
    pub show_hide: String,
    #[serde(alias = "new_chat")]
    pub new_chat: String,
    pub settings: String,
    #[serde(alias = "check_update")]
    pub check_update: String,
    pub quit: String,
    pub tooltip: String,
}

impl Default for TrayLabels {
    fn default() -> Self {
        Self {
            show_hide: "نمایش / پنهان کردن Scribely Studio".to_string(),
            new_chat: "گفتگوی تازه".to_string(),
            settings: "تنظیمات".to_string(),
            check_update: "بررسی به‌روزرسانی".to_string(),
            quit: "خروج از Scribely Studio".to_string(),
            tooltip: "Scribely Studio".to_string(),
        }
    }
}

#[derive(Clone)]
struct TrayHandles {
    icon: TrayIcon<tauri::Wry>,
    show_hide: MenuItem<tauri::Wry>,
    new_chat: MenuItem<tauri::Wry>,
    settings: MenuItem<tauri::Wry>,
    check_update: MenuItem<tauri::Wry>,
    quit: MenuItem<tauri::Wry>,
}

pub struct TrayState {
    close_to_tray: AtomicBool,
    hint_emitted: AtomicBool,
    handles: Mutex<Option<TrayHandles>>,
}

impl Default for TrayState {
    fn default() -> Self {
        Self {
            close_to_tray: AtomicBool::new(true),
            hint_emitted: AtomicBool::new(false),
            handles: Mutex::new(None),
        }
    }
}

impl TrayState {
    pub fn close_to_tray(&self) -> bool {
        self.close_to_tray.load(Ordering::Acquire)
    }

    pub fn set_close_to_tray(&self, enabled: bool) {
        self.close_to_tray.store(enabled, Ordering::Release);
    }

    /// Marks the one-time "window-hidden-to-tray" event as emitted for this process.
    /// Returns `true` only on the first call.
    pub fn mark_hint_emitted(&self) -> bool {
        !self.hint_emitted.swap(true, Ordering::AcqRel)
    }
}

pub fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

pub fn toggle_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let visible = window.is_visible().unwrap_or(false);
        let minimized = window.is_minimized().unwrap_or(false);
        if visible && !minimized {
            let _ = window.hide();
        } else {
            let _ = window.show();
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
    }
}

pub fn setup(app: &App) -> tauri::Result<()> {
    let defaults = TrayLabels::default();

    let show_hide = MenuItem::with_id(app, ID_SHOW_HIDE, &defaults.show_hide, true, None::<&str>)?;
    let new_chat = MenuItem::with_id(app, ID_NEW_CHAT, &defaults.new_chat, true, None::<&str>)?;
    let settings = MenuItem::with_id(app, ID_SETTINGS, &defaults.settings, true, None::<&str>)?;
    let check_update =
        MenuItem::with_id(app, ID_CHECK_UPDATE, &defaults.check_update, true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, ID_QUIT, &defaults.quit, true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &show_hide,
            &new_chat,
            &settings,
            &check_update,
            &separator,
            &quit,
        ],
    )?;

    let mut builder = TrayIconBuilder::<tauri::Wry>::with_id(TRAY_ID)
        .menu(&menu)
        .tooltip(&defaults.tooltip)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            ID_SHOW_HIDE => toggle_main_window(app),
            ID_NEW_CHAT => {
                show_main_window(app);
                let _ = app.emit(EVENT_TRAY_ACTION, ID_NEW_CHAT);
            }
            ID_SETTINGS => {
                show_main_window(app);
                let _ = app.emit(EVENT_TRAY_ACTION, ID_SETTINGS);
            }
            ID_CHECK_UPDATE => {
                show_main_window(app);
                let _ = app.emit(EVENT_TRAY_ACTION, ID_CHECK_UPDATE);
            }
            ID_QUIT => {
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    let icon = builder.build(app)?;

    let state = app.state::<TrayState>();
    if let Ok(mut guard) = state.handles.lock() {
        *guard = Some(TrayHandles {
            icon,
            show_hide,
            new_chat,
            settings,
            check_update,
            quit,
        });
    }

    Ok(())
}

pub fn handle_window_event(window: &Window, event: &WindowEvent) {
    if window.label() != MAIN_WINDOW_LABEL {
        return;
    }
    if let WindowEvent::CloseRequested { api, .. } = event {
        let state = window.state::<TrayState>();
        if state.close_to_tray() {
            api.prevent_close();
            let _ = window.hide();
            if state.mark_hint_emitted() {
                let _ = window.app_handle().emit(EVENT_WINDOW_HIDDEN_TO_TRAY, ());
            }
        }
    }
}

#[tauri::command]
pub async fn set_tray_labels(
    state: State<'_, TrayState>,
    labels: TrayLabels,
) -> Result<(), String> {
    let handles = {
        let guard = state.handles.lock().map_err(|e| e.to_string())?;
        guard.clone()
    };
    let Some(handles) = handles else {
        return Ok(());
    };
    handles
        .show_hide
        .set_text(&labels.show_hide)
        .map_err(|e| e.to_string())?;
    handles
        .new_chat
        .set_text(&labels.new_chat)
        .map_err(|e| e.to_string())?;
    handles
        .settings
        .set_text(&labels.settings)
        .map_err(|e| e.to_string())?;
    handles
        .check_update
        .set_text(&labels.check_update)
        .map_err(|e| e.to_string())?;
    handles
        .quit
        .set_text(&labels.quit)
        .map_err(|e| e.to_string())?;
    let _ = handles.icon.set_tooltip(Some(&labels.tooltip));
    Ok(())
}

#[tauri::command]
pub fn set_close_to_tray(state: State<'_, TrayState>, enabled: bool) {
    state.set_close_to_tray(enabled);
}

#[tauri::command]
pub fn quit_app(app: AppHandle) {
    app.exit(0);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_tray_labels_are_persian() {
        let labels = TrayLabels::default();
        assert_eq!(labels.show_hide, "نمایش / پنهان کردن Scribely Studio");
        assert_eq!(labels.new_chat, "گفتگوی تازه");
        assert_eq!(labels.settings, "تنظیمات");
        assert_eq!(labels.check_update, "بررسی به‌روزرسانی");
        assert_eq!(labels.quit, "خروج از Scribely Studio");
        assert_eq!(labels.tooltip, "Scribely Studio");
    }

    #[test]
    fn tray_labels_deserialize_camel_and_snake_case() {
        let camel: TrayLabels = serde_json::from_str(
            r#"{
                "showHide": "Show / Hide Scribely Studio",
                "newChat": "New conversation",
                "settings": "Settings",
                "checkUpdate": "Check for updates",
                "quit": "Quit Scribely Studio",
                "tooltip": "Scribely Studio"
            }"#,
        )
        .expect("camelCase labels should deserialize");
        let snake: TrayLabels = serde_json::from_str(
            r#"{
                "show_hide": "Show / Hide Scribely Studio",
                "new_chat": "New conversation",
                "settings": "Settings",
                "check_update": "Check for updates",
                "quit": "Quit Scribely Studio",
                "tooltip": "Scribely Studio"
            }"#,
        )
        .expect("snake_case labels should deserialize");
        assert_eq!(camel, snake);
    }

    #[test]
    fn tray_state_defaults_and_hint_once() {
        let state = TrayState::default();
        assert!(state.close_to_tray());
        state.set_close_to_tray(false);
        assert!(!state.close_to_tray());
        assert!(state.mark_hint_emitted());
        assert!(!state.mark_hint_emitted());
    }
}
