//! macOS 全局触控板手势监听。
//!
//! 通过 C 桥接层（`bridge.c`）使用 `dlopen` 调用私有
//! `MultitouchSupport.framework`，读取原始触点流；本模块负责：
//! - 把原始帧送给纯 Rust 的 `PinchDetector`；
//! - 在 `PinchIn` / `PinchOut` 时切回主线程显示 / 隐藏主窗口；
//! - 启动 / 停止监听、辅助功能权限检测与请求、睡眠唤醒后的健康恢复；
//! - 向上层返回 `GestureStatus`。

use super::pinch::{GestureDirection, PinchDetector, TouchPoint};
use super::system_gestures;
use super::GestureStatus;
use std::collections::HashMap;
use std::ffi::c_void;
use std::path::PathBuf;
use std::process::Command;
use std::sync::{Mutex, MutexGuard, OnceLock};
use std::thread;
use std::time::Duration;
use tauri::AppHandle;

#[repr(C)]
#[derive(Clone, Copy)]
struct RawTouch {
    x: f32,
    y: f32,
}

type FrameCallback = extern "C" fn(
    context: *mut c_void,
    device_id: u64,
    timestamp: f64,
    touches: *const RawTouch,
    count: i32,
);

extern "C" {
    fn ul_gesture_available() -> i32;
    fn ul_gesture_start(callback: FrameCallback, context: *mut c_void) -> i32;
    fn ul_gesture_stop();
    fn ul_gesture_running() -> i32;
    fn ul_gesture_device_count() -> i32;
    fn ul_gesture_permission_status() -> i32;
}

const MAX_TOUCHES: usize = 32;

struct RuntimeState {
    app: Option<AppHandle>,
    enabled: bool,
    started: bool,
    /// 当前监听器启动时辅助功能权限是否已授予；用于授权变化后自动重挂监听。
    last_trusted: bool,
    detectors: HashMap<u64, PinchDetector>,
    frames_seen: u64,
    last_error: Option<String>,
    config_dir: Option<PathBuf>,
}

static RUNTIME: OnceLock<Mutex<RuntimeState>> = OnceLock::new();
static DEBUG: OnceLock<bool> = OnceLock::new();

fn debug_enabled() -> bool {
    *DEBUG.get_or_init(|| {
        std::env::var("UNILAUNCH_GESTURE_DEBUG")
            .map(|value| value == "1")
            .unwrap_or(false)
    })
}
/// 串行化 start / stop / 健康检查（回调线程永远不拿这把锁）。
static CONTROL: Mutex<()> = Mutex::new(());
static HEALTH: OnceLock<()> = OnceLock::new();

fn runtime() -> &'static Mutex<RuntimeState> {
    RUNTIME.get_or_init(|| {
        Mutex::new(RuntimeState {
            app: None,
            enabled: false,
            started: false,
            last_trusted: false,
            detectors: HashMap::new(),
            frames_seen: 0,
            last_error: None,
            config_dir: None,
        })
    })
}

fn lock_runtime() -> MutexGuard<'static, RuntimeState> {
    runtime()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn lock_control() -> MutexGuard<'static, ()> {
    CONTROL
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn error_for_code(code: i32) -> String {
    match code {
        1 => "触控板监听回调无效".to_string(),
        2 => "当前系统未提供触控板多点触控框架（MultitouchSupport）".to_string(),
        3 => "当前系统缺少所需的手势接口符号".to_string(),
        4 => "未检测到可用的触控板设备".to_string(),
        5 => "触控板监听启动失败".to_string(),
        other => format!("触控板监听启动失败（错误码 {other}）"),
    }
}

/// 先不实现「四指张开隐藏」：PinchOut 仍由状态机识别，但不执行窗口操作。
/// 后续需要时把这里改为 true 即可恢复。
const ENABLE_PINCH_OUT_HIDE: bool = false;

fn dispatch_gesture(app: &AppHandle, direction: GestureDirection) {
    if direction == GestureDirection::PinchOut && !ENABLE_PINCH_OUT_HIDE {
        return;
    }
    let app_for_ui = app.clone();
    let result = app.run_on_main_thread(move || match direction {
        GestureDirection::PinchIn => crate::show_main_window(&app_for_ui),
        GestureDirection::PinchOut => crate::hide_main_window(&app_for_ui),
    });
    if let Err(err) = result {
        eprintln!("[unilaunch] 触控板手势事件派发失败：{err}");
    }
}

/// 开启四指手势时自动屏蔽会抢占的系统默认手势（系统「App」/「显示桌面」）。
/// 只有检测到冲突时才写偏好并重启 Dock；用户手动关闭过系统手势时不改动。
fn suppress_system_conflicts_if_needed(config_dir: &std::path::Path) {
    if system_gestures::active_conflicts().is_empty() {
        return;
    }
    if let Err(err) = system_gestures::takeover(config_dir) {
        eprintln!("[unilaunch] 自动接管系统默认四指手势失败：{err}");
    }
}

/// 由 C 桥接层在 MultitouchSupport 的回调线程上调用。
/// 只做坐标拷贝、状态机更新与向主线程派发，不执行任何阻塞 IO。
extern "C" fn frame_callback(
    _context: *mut c_void,
    device_id: u64,
    timestamp: f64,
    touches: *const RawTouch,
    count: i32,
) {
    if !(0..=MAX_TOUCHES as i32).contains(&count) || (count > 0 && touches.is_null()) {
        return;
    }
    let raw_slice: &[RawTouch] = if count > 0 {
        // SAFETY: C 桥接层保证 touches 指向 count 个连续的 ULGestureTouch。
        unsafe { std::slice::from_raw_parts(touches, count as usize) }
    } else {
        &[]
    };
    let mut points = [TouchPoint { x: 0.0, y: 0.0 }; MAX_TOUCHES];
    let mut len = 0_usize;
    for raw in raw_slice {
        if len >= MAX_TOUCHES {
            break;
        }
        if raw.x.is_finite() && raw.y.is_finite() {
            points[len] = TouchPoint { x: raw.x, y: raw.y };
            len += 1;
        }
    }

    let (direction, app) = {
        let mut state = lock_runtime();
        if !state.enabled || !state.started {
            return;
        }
        state.frames_seen = state.frames_seen.saturating_add(1);
        let direction = state
            .detectors
            .entry(device_id)
            .or_default()
            .on_frame(timestamp, &points[..len]);
        if debug_enabled()
            && (direction.is_some() || state.frames_seen <= 5 || state.frames_seen % 300 == 0)
        {
            // 只输出帧计数 / 触点数 / 方向，不打印触点坐标等行为数据。
            eprintln!(
                "[unilaunch][gesture] frame={} device={} active={} ts={:.3} -> {:?}",
                state.frames_seen, device_id, len, timestamp, direction
            );
        }
        let app = if direction.is_some() {
            state.app.clone()
        } else {
            None
        };
        (direction, app)
    };

    if let (Some(direction), Some(app)) = (direction, app) {
        dispatch_gesture(&app, direction);
    }
}

/// 启动监听；调用方必须持有 `CONTROL` 锁。
fn start_listener() -> Result<(), String> {
    let code = unsafe { ul_gesture_start(frame_callback, std::ptr::null_mut()) };
    if debug_enabled() || code != 0 {
        let devices = unsafe { ul_gesture_device_count() };
        eprintln!("[unilaunch][gesture] ul_gesture_start -> code={code}, devices={devices}");
    }
    let mut state = lock_runtime();
    if code == 0 {
        state.started = true;
        // 在持有权限时注册的监听器，授权被撤销后可能收不到帧；记录启动时的授权状态，
        // 后续 status() 轮询发现 false→true 时重新注册设备。
        state.last_trusted = unsafe { ul_gesture_permission_status() } == 1;
        state.last_error = None;
        state.frames_seen = 0;
        state.detectors.clear();
        Ok(())
    } else {
        state.started = false;
        state.last_trusted = false;
        let message = error_for_code(code);
        state.last_error = Some(message.clone());
        Err(message)
    }
}

/// 停止监听；调用方必须持有 `CONTROL` 锁。
fn stop_listener() {
    {
        let mut state = lock_runtime();
        state.started = false;
        state.last_trusted = false;
        state.detectors.clear();
    }
    // 先改状态再调用 C 停止：即使 stop 期间还有一帧在途，回调也会直接返回。
    unsafe { ul_gesture_stop() };
}

/// 定时检查设备是否仍在运行；macOS 睡眠唤醒后旧句柄可能失效，需要重新枚举。
fn health_loop() {
    loop {
        thread::sleep(Duration::from_secs(5));
        let _control = lock_control();
        let (enabled, started) = {
            let state = lock_runtime();
            (state.enabled, state.started)
        };
        if !enabled || !started {
            continue;
        }
        if unsafe { ul_gesture_running() } == 1 {
            continue;
        }
        stop_listener();
        let _ = start_listener();
    }
}

pub fn initialize(app: AppHandle, enabled: bool, config_dir: PathBuf) {
    {
        let mut state = lock_runtime();
        state.app = Some(app);
        state.enabled = enabled;
        state.config_dir = Some(config_dir.clone());
    }
    {
        let _control = lock_control();
        if enabled {
            // 默认开启四指手势时自动屏蔽系统默认的 App / 显示桌面四指手势，
            // 避免两边同时触发；原始值已快照，可在设置中恢复。
            suppress_system_conflicts_if_needed(&config_dir);
            // 监听器先启动；权限是否已授予由状态返回，前端会请求系统授权并给出引导。
            let _ = start_listener();
        } else if system_gestures::takeover_active(&config_dir) {
            // 上次在关闭手势的状态下退出（或配置被手动修改），把系统默认手势恢复回来。
            if let Err(err) = system_gestures::restore(&config_dir) {
                eprintln!("[unilaunch] 恢复系统默认手势失败：{err}");
            }
        }
    }
    let _ = HEALTH.get_or_init(|| {
        let _ = thread::Builder::new()
            .name("unilaunch-gesture-health".to_string())
            .spawn(health_loop);
    });
}

pub fn set_enabled(app: &AppHandle, enabled: bool) -> Result<GestureStatus, String> {
    let config_dir = {
        let mut state = lock_runtime();
        state.app = Some(app.clone());
        state.enabled = enabled;
        state.config_dir.clone()
    };
    {
        let _control = lock_control();
        // 总是先停再启：用户点「重新检测」时也走这里，以便授权后重新注册设备。
        stop_listener();
        if enabled {
            let _ = start_listener();
            if let Some(dir) = config_dir.as_deref() {
                suppress_system_conflicts_if_needed(dir);
            }
        } else if let Some(dir) = config_dir.as_deref() {
            // 关闭 UniLaunch 手势时，把系统默认四指手势还给系统。
            if system_gestures::takeover_active(dir) {
                if let Err(err) = system_gestures::restore(dir) {
                    eprintln!("[unilaunch] 恢复系统默认手势失败：{err}");
                }
            }
        }
    }
    Ok(status())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum PermissionSyncAction {
    None,
    MarkDistrusted,
    RestartListener,
}

/// 权限从未授予变为已授予时，仅重新注册监听器；撤销时只更新标记。
fn permission_sync_action(
    enabled: bool,
    started: bool,
    last_trusted: bool,
    trusted_now: bool,
) -> PermissionSyncAction {
    if !enabled || !started {
        return PermissionSyncAction::None;
    }
    match (last_trusted, trusted_now) {
        (false, true) => PermissionSyncAction::RestartListener,
        (true, false) => PermissionSyncAction::MarkDistrusted,
        _ => PermissionSyncAction::None,
    }
}

/// 用户在系统设置中更改辅助功能授权后（尤其撤销旧 ad-hoc 授权再添加当前应用），
/// 当前监听器可能是在未授权时注册的，帧不会恢复；这里自动重挂一次。
fn sync_listener_with_permission() {
    let trusted_now = unsafe { ul_gesture_permission_status() } == 1;
    let action = {
        let state = lock_runtime();
        permission_sync_action(state.enabled, state.started, state.last_trusted, trusted_now)
    };
    if action == PermissionSyncAction::None {
        return;
    }
    let _control = lock_control();
    let (enabled, started, last_trusted) = {
        let state = lock_runtime();
        (state.enabled, state.started, state.last_trusted)
    };
    match permission_sync_action(enabled, started, last_trusted, trusted_now) {
        PermissionSyncAction::RestartListener => {
            eprintln!("[unilaunch][gesture] 检测到辅助功能已授权，重新注册触控板监听");
            stop_listener();
            let _ = start_listener();
        }
        PermissionSyncAction::MarkDistrusted => {
            lock_runtime().last_trusted = false;
        }
        PermissionSyncAction::None => {}
    }
}

pub fn status() -> GestureStatus {
    sync_listener_with_permission();
    let _control = lock_control();
    let available = unsafe { ul_gesture_available() } == 1;
    let permission = if !available {
        "unavailable"
    } else if unsafe { ul_gesture_permission_status() } == 1 {
        "granted"
    } else {
        "denied"
    };
    let (enabled, started, frames_seen, last_error, config_dir) = {
        let state = lock_runtime();
        (
            state.enabled,
            state.started,
            state.frames_seen,
            state.last_error.clone(),
            state.config_dir.clone(),
        )
    };
    let running = started && unsafe { ul_gesture_running() } == 1;
    let devices = if started {
        (unsafe { ul_gesture_device_count() }).max(0) as usize
    } else {
        0
    };
    let system_conflicts = if available {
        system_gestures::active_conflicts()
    } else {
        Vec::new()
    };
    let takeover_active = config_dir
        .as_deref()
        .map(system_gestures::takeover_active)
        .unwrap_or(false);
    GestureStatus {
        supported: available,
        enabled,
        permission: permission.to_string(),
        running,
        devices,
        frames_seen,
        last_error,
        system_conflicts,
        takeover_active,
    }
}

pub fn request_permission() -> Result<GestureStatus, String> {
    // 不再调用 AXIsProcessTrustedWithOptions 的系统授权提示：macOS 27 的
    // universalAccessAuthWarn 在点击“打开系统设置”后可能长期残留不消失。
    // 由前端直接打开系统设置面板引导用户授权，避免残留弹窗。
    let trusted = unsafe { ul_gesture_permission_status() } == 1;
    if trusted {
        let _control = lock_control();
        let should_restart = {
            let state = lock_runtime();
            state.enabled && (!state.started || !state.last_trusted)
        };
        if should_restart {
            stop_listener();
            let _ = start_listener();
        }
    }
    Ok(status())
}

pub fn open_privacy_settings() -> Result<(), String> {
    Command::new("open")
        .arg("x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility")
        .spawn()
        .map(|_| ())
        .map_err(|err| format!("无法打开系统设置：{err}"))
}

fn require_config_dir() -> Result<PathBuf, String> {
    lock_runtime()
        .config_dir
        .clone()
        .ok_or_else(|| "配置目录尚未就绪".to_string())
}

pub fn takeover_system_gestures() -> Result<GestureStatus, String> {
    let config_dir = require_config_dir()?;
    {
        let _control = lock_control();
        system_gestures::takeover(&config_dir)?;
    }
    Ok(status())
}

pub fn restore_system_gestures() -> Result<GestureStatus, String> {
    let config_dir = require_config_dir()?;
    {
        let _control = lock_control();
        system_gestures::restore(&config_dir)?;
    }
    Ok(status())
}

pub fn open_trackpad_settings() -> Result<(), String> {
    Command::new("open")
        .arg("x-apple.systempreferences:com.apple.Trackpad-Settings.extension")
        .spawn()
        .map(|_| ())
        .map_err(|err| format!("无法打开触控板设置：{err}"))
}

/// 应用退出时调用：停止监听，并把接管前的系统默认四指手势精确恢复。
pub fn on_app_exit() {
    let _control = lock_control();
    stop_listener();
    let config_dir = lock_runtime().config_dir.clone();
    if let Some(dir) = config_dir.as_deref() {
        if system_gestures::takeover_active(dir) {
            if let Err(err) = system_gestures::restore(dir) {
                eprintln!("[unilaunch] 退出时恢复系统默认四指手势失败：{err}");
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn permission_grant_restarts_listener_only_when_enabled_and_started() {
        assert_eq!(
            permission_sync_action(true, true, false, true),
            PermissionSyncAction::RestartListener
        );
        assert_eq!(
            permission_sync_action(false, true, false, true),
            PermissionSyncAction::None
        );
        assert_eq!(
            permission_sync_action(true, false, false, true),
            PermissionSyncAction::None
        );
        assert_eq!(
            permission_sync_action(true, true, true, true),
            PermissionSyncAction::None
        );
    }

    #[test]
    fn permission_revoke_marks_distrusted_without_restart() {
        assert_eq!(
            permission_sync_action(true, true, true, false),
            PermissionSyncAction::MarkDistrusted
        );
        assert_eq!(
            permission_sync_action(true, true, false, false),
            PermissionSyncAction::None
        );
    }
}
