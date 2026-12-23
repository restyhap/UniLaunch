//! 非 macOS 平台的占位实现：保持命令签名一致，不提供手势能力。

use super::GestureStatus;
use std::path::PathBuf;
use tauri::AppHandle;

fn unsupported_status() -> GestureStatus {
    GestureStatus {
        supported: false,
        enabled: false,
        permission: "unavailable".to_string(),
        running: false,
        devices: 0,
        frames_seen: 0,
        last_error: None,
        system_conflicts: Vec::new(),
        takeover_active: false,
    }
}

pub fn initialize(_app: AppHandle, _enabled: bool, _config_dir: PathBuf) {}

pub fn status() -> GestureStatus {
    unsupported_status()
}

pub fn set_enabled(_app: &AppHandle, _enabled: bool) -> Result<GestureStatus, String> {
    Ok(unsupported_status())
}

pub fn request_permission() -> Result<GestureStatus, String> {
    Ok(unsupported_status())
}

pub fn open_privacy_settings() -> Result<(), String> {
    Err("仅 macOS 支持触控板手势".to_string())
}

pub fn takeover_system_gestures() -> Result<GestureStatus, String> {
    Err("仅 macOS 支持接管系统触控板手势".to_string())
}

pub fn restore_system_gestures() -> Result<GestureStatus, String> {
    Ok(unsupported_status())
}

pub fn open_trackpad_settings() -> Result<(), String> {
    Err("仅 macOS 支持打开触控板设置".to_string())
}

pub fn on_app_exit() {}
