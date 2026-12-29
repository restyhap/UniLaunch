mod apps;
mod gesture;
#[cfg(target_os = "macos")]
mod dock_activate;
#[cfg(target_os = "macos")]
mod installer_watch;
#[cfg(target_os = "macos")]
mod wheel_phase;
mod state;

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use tauri::menu::{MenuBuilder, MenuItemBuilder, SubmenuBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};
use tauri_plugin_autostart::ManagerExt;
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
    /// 屏幕顶部安全区高度（pts）：刘海屏/菜单栏区域为 38 等，前端据此下移顶栏搜索框。
    safe_top: f64,
}

#[cfg(target_os = "macos")]
fn screen_safe_top(app: &AppHandle) -> f64 {
    use objc2::msg_send;
    use objc2::runtime::AnyObject;
    use objc2_foundation::NSEdgeInsets;

    unsafe {
        let mut screen: *mut AnyObject = std::ptr::null_mut();
        if let Some(window) = app.get_webview_window("main") {
            if let Ok(ptr) = window.ns_window() {
                let ns_window = ptr.cast::<AnyObject>();
                let current: *mut AnyObject = msg_send![ns_window, screen];
                if !current.is_null() {
                    screen = current;
                }
            }
        }
        if screen.is_null() {
            screen = msg_send![objc2::class!(NSScreen), mainScreen];
        }
        if screen.is_null() {
            return 0.0;
        }
        let responds: bool = msg_send![screen, respondsToSelector: objc2::sel!(safeAreaInsets)];
        if !responds {
            return 0.0;
        }
        let insets: NSEdgeInsets = msg_send![screen, safeAreaInsets];
        if insets.top.is_finite() {
            insets.top.clamp(0.0, 120.0)
        } else {
            0.0
        }
    }
}

#[cfg(not(target_os = "macos"))]
fn screen_safe_top(_app: &AppHandle) -> f64 {
    0.0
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
async fn launch_app(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || state.launch(&id))
        .await
        .map_err(|err| format!("启动任务异常终止：{err}"))?
}

#[tauri::command]
async fn reveal_app(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || state.reveal(&id))
        .await
        .map_err(|err| format!("定位任务异常终止：{err}"))?
}

#[tauri::command]
async fn trash_app(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || state.trash(&id))
        .await
        .map_err(|err| format!("移入废纸篓任务异常终止：{err}"))?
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
fn runtime_info(app: AppHandle, state: State<'_, AppState>) -> RuntimeInfo {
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
        safe_top: screen_safe_top(&app),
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
fn autostart_enabled(app: AppHandle) -> Result<bool, String> {
    app.autolaunch()
        .is_enabled()
        .map_err(|err| err.to_string())
}

#[tauri::command]
fn set_autostart_enabled(app: AppHandle, enabled: bool) -> Result<bool, String> {
    let manager = app.autolaunch();
    if enabled {
        manager.enable().map_err(|err| err.to_string())?;
    } else {
        manager.disable().map_err(|err| err.to_string())?;
    }
    manager.is_enabled().map_err(|err| err.to_string())
}

#[tauri::command]
fn request_gesture_permission(_app: AppHandle) -> Result<gesture::GestureStatus, String> {
    // 只检查/重挂监听，不在这里降层窗口；真正打开系统设置时由 open_gesture_settings 隐藏界面。
    gesture::request_permission()
}

#[tauri::command]
fn open_gesture_settings(app: AppHandle) -> Result<(), String> {
    // 「去设置」：先隐藏启动台（保留正常隐藏动画与托盘/手势常驻），再打开辅助功能设置页。
    hide_main_window(&app);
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
fn open_trackpad_settings(app: AppHandle) -> Result<(), String> {
    yield_launcher_for_system_ui(&app);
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

#[cfg(target_os = "macos")]
static WINDOW_ANIMATION_GENERATION: std::sync::atomic::AtomicU64 =
    std::sync::atomic::AtomicU64::new(0);

#[cfg(target_os = "macos")]
fn set_window_alpha(window: &tauri::WebviewWindow, alpha: f64) {
    use objc2::msg_send;
    use objc2::runtime::AnyObject;
    let Ok(ptr) = window.ns_window() else {
        return;
    };
    let ns_window = ptr.cast::<AnyObject>();
    unsafe {
        let _: () = msg_send![ns_window, setAlphaValue: alpha];
    }
}

/// 用 NSAnimationContext + NSWindow.animator 做整窗 alpha 淡入/淡出；
/// 整个窗口（含壁纸与应用网格）由 WindowServer 合成，比只淡出网页内容更顺滑。
#[cfg(target_os = "macos")]
fn animate_window_alpha(window: &tauri::WebviewWindow, alpha: f64, duration: f64) {
    use objc2::msg_send;
    use objc2::runtime::AnyObject;
    let Ok(ptr) = window.ns_window() else {
        return;
    };
    let ns_window = ptr.cast::<AnyObject>();
    unsafe {
        let cls = objc2::class!(NSAnimationContext);
        let _: () = msg_send![cls, beginGrouping];
        let context: *mut AnyObject = msg_send![cls, currentContext];
        if !context.is_null() {
            let _: () = msg_send![context, setDuration: duration];
        }
        let animator: *mut AnyObject = msg_send![ns_window, animator];
        if !animator.is_null() {
            let _: () = msg_send![animator, setAlphaValue: alpha];
        }
        let _: () = msg_send![cls, endGrouping];
    }
}

/// 把窗口铺满整块屏幕（包括顶部菜单栏、系统 Dock 与 Sidebar 底栏所在区域）：
/// - 窗口层级 25，高于菜单栏(24)、Dock(20)、Sidebar(3)，因此不会被这些系统/浮层遮挡；
/// - 直接使用 NSScreen.frame（而非 visibleFrame）避免被系统压回菜单栏下方；
/// - 不新建 Space，隐藏时只隐藏窗口，其他应用界面恢复原样。
#[cfg(target_os = "macos")]
fn apply_launcher_window(window: &tauri::WebviewWindow) {
    use objc2::msg_send;
    use objc2::runtime::AnyObject;
    use objc2_foundation::NSRect;

    let Ok(ptr) = window.ns_window() else {
        return;
    };
    let ns_window = ptr.cast::<AnyObject>();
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
        let current: NSRect = msg_send![ns_window, frame];
        let same_frame = (current.origin.x - frame.origin.x).abs() < 0.5
            && (current.origin.y - frame.origin.y).abs() < 0.5
            && (current.size.width - frame.size.width).abs() < 0.5
            && (current.size.height - frame.size.height).abs() < 0.5;
        // 与 NSScreen.frame 完全重合：覆盖菜单栏与屏幕底部 Dock/底栏区域。
        // 已在目标屏幕时跳过 setFrame，避免每次唤出都触发 WebView 重排/重绘造成首帧卡顿。
        let _: () = msg_send![ns_window, setLevel: 25_i64];
        let _: () = msg_send![ns_window, setCollectionBehavior: 1_usize];
        if !same_frame {
            let _: () = msg_send![ns_window, setFrame: frame, display: true];
        }
        let _: () = msg_send![ns_window, setLevel: 25_i64];
    }
}

/// 打开系统权限提示/系统设置前，先让启动台降为普通层级并后置：
/// 这样「设备控制与数据访问 / 辅助功能」授权弹窗和 System Settings 才会显示在启动台之上。
#[cfg(target_os = "macos")]
fn yield_launcher_for_system_ui(app: &AppHandle) {
    use objc2::msg_send;
    use objc2::runtime::AnyObject;
    if let Some(window) = app.get_webview_window("main") {
        let _ = WINDOW_ANIMATION_GENERATION.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        if let Ok(ptr) = window.ns_window() {
            let ns_window = ptr.cast::<AnyObject>();
            unsafe {
                let _: () = msg_send![ns_window, setLevel: 0_i64];
                let _: () = msg_send![ns_window, orderBack: std::ptr::null_mut::<AnyObject>()];
            }
        }
    }
}

#[cfg(not(target_os = "macos"))]
fn yield_launcher_for_system_ui(_app: &AppHandle) {}

/// 用户从系统设置/授权提示返回 UniLaunch 时，恢复全屏层级、位置与焦点。
#[tauri::command]
fn restore_launcher_window(app: AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    #[cfg(target_os = "macos")]
    {
        // 只恢复全屏层级/位置与 alpha；不重复 show/set_focus，避免 focus 事件递归触发。
        apply_launcher_window(&window);
        if window.is_visible().unwrap_or(false) {
            set_window_alpha(&window, 1.0);
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = window;
}

/// 把当前 .app 重新注册到 LaunchServices；避免旧缓存/多次挂载残留导致
/// 「添加控制」选择器或图标缓存读取不到当前安装的 UniLaunch。
#[cfg(target_os = "macos")]
fn register_app_bundle() {
    let Some(app) = bundle_root_from_executable(std::env::current_exe().unwrap_or_default()) else {
        return;
    };
    let registrar = "/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister";
    if Path::new(registrar).exists() {
        let _ = Command::new(registrar)
            .arg("-f")
            .arg(&app)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn();
    }
}

#[cfg(target_os = "macos")]
fn bundle_root_from_executable(executable: PathBuf) -> Option<PathBuf> {
    // .../UniLaunch.app/Contents/MacOS/unilaunch -> .../UniLaunch.app
    let app = executable
        .parent()?
        .parent()?
        .parent()?;
    (app.extension().and_then(|ext| ext.to_str()) == Some("app")).then(|| app.to_path_buf())
}

/// 在透明窗口的 WebView 下方安装系统级毛玻璃视图：当壁纸设为“透明磨砂”时，
/// WebView 背景透明，桌面壁纸会先经过 NSVisualEffectView 实时模糊再透出。
/// 在透明窗口的 WebView 下方安装系统级毛玻璃视图（独立于 WebView 的容器），
/// 使“透明磨砂”壁纸可以单独调节原生模糊强度，而不影响前端内容透明度。
#[cfg(target_os = "macos")]
fn install_visual_effect(window: &tauri::WebviewWindow) {
    use objc2::msg_send;
    use objc2::runtime::AnyObject;
    use objc2_foundation::NSRect;

    let Ok(ptr) = window.ns_window() else {
        return;
    };
    let ns_window = ptr.cast::<AnyObject>();
    unsafe {
        let content: *mut AnyObject = msg_send![ns_window, contentView];
        if content.is_null() {
            return;
        }
        let bounds: NSRect = msg_send![content, bounds];

        let container_cls = objc2::class!(NSView);
        let container: *mut AnyObject = msg_send![container_cls, alloc];
        let container: *mut AnyObject = msg_send![container, init];
        if container.is_null() {
            return;
        }
        let _: () = msg_send![container, setFrame: bounds];
        let _: () = msg_send![container, setAutoresizingMask: 18_usize];

        let effect_cls = objc2::class!(NSVisualEffectView);
        let effect: *mut AnyObject = msg_send![effect_cls, alloc];
        let effect: *mut AnyObject = msg_send![effect, init];
        if effect.is_null() {
            return;
        }
        let _: () = msg_send![effect, setFrame: bounds];
        let _: () = msg_send![effect, setAutoresizingMask: 18_usize];
        // UnderWindowBackground：在窗口后方模糊桌面壁纸；BehindWindow 混合；Active 保持启用。
        let _: () = msg_send![effect, setMaterial: 21_i64];
        let _: () = msg_send![effect, setBlendingMode: 0_i64];
        let _: () = msg_send![effect, setState: 1_i64];

        let _: () = msg_send![content, setAutoresizingMask: 18_usize];
        let _: () = msg_send![content, removeFromSuperview];
        let _: () = msg_send![container, addSubview: effect];
        let _: () = msg_send![container, addSubview: content];
        let _: () = msg_send![ns_window, setContentView: container];
        let _: () = msg_send![ns_window, setOpaque: false];
        let clear: *mut AnyObject = msg_send![objc2::class!(NSColor), clearColor];
        let _: () = msg_send![ns_window, setBackgroundColor: clear];
    }
}

/// 递归查找 CABackdropLayer 的 gaussianBlur CAFilter 并设置真实高斯模糊半径。
#[cfg(target_os = "macos")]
unsafe fn apply_backdrop_blur(
    layer: *mut objc2::runtime::AnyObject,
    radius: f64,
    type_key: &objc2_foundation::NSString,
    radius_key: &objc2_foundation::NSString,
    target_type: &objc2_foundation::NSString,
) -> bool {
    use objc2::msg_send;
    use objc2::runtime::AnyObject;
    if layer.is_null() {
        return false;
    }
    let filters: *mut AnyObject = msg_send![layer, filters];
    if !filters.is_null() {
        let count: usize = msg_send![filters, count];
        for index in 0..count {
            let filter: *mut AnyObject = msg_send![filters, objectAtIndex: index];
            if filter.is_null() {
                continue;
            }
            let filter_type: *mut AnyObject = msg_send![filter, valueForKey: type_key];
            if !filter_type.is_null() {
                let matches: bool = msg_send![filter_type, isEqualToString: target_type];
                if matches {
                    let number: *mut AnyObject =
                        msg_send![objc2::class!(NSNumber), numberWithDouble: radius];
                    if !number.is_null() {
                        let _: () = msg_send![filter, setValue: number, forKey: radius_key];
                        return true;
                    }
                }
            }
        }
    }
    let sublayers: *mut AnyObject = msg_send![layer, sublayers];
    if !sublayers.is_null() {
        let count: usize = msg_send![sublayers, count];
        for index in 0..count {
            let sublayer: *mut AnyObject = msg_send![sublayers, objectAtIndex: index];
            if apply_backdrop_blur(sublayer, radius, type_key, radius_key, target_type) {
                return true;
            }
        }
    }
    false
}

/// 调整透明磨砂壁纸的真实背景模糊半径（px，0–60）。
/// 参考 LaunchOS 的“玻璃材质与背景模糊分离”思路：直接改 NSVisualEffectView
/// 内部 CABackdropLayer 的 gaussianBlur.inputRadius，而不是用透明度伪造模糊强弱。
#[tauri::command]
fn set_frosted_blur(app: AppHandle, blur: f64) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        use objc2::msg_send;
        use objc2::runtime::AnyObject;
        use objc2_foundation::NSString;
        let Some(window) = app.get_webview_window("main") else {
            return Ok(());
        };
        let Ok(ptr) = window.ns_window() else {
            return Ok(());
        };
        let radius = blur.clamp(0.0, 60.0).max(0.0001);
        unsafe {
            let ns_window = ptr.cast::<AnyObject>();
            let container: *mut AnyObject = msg_send![ns_window, contentView];
            if container.is_null() {
                return Ok(());
            }
            let subviews: *mut AnyObject = msg_send![container, subviews];
            if subviews.is_null() {
                return Ok(());
            }
            let effect: *mut AnyObject = msg_send![subviews, firstObject];
            if effect.is_null() {
                return Ok(());
            }
            let layer: *mut AnyObject = msg_send![effect, layer];
            if layer.is_null() {
                return Ok(());
            }
            let type_key = NSString::from_str("type");
            let radius_key = NSString::from_str("inputRadius");
            let target_type = NSString::from_str("gaussianBlur");
            let applied = apply_backdrop_blur(
                layer,
                radius,
                &type_key,
                &radius_key,
                &target_type,
            );
            if !applied {
                eprintln!("[frosted] 未找到原生毛玻璃 gaussianBlur 滤镜，保留默认模糊半径");
            }
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (app, blur);
    Ok(())
}

/// 将应用主题映射为原生外观名；system 返回 None 表示清除窗口强制外观、交还系统决定。
fn appearance_name_for_theme(theme: &str) -> Option<&'static str> {
    match theme {
        "dark" => Some("NSAppearanceNameDarkAqua"),
        "light" => Some("NSAppearanceNameAqua"),
        _ => None,
    }
}

/// 同步原生窗口/NSVisualEffectView 的外观：显式深浅色强制一致，system 清除强制跟随系统。
#[tauri::command]
fn set_window_appearance(app: AppHandle, theme: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        use objc2::msg_send;
        use objc2::runtime::AnyObject;
        use objc2_foundation::NSString;
        let Some(window) = app.get_webview_window("main") else {
            return Ok(());
        };
        let Ok(ptr) = window.ns_window() else {
            return Ok(());
        };
        unsafe {
            let ns_window = ptr.cast::<AnyObject>();
            match appearance_name_for_theme(&theme) {
                Some(name) => {
                    let appearance_name = NSString::from_str(name);
                    let appearance: *mut AnyObject = msg_send![
                        objc2::class!(NSAppearance),
                        appearanceNamed: &*appearance_name
                    ];
                    if !appearance.is_null() {
                        let _: () = msg_send![ns_window, setAppearance: appearance];
                    }
                }
                None => {
                    // nil = 移除显式外观覆盖，窗口与 WKWebView 恢复跟随系统深浅色。
                    let _: () =
                        msg_send![ns_window, setAppearance: std::ptr::null_mut::<AnyObject>()];
                }
            }
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (app, theme);
    Ok(())
}

#[cfg(test)]
mod window_appearance_tests {
    use super::appearance_name_for_theme;

    #[test]
    fn maps_explicit_themes_and_clears_override_for_system() {
        assert_eq!(appearance_name_for_theme("dark"), Some("NSAppearanceNameDarkAqua"));
        assert_eq!(appearance_name_for_theme("light"), Some("NSAppearanceNameAqua"));
        assert_eq!(appearance_name_for_theme("system"), None);
        assert_eq!(appearance_name_for_theme("unexpected"), None);
    }
}

/// 调整原生毛玻璃透出的清晰度（0–100）：数值越高，NSVisualEffectView 越透明，桌面/窗口轮廓越清晰。
#[tauri::command]
fn set_frosted_clarity(app: AppHandle, clarity: f64) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        use objc2::msg_send;
        use objc2::runtime::AnyObject;
        let Some(window) = app.get_webview_window("main") else {
            return Ok(());
        };
        let Ok(ptr) = window.ns_window() else {
            return Ok(());
        };
        let clarity = clarity.clamp(0.0, 100.0);
        let alpha = 1.0 - (clarity / 100.0) * 0.8;
        unsafe {
            let ns_window = ptr.cast::<AnyObject>();
            let container: *mut AnyObject = msg_send![ns_window, contentView];
            if !container.is_null() {
                // 容器子视图顺序为 [NSVisualEffectView, WebView]，firstObject 即原生毛玻璃层。
                let subviews: *mut AnyObject = msg_send![container, subviews];
                if !subviews.is_null() {
                    let effect: *mut AnyObject = msg_send![subviews, firstObject];
                    if !effect.is_null() {
                        let _: () = msg_send![effect, setAlphaValue: alpha];
                    }
                }
            }
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (app, clarity);
    Ok(())
}

/// 显示启动台：铺满屏幕并聚焦；隐藏→显示时做整窗淡入。
pub(crate) fn show_main_window(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let already_visible = window.is_visible().unwrap_or(false);
    #[cfg(target_os = "macos")]
    apply_launcher_window(&window);
    #[cfg(target_os = "macos")]
    {
        let _ = WINDOW_ANIMATION_GENERATION.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
    }
    if already_visible {
        #[cfg(target_os = "macos")]
        set_window_alpha(&window, 1.0);
        let _ = window.show();
        let _ = window.set_focus();
        return;
    }
    #[cfg(target_os = "macos")]
    set_window_alpha(&window, 0.0);
    let _ = window.show();
    let _ = window.set_focus();
    #[cfg(target_os = "macos")]
    animate_window_alpha(&window, 1.0, 0.18);
    let _ = app.emit("unilaunch://window-showing", ());
}

/// 隐藏启动台：先快速整窗淡出（启动台内容同步轻微缩小淡出），完成后再 orderOut；
/// 淡出期间如果被重新唤起，用 generation 取消旧的隐藏任务，避免把新窗口错误藏掉。
pub(crate) fn hide_main_window(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    if !window.is_visible().unwrap_or(false) {
        return;
    }
    #[cfg(target_os = "macos")]
    {
        let generation =
            WINDOW_ANIMATION_GENERATION.fetch_add(1, std::sync::atomic::Ordering::SeqCst) + 1;
        let _ = app.emit("unilaunch://window-hiding", ());
        animate_window_alpha(&window, 0.0, 0.10);
        let app_handle = app.clone();
        let window_handle = window.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(112));
            if WINDOW_ANIMATION_GENERATION.load(std::sync::atomic::Ordering::SeqCst) != generation {
                return;
            }
            let _ = app_handle.run_on_main_thread(move || {
                if WINDOW_ANIMATION_GENERATION.load(std::sync::atomic::Ordering::SeqCst) == generation {
                    let _ = window_handle.hide();
                    // 隐藏后恢复 alpha=1，下一次 show 会先设 0 再淡入，避免旧动画残留透明窗口。
                    set_window_alpha(&window_handle, 1.0);
                }
            });
        });
    }
    #[cfg(not(target_os = "macos"))]
    {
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
            tauri_plugin_autostart::Builder::new()
                .app_name("UniLaunch")
                .arg("--autostart")
                .build(),
        )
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
            autostart_enabled,
            set_autostart_enabled,
            request_gesture_permission,
            open_gesture_settings,
            takeover_system_gestures,
            restore_system_gestures,
            open_trackpad_settings,
            restore_launcher_window,
            set_window_appearance,
            set_frosted_clarity,
            set_frosted_blur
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
            wheel_phase::install(handle.clone());
            #[cfg(target_os = "macos")]
            {
                // 显式保持 Regular：应用隐藏窗口后仍常驻 Dock / Sidebar 底栏，可再次点击图标切换。
                let _ = handle.set_activation_policy(tauri::ActivationPolicy::Regular);
                install_app_menu(&handle)?;
                register_app_bundle();
                dock_activate::install(handle.clone());
                installer_watch::watch_for_installer_image(handle.clone());
                if let Some(window) = app.get_webview_window("main") {
                    apply_launcher_window(&window);
                    install_visual_effect(&window);
                }
            }
            // 登录时由 LaunchAgent 启动（--autostart）只在后台托盘/手势常驻，不主动弹出全屏启动台；
            // 之后点击 Dock 图标、托盘或按全局热键仍可展开界面。
            if std::env::args().any(|arg| arg == "--autostart") {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.hide();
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
    // macOS 点击 Dock / Sidebar 底栏图标会触发 Reopen：始终展开并聚焦启动台（不隐藏）。
    app.run(|app_handle, event| match event {
        tauri::RunEvent::Exit => {
            gesture::on_app_exit();
        }
        #[cfg(target_os = "macos")]
        tauri::RunEvent::Reopen { .. } => {
            show_main_window(app_handle);
        }
        _ => {}
    });
}
