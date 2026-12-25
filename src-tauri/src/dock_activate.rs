//! macOS Dock 图标点击展开启动台。
//!
//! 点击隐藏后的 Dock 图标时，AppKit 先激活应用（NSApplicationDidBecomeActiveNotification），
//! 但 Tauri 的 Reopen 事件在部分系统版本下不会自动把隐藏窗口带回来。这里补一个主队列通知监听：
//! 应用被激活时若窗口隐藏就显示并聚焦；`--autostart` 登录后台启动的最初 2 秒忽略，
//! 避免开机自启动把全屏启动台弹出来。

use block2::RcBlock;
use objc2::msg_send;
use objc2::runtime::AnyObject;
use std::time::{Duration, Instant};
use tauri::AppHandle;

const DID_BECOME_ACTIVE: &[u8] = b"NSApplicationDidBecomeActiveNotification\0";
const AUTOSTART_GRACE: Duration = Duration::from_secs(2);

pub fn install(app: AppHandle) {
    let autostart = std::env::args().any(|arg| arg == "--autostart");
    let installed_at = Instant::now();
    let block = RcBlock::new(move |_notification: *mut AnyObject| {
        if autostart && installed_at.elapsed() < AUTOSTART_GRACE {
            return;
        }
        crate::show_main_window(&app);
    });
    // 通知中心持有 block 直到移除；随应用生命周期常驻，不主动移除。
    let block = Box::leak(Box::new(block));
    let handler_ptr = RcBlock::as_ptr(block) as *mut AnyObject;
    unsafe {
        let center: *mut AnyObject = msg_send![objc2::class!(NSNotificationCenter), defaultCenter];
        let name: *mut AnyObject =
            msg_send![objc2::class!(NSString), stringWithUTF8String: DID_BECOME_ACTIVE.as_ptr()];
        let queue: *mut AnyObject = msg_send![objc2::class!(NSOperationQueue), mainQueue];
        if center.is_null() || name.is_null() || queue.is_null() {
            return;
        }
        let token: *mut AnyObject = msg_send![
            center,
            addObserverForName: name,
            object: std::ptr::null_mut::<AnyObject>(),
            queue: queue,
            usingBlock: handler_ptr
        ];
        if !token.is_null() {
            let _: *mut AnyObject = msg_send![token, retain];
        }
    }
}
