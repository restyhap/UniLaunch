//! 非 macOS 平台的占位实现：保持命令签名一致，不提供手势能力。

use super::GestureStatus;
use tauri::AppHandle;

pub fn initialize(_app: AppHandle, _enabled: bool) {}

pub fn status() -> GestureStatus {
    GestureStatus {
        supported: false,
        enabled: false,
        permission: "unavailable".to_string(),
        running: false,
        devices: 0,
        frames_seen: 0,
        last_error: None,
    }
}

pub fn set_enabled(_app: &AppHandle, _enabled: bool) -> Result<GestureStatus, String> {
    Ok(status())
}

pub fn request_permission() -> Result<GestureStatus, String> {
    Ok(status())
}

pub fn open_privacy_settings() -> Result<(), String> {
    Err("仅 macOS 支持触控板手势".to_string())
}
