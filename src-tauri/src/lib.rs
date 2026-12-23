mod apps;
mod gesture;
mod state;

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use tauri::menu::{MenuBuilder, MenuItemBuilder, SubmenuBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

/// 默认唤醒热键：macOS 上 Spotlight 占用 Cmd+Space，这里使用 Option+Space。
const DEFAULT_HOTKEY: &str = "Alt+Space";

#[derive(Clone)]
pub struct AppState {
    catalog: Arc<Mutex<Option<apps::Catalog>>>,
    config_dir: PathBuf,
    cache_dir: PathBuf,
    hotkey: Arc<Mutex<Option<String>>>,
}

impl AppState {
    fn scan_result(&self, force: bool) -> Result<apps::ScanResult, String> {
        let mut guard = self
            .catalog
            .lock()
            .map_err(|_| "应用目录状态锁已损坏".to_string())?;
        if force || guard.is_none() {
            *guard = Some(apps::scan(&self.cache_dir)?);
        }
        guard
            .as_ref()
            .map(|catalog| catalog.scan_result())
            .ok_or_else(|| "应用目录尚未就绪".to_string())
    }

    fn launch(&self, id: &str) -> Result<(), String> {
        let guard = self
            .catalog
            .lock()
            .map_err(|_| "应用目录状态锁已损坏".to_string())?;
        let catalog = guard
            .as_ref()
            .ok_or_else(|| "应用目录尚未就绪，请稍后再试".to_string())?;
        catalog.launch(id)
    }

    fn reveal(&self, id: &str) -> Result<(), String> {
        let guard = self
            .catalog
            .lock()
            .map_err(|_| "应用目录状态锁已损坏".to_string())?;
        let catalog = guard
            .as_ref()
            .ok_or_else(|| "应用目录尚未就绪，请稍后再试".to_string())?;
        catalog.reveal(id)
    }

    fn trash(&self, id: &str) -> Result<(), String> {
        let mut guard = self
            .catalog
            .lock()
            .map_err(|_| "应用目录状态锁已损坏".to_string())?;
        let catalog = guard
            .as_mut()
            .ok_or_else(|| "应用目录尚未就绪，请稍后再试".to_string())?;
        catalog.trash(id)
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RuntimeInfo {
    version: &'static str,
    platform: &'static str,
    arch: &'static str,
    config_dir: String,
    cache_dir: String,
    hotkey: Option<String>,
    default_hotkey: &'static str,
    /// macOS 正在运行 Sidebar（Dock/底栏替代工具）时为 true，前端据此给底栏预留安全区。
    sidebar_active: bool,
}

fn sidebar_active() -> bool {
    #[cfg(target_os = "macos")]
    {
        // Sidebar 的底部栏是独立进程的窗口；检测它是否存在即可避免分页点被其遮挡。
        Command::new("/usr/bin/pgrep")
            .args(["-x", "Sidebar"])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map(|status| status.success())
            .unwrap_or(false)
    }
    #[cfg(not(target_os = "macos"))]
    {
        false
    }
}

#[tauri::command]
async fn list_apps(state: State<'_, AppState>, force: bool) -> Result<apps::ScanResult, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || state.scan_result(force))
        .await
        .map_err(|err| format!("扫描任务异常终止：{err}"))?
}

#[tauri::command]
fn launch_app(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.launch(&id)
}

#[tauri::command]
fn reveal_app(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.reveal(&id)
}

#[tauri::command]
fn trash_app(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.trash(&id)
}

#[tauri::command]
fn load_state(state: State<'_, AppState>) -> Result<Option<serde_json::Value>, String> {
    state::load(&state.config_dir)
}

#[tauri::command]
fn save_state(state: State<'_, AppState>, value: serde_json::Value) -> Result<(), String> {
    state::save(&state.config_dir, &value)
}

#[tauri::command]
fn runtime_info(state: State<'_, AppState>) -> RuntimeInfo {
    let hotkey = state.hotkey.lock().ok().and_then(|current| current.clone());
    RuntimeInfo {
        version: env!("CARGO_PKG_VERSION"),
        platform: std::env::consts::OS,
        arch: std::env::consts::ARCH,
        config_dir: state.config_dir.to_string_lossy().to_string(),
        cache_dir: state.cache_dir.to_string_lossy().to_string(),
        hotkey,
        default_hotkey: DEFAULT_HOTKEY,
        sidebar_active: sidebar_active(),
    }
}

#[tauri::command]
fn set_global_hotkey(
    app: AppHandle,
    state: State<'_, AppState>,
    accelerator: String,
) -> Result<String, String> {
    let cleaned = accelerator.trim().to_string();
    if cleaned.is_empty() {
        return Err("快捷键不能为空".to_string());
    }
    let shortcut: Shortcut = cleaned
        .parse()
        .map_err(|err| format!("无法识别快捷键“{cleaned}”：{err}"))?;

    let mut current = state
        .hotkey
        .lock()
        .map_err(|_| "快捷键状态锁已损坏".to_string())?;
    if current.as_deref() == Some(cleaned.as_str()) {
        return Ok(cleaned);
    }

    let manager = app.global_shortcut();
    // 先注册新的，成功后再注销旧的，避免失败时把用户唯一的热键弄丢。
    if manager.register(shortcut).is_err() {
        return Err(format!("快捷键“{cleaned}”注册失败，可能已被其他应用占用"));
    }
    if let Some(previous) = current.take() {
        if let Ok(old_shortcut) = previous.parse::<Shortcut>() {
            let _ = manager.unregister(old_shortcut);
        }
    }
    *current = Some(cleaned.clone());
    Ok(cleaned)
}

#[tauri::command]
fn hide_window(app: AppHandle) {
    hide_main_window(&app);
}

#[tauri::command]
fn show_window(app: AppHandle) {
    show_main_window(&app);
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

#[tauri::command]
fn open_config_dir(state: State<'_, AppState>) -> Result<(), String> {
    open_in_file_manager(&state.config_dir)
}

#[tauri::command]
fn gesture_status() -> gesture::GestureStatus {
    gesture::status()
}

#[tauri::command]
fn set_gesture_enabled(app: AppHandle, enabled: bool) -> Result<gesture::GestureStatus, String> {
    gesture::set_enabled(&app, enabled)
}

#[tauri::command]
fn request_gesture_permission() -> Result<gesture::GestureStatus, String> {
    gesture::request_permission()
}

#[tauri::command]
fn open_gesture_settings() -> Result<(), String> {
    gesture::open_privacy_settings()
}

#[tauri::command]
fn takeover_system_gestures() -> Result<gesture::GestureStatus, String> {
    gesture::takeover_system_gestures()
}

#[tauri::command]
fn restore_system_gestures() -> Result<gesture::GestureStatus, String> {
    gesture::restore_system_gestures()
}

#[tauri::command]
fn open_trackpad_settings() -> Result<(), String> {
    gesture::open_trackpad_settings()
}

fn open_in_file_manager(path: &Path) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    let mut command = {
        let mut cmd = Command::new("open");
        cmd.arg(path);
        cmd
    };
    #[cfg(target_os = "windows")]
    let mut command = {
        let mut cmd = Command::new("explorer");
        cmd.arg(path);
        cmd
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut command = {
        let mut cmd = Command::new("xdg-open");
        cmd.arg(path);
        cmd
    };
    #[cfg(not(any(target_os = "macos", target_os = "windows", unix)))]
    {
        let _ = path;
        return Err("当前平台不支持打开目录".to_string());
    }
    command
        .spawn()
        .map(|_| ())
        .map_err(|err| format!("无法打开目录：{err}"))
}

/// 把窗口铺成整屏启动台（不新建 Space、不改系统就绪的菜单栏/Dock 偏好）：
/// - 窗口层级设为 25，高于菜单栏(24)与 Dock(20)，因此顶部菜单栏被完全覆盖；
/// - Sidebar 运行时其底栏位于屏幕底部约 90pt，窗口底边停在底栏上方，保证底栏图标仍可见可点，
///   也不会出现窗口被系统约束在菜单栏下方的问题；
/// - Sidebar 未运行时窗口覆盖整块屏幕。
#[cfg(target_os = "macos")]
fn apply_launcher_window(window: &tauri::WebviewWindow) {
    use objc2::msg_send;
    use objc2::runtime::AnyObject;
    use objc2_foundation::{NSPoint, NSRect, NSSize};

    let Ok(ptr) = window.ns_window() else {
        return;
    };
    let ns_window = ptr.cast::<AnyObject>();
    let sidebar = sidebar_active();
    let bottom_reserve: f64 = if sidebar { 90.0 } else { 0.0 };
    unsafe {
        let screen: *mut AnyObject = msg_send![ns_window, screen];
        let screen = if screen.is_null() {
            let cls = objc2::class!(NSScreen);
            msg_send![cls, mainScreen]
        } else {
            screen
        };
        if screen.is_null() {
            return;
        }
        let frame: NSRect = msg_send![screen, frame];
        // Cocoa 原点在左下角：底部留给 Sidebar，高度向上延伸到屏幕顶端（覆盖菜单栏区域）。
        let target = NSRect::new(
            NSPoint::new(frame.origin.x, frame.origin.y + bottom_reserve),
            NSSize::new(frame.size.width, frame.size.height - bottom_reserve),
        );
        let _: () = msg_send![ns_window, setLevel: 25_i64];
        let _: () = msg_send![ns_window, setCollectionBehavior: 1_usize];
        let _: () = msg_send![ns_window, setFrame: target, display: true];
    }
}

/// 显示启动台：铺满屏幕（Sidebar 底栏上方）并聚焦。
pub(crate) fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        #[cfg(target_os = "macos")]
        apply_launcher_window(&window);
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// 隐藏启动台：窗口隐藏后 Dock/Sidebar 图标保持常驻，可再次点击唤回。
pub(crate) fn hide_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }
}

fn toggle_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let visible = window.is_visible().unwrap_or(false);
        let focused = window.is_focused().unwrap_or(false);
        if visible && focused {
            hide_main_window(app);
        } else {
            show_main_window(app);
        }
    }
}

fn register_startup_hotkey(app: &AppHandle) {
    let state = app.state::<AppState>();
    let preferred = state::saved_hotkey(&state.config_dir)
        .filter(|candidate| candidate.parse::<Shortcut>().is_ok())
        .unwrap_or_else(|| DEFAULT_HOTKEY.to_string());
    let mut candidates = vec![preferred.clone()];
    if preferred != DEFAULT_HOTKEY {
        candidates.push(DEFAULT_HOTKEY.to_string());
    }
    let manager = app.global_shortcut();
    for candidate in candidates {
        let Ok(shortcut) = candidate.parse::<Shortcut>() else {
            continue;
        };
        if manager.register(shortcut).is_ok() {
            if let Ok(mut current) = state.hotkey.lock() {
                *current = Some(candidate);
            }
            return;
        }
    }
    eprintln!("[unilaunch] 全局快捷键注册失败，可在设置中更换其他组合");
}

fn setup_tray(app: &tauri::App) -> tauri::Result<()> {
    let show_item = MenuItemBuilder::with_id("tray:show", "打开 UniLaunch")
        .accelerator("CmdOrCtrl+Shift+Space")
        .build(app)?;
    let rescan_item = MenuItemBuilder::with_id("tray:rescan", "重新扫描应用").build(app)?;
    let quit_item = MenuItemBuilder::with_id("tray:quit", "退出 UniLaunch")
        .accelerator("CmdOrCtrl+Q")
        .build(app)?;
    let menu = MenuBuilder::new(app)
        .item(&show_item)
        .item(&rescan_item)
        .separator()
        .item(&quit_item)
        .build()?;

    let mut builder = TrayIconBuilder::with_id("unilaunch-tray")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .tooltip("UniLaunch — 跨平台启动台")
        .on_menu_event(|app, event| match event.id().as_ref() {
            "tray:show" => show_main_window(app),
            "tray:rescan" => {
                show_main_window(app);
                let _ = app.emit("unilaunch://rescan", ());
            }
            "tray:quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_main_window(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }
    builder.build(app)?;
    Ok(())
}

#[cfg(target_os = "macos")]
fn install_app_menu(app: &AppHandle) -> tauri::Result<()> {
    let app_menu = SubmenuBuilder::new(app, "UniLaunch")
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .quit()
        .build()?;
    let menu = MenuBuilder::new(app).item(&app_menu).build()?;
    app.set_menu(menu)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            // 再次启动可执行文件时，把已有实例唤到前台，而不是开第二个托盘图标。
            show_main_window(app);
        }))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        toggle_main_window(app);
                    }
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            list_apps,
            launch_app,
            reveal_app,
            trash_app,
            load_state,
            save_state,
            runtime_info,
            set_global_hotkey,
            hide_window,
            show_window,
            quit_app,
            open_config_dir,
            gesture_status,
            set_gesture_enabled,
            request_gesture_permission,
            open_gesture_settings,
            takeover_system_gestures,
            restore_system_gestures,
            open_trackpad_settings
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            let config_dir = app
                .path()
                .app_config_dir()
                .unwrap_or_else(|_| PathBuf::from("."));
            let cache_dir = app
                .path()
                .app_cache_dir()
                .unwrap_or_else(|_| config_dir.join("cache"));
            let _ = std::fs::create_dir_all(&config_dir);
            let _ = std::fs::create_dir_all(&cache_dir);
            let gesture_enabled = state::saved_gesture_enabled(&config_dir);
            let gesture_config_dir = config_dir.clone();

            app.manage(AppState {
                catalog: Arc::new(Mutex::new(None)),
                config_dir,
                cache_dir,
                hotkey: Arc::new(Mutex::new(None)),
            });

            register_startup_hotkey(&handle);
            gesture::initialize(handle.clone(), gesture_enabled, gesture_config_dir);
            setup_tray(app)?;
            #[cfg(target_os = "macos")]
            {
                // 显式保持 Regular：应用隐藏窗口后仍常驻 Dock / Sidebar 底栏，可再次点击图标切换。
                let _ = handle.set_activation_policy(tauri::ActivationPolicy::Regular);
                install_app_menu(&handle)?;
                if let Some(window) = app.get_webview_window("main") {
                    apply_launcher_window(&window);
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building UniLaunch");

    // 正常退出（⌘Q、托盘退出、quit_app 命令）时恢复接管前的系统默认四指手势；
    // macOS 点击 Dock / Sidebar 底栏图标会触发 Reopen：窗口隐藏时显示，可见且聚焦时隐藏。
    app.run(|app_handle, event| match event {
        tauri::RunEvent::Exit => {
            gesture::on_app_exit();
        }
        #[cfg(target_os = "macos")]
        tauri::RunEvent::Reopen { .. } => {
            toggle_main_window(app_handle);
        }
        _ => {}
    });
}
