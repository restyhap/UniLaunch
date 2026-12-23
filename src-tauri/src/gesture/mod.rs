//! UniLaunch 触控板手势子系统。
//!
//! - `pinch`：纯 Rust 的四指捏合状态机（可单测）；
//! - `macos`：通过私有 `MultitouchSupport.framework` 读取原始触点帧，
//!   在收到 PinchIn / PinchOut 时显示 / 隐藏主窗口；
//! - `system_gestures`：检测并（经用户确认后）接管系统默认的四指手势，支持恢复；
//! - `unsupported`：非 macOS 平台的空实现。
//!
//! 手势是全局的：即使 UniLaunch 窗口隐藏、其他应用（或桌面）在前台，
//! 原始触控板数据仍然会到达监听回调。

mod pinch;

#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "macos")]
mod system_gestures;
#[cfg(not(target_os = "macos"))]
mod unsupported;

#[cfg(target_os = "macos")]
use macos as platform;
#[cfg(not(target_os = "macos"))]
use unsupported as platform;

use serde::Serialize;
use std::path::PathBuf;
use tauri::AppHandle;

/// 返回给前端的手势运行状态。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GestureStatus {
    /// 当前系统是否具备监听所需的私有框架与符号（仅 macOS 可能为 true）。
    pub supported: bool,
    /// 用户设置中的开关是否开启。
    pub enabled: bool,
    /// "granted" | "denied" | "unavailable"
    pub permission: String,
    /// 监听是否已经启动，且至少有一个设备仍在运行。
    pub running: bool,
    /// 当前已注册回调的触控板设备数。
    pub devices: usize,
    /// 本次启动以来收到的有效帧数（用于排查“是否有数据”）。
    pub frames_seen: u64,
    /// 最近一次启动/运行失败的原因。
    pub last_error: Option<String>,
    /// 仍会抢占四指捏合的系统默认手势（例如「App」「显示桌面」）。
    pub system_conflicts: Vec<String>,
    /// 是否已通过 UniLaunch 接管并关闭了冲突的系统手势（存在可恢复的快照）。
    pub takeover_active: bool,
}

pub fn initialize(app: AppHandle, enabled: bool, config_dir: PathBuf) {
    platform::initialize(app, enabled, config_dir);
}

pub fn status() -> GestureStatus {
    platform::status()
}

pub fn set_enabled(app: &AppHandle, enabled: bool) -> Result<GestureStatus, String> {
    platform::set_enabled(app, enabled)
}

pub fn request_permission() -> Result<GestureStatus, String> {
    platform::request_permission()
}

pub fn open_privacy_settings() -> Result<(), String> {
    platform::open_privacy_settings()
}

pub fn takeover_system_gestures() -> Result<GestureStatus, String> {
    platform::takeover_system_gestures()
}

pub fn restore_system_gestures() -> Result<GestureStatus, String> {
    platform::restore_system_gestures()
}

pub fn open_trackpad_settings() -> Result<(), String> {
    platform::open_trackpad_settings()
}

/// 应用退出时恢复系统默认四指手势（非 macOS 为 no-op）。
pub fn on_app_exit() {
    platform::on_app_exit();
}
