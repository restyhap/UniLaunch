//! 处理系统默认四指手势与 UniLaunch 的冲突。
//!
//! macOS 默认会把手势绑定到系统动作：四指捏拢打开「App」，四指张开「显示桌面」。
//! `MultitouchSupport` 是只读监听，无法消费系统手势，因此如果不关闭系统默认设置，
//! 两边会同时触发，系统界面会抢占 UniLaunch。
//!
//! 这里提供「用户点击后」的接管与恢复：
//! - 接管前把涉及的 defaults 键值快照到 `<app_config_dir>/gesture_system_backup.json`；
//! - 把系统默认的 App / 显示桌面四指手势设为关闭，并调用私有内核事件状态接口即时生效；
//! - 恢复时严格写回快照（原本不存在的键则删除），避免把用户设置重置成默认值。

use serde::{Deserialize, Serialize};
use std::ffi::CString;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

pub const DEFAULT_ON_VALUE: i64 = 2;
const TRACKPAD_DOMAINS: [&str; 2] = [
    "com.apple.AppleMultitouchTrackpad",
    "com.apple.driver.AppleBluetoothMultitouch.trackpad",
];
const DOCK_DOMAIN: &str = "com.apple.dock";
const BACKUP_FILE_NAME: &str = "gesture_system_backup.json";

pub struct ManagedGesture {
    /// `com.apple.AppleMultitouchTrackpad` 等偏好域里的键名。
    pub key: &'static str,
    /// 内核事件状态驱动（NXOpenEventStatus）接受的手势属性名；与 defaults 键名不同。
    pub kernel_key: &'static str,
    pub dock_keys: &'static [&'static str],
    pub label: &'static str,
}

/// 与 UniLaunch 四指捏合冲突的系统默认手势（macOS 27 中文名称）。
pub const MANAGED_GESTURES: [ManagedGesture; 2] = [
    ManagedGesture {
        key: "TrackpadFourFingerPinchGesture",
        kernel_key: "com.apple.trackpad.fourFingerPinchSwipeGesture",
        dock_keys: &["showLaunchpadGestureEnabled"],
        label: "系统「App」手势（四指捏拢）",
    },
    ManagedGesture {
        key: "TrackpadFiveFingerPinchGesture",
        kernel_key: "com.apple.trackpad.fiveFingerPinchSwipeGesture",
        dock_keys: &["showDesktopGestureEnabled"],
        label: "系统「显示桌面」手势（四指张开）",
    },
];

extern "C" {
    fn ul_gesture_set_system_property(key: *const std::ffi::c_char, value: i32) -> i32;
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct BackupEntry {
    domain: String,
    key: String,
    kind: String,
    value: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct BackupFile {
    version: u32,
    entries: Vec<BackupEntry>,
}

pub fn backup_path(config_dir: &Path) -> PathBuf {
    config_dir.join(BACKUP_FILE_NAME)
}

pub fn takeover_active(config_dir: &Path) -> bool {
    backup_path(config_dir).exists()
}

/// 解析 `defaults read <domain> <key>` 的输出（整数或 true/false）。
fn parse_default_value(text: &str) -> Option<i64> {
    let trimmed = text.trim().trim_matches('"');
    match trimmed {
        "true" | "YES" | "1" => Some(1),
        "false" | "NO" | "0" => Some(0),
        other => other.parse::<i64>().ok(),
    }
}

fn read_default(domain: &str, key: &str) -> Option<i64> {
    let output = Command::new("/usr/bin/defaults")
        .args(["read", domain, key])
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    parse_default_value(&String::from_utf8_lossy(&output.stdout))
}

fn run_defaults(args: &[&str]) -> Result<(), String> {
    let output = Command::new("/usr/bin/defaults")
        .args(args)
        .output()
        .map_err(|err| format!("无法执行 defaults {}：{err}", args.join(" ")))?;
    if output.status.success() {
        Ok(())
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        Err(format!(
            "defaults {} 失败{}",
            args.join(" "),
            if stderr.is_empty() {
                String::new()
            } else {
                format!("：{stderr}")
            }
        ))
    }
}

fn write_int(domain: &str, key: &str, value: i64) -> Result<(), String> {
    run_defaults(&["write", domain, key, "-int", &value.to_string()])
}

fn write_bool(domain: &str, key: &str, value: bool) -> Result<(), String> {
    run_defaults(&[
        "write",
        domain,
        key,
        "-bool",
        if value { "true" } else { "false" },
    ])
}

fn delete_default(domain: &str, key: &str) {
    // 原本不存在的键在恢复时删除；键不存在时 defaults 返回非零，忽略即可。
    let _ = Command::new("/usr/bin/defaults")
        .args(["delete", domain, key])
        .output();
}

fn set_kernel_property(key: &str, value: i64) -> bool {
    let Ok(c_key) = CString::new(key) else {
        return false;
    };
    let clamped = value.clamp(i32::MIN as i64, i32::MAX as i64) as i32;
    // SAFETY: c_key 是合法的 NUL 结尾 C 字符串；桥接函数只读该指针。
    unsafe { ul_gesture_set_system_property(c_key.as_ptr(), clamped) == 1 }
}

fn restart_dock() {
    // Dock 只在启动时读取部分 dock 偏好；重启一次让接管/恢复立即生效（Dock 会自动重新拉起）。
    let _ = Command::new("/usr/bin/killall").arg("Dock").status();
}

fn post_change_notifications() {
    // 与系统设置修改手势后相同的域变更通知，促使相关进程重新读取触控板偏好。
    for name in [
        "com.apple.AppleMultitouchTrackpadDomainDidChangeNotification",
        "com.apple.AppleMenuGesturesDidChangeNotification",
    ] {
        let _ = Command::new("/usr/bin/notifyutil")
            .args(["-p", name])
            .output();
    }
}

/// 仅依据读取到的开关状态生成冲突列表（纯函数，便于单测）。
fn build_conflicts(apps_enabled: bool, show_desktop_enabled: bool) -> Vec<String> {
    let mut conflicts = Vec::new();
    if apps_enabled {
        conflicts.push(MANAGED_GESTURES[0].label.to_string());
    }
    if show_desktop_enabled {
        conflicts.push(MANAGED_GESTURES[1].label.to_string());
    }
    conflicts
}

fn gesture_enabled(gesture: &ManagedGesture) -> bool {
    let mut saw_value = false;
    for domain in TRACKPAD_DOMAINS {
        if let Some(value) = read_default(domain, gesture.key) {
            saw_value = true;
            if value != 0 {
                return true;
            }
        }
    }
    // 两个域都没有该键时按 macOS 默认（开启）处理。
    !saw_value
}

/// 当前仍会抢占四指捏合的系统默认手势。
pub fn active_conflicts() -> Vec<String> {
    build_conflicts(
        gesture_enabled(&MANAGED_GESTURES[0]),
        gesture_enabled(&MANAGED_GESTURES[1]),
    )
}

fn snapshot_entries() -> Vec<BackupEntry> {
    let mut entries = Vec::new();
    for gesture in &MANAGED_GESTURES {
        for domain in TRACKPAD_DOMAINS {
            entries.push(BackupEntry {
                domain: domain.to_string(),
                key: gesture.key.to_string(),
                kind: "int".to_string(),
                value: read_default(domain, gesture.key),
            });
        }
        for dock_key in gesture.dock_keys {
            entries.push(BackupEntry {
                domain: DOCK_DOMAIN.to_string(),
                key: (*dock_key).to_string(),
                kind: "bool".to_string(),
                value: read_default(DOCK_DOMAIN, dock_key),
            });
        }
    }
    entries
}

fn write_backup(path: &Path, backup: &BackupFile) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|err| format!("无法创建配置目录：{err}"))?;
    }
    let json =
        serde_json::to_vec_pretty(backup).map_err(|err| format!("无法序列化手势备份：{err}"))?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, json).map_err(|err| format!("无法写入手势备份：{err}"))?;
    fs::rename(&tmp, path).map_err(|err| format!("无法保存手势备份：{err}"))?;
    Ok(())
}

fn read_backup(path: &Path) -> Result<Option<BackupFile>, String> {
    let bytes = match fs::read(path) {
        Ok(bytes) => bytes,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(err) => return Err(format!("无法读取系统手势备份：{err}")),
    };
    let backup: BackupFile = serde_json::from_slice(&bytes)
        .map_err(|err| format!("系统手势备份不是合法 JSON：{err}"))?;
    if backup.version != 1 {
        return Err(format!("不支持的系统手势备份版本：{}", backup.version));
    }
    Ok(Some(backup))
}

/// 接管：记录快照并关闭系统默认的 App / 显示桌面四指手势。幂等，可重复调用。
pub fn takeover(config_dir: &Path) -> Result<(), String> {
    let path = backup_path(config_dir);
    if !path.exists() {
        let backup = BackupFile {
            version: 1,
            entries: snapshot_entries(),
        };
        write_backup(&path, &backup)?;
    }

    let mut first_error: Option<String> = None;
    for gesture in &MANAGED_GESTURES {
        for domain in TRACKPAD_DOMAINS {
            if let Err(err) = write_int(domain, gesture.key, 0) {
                if first_error.is_none() {
                    first_error = Some(err);
                }
            }
        }
        for dock_key in gesture.dock_keys {
            if let Err(err) = write_bool(DOCK_DOMAIN, dock_key, false) {
                if first_error.is_none() {
                    first_error = Some(err);
                }
            }
        }
        // 立即在事件状态驱动里生效；注意 NX 事件状态接受的是
        // com.apple.trackpad.fourFingerPinchSwipeGesture 这样的内核属性名（不是 defaults 键名）。
        let _ = set_kernel_property(gesture.kernel_key, 0);
    }

    if let Some(error) = first_error {
        // 避免只关闭了一半：尽力回滚到快照。
        let _ = restore(config_dir);
        return Err(error);
    }
    post_change_notifications();
    restart_dock();
    Ok(())
}

/// 恢复接管前的系统手势设置；没有备份时是 no-op。
pub fn restore(config_dir: &Path) -> Result<(), String> {
    let path = backup_path(config_dir);
    let Some(backup) = read_backup(&path)? else {
        return Ok(());
    };

    let mut first_error: Option<String> = None;
    for entry in &backup.entries {
        let result = match entry.value {
            Some(value) if entry.kind == "bool" => {
                write_bool(&entry.domain, &entry.key, value != 0)
            }
            Some(value) => write_int(&entry.domain, &entry.key, value),
            None => {
                delete_default(&entry.domain, &entry.key);
                Ok(())
            }
        };
        if let Err(err) = result {
            if first_error.is_none() {
                first_error = Some(err);
            }
        }
    }

    for gesture in &MANAGED_GESTURES {
        let original = backup
            .entries
            .iter()
            .find(|entry| entry.domain == TRACKPAD_DOMAINS[0] && entry.key == gesture.key)
            .and_then(|entry| entry.value)
            .unwrap_or(DEFAULT_ON_VALUE);
        let _ = set_kernel_property(gesture.kernel_key, original);
    }

    post_change_notifications();
    restart_dock();

    if let Some(error) = first_error {
        // 保留备份，允许用户重试恢复。
        return Err(error);
    }
    match fs::remove_file(&path) {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(format!("无法删除系统手势备份：{err}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_defaults_output() {
        assert_eq!(parse_default_value("2\n"), Some(2));
        assert_eq!(parse_default_value(" 0 "), Some(0));
        assert_eq!(parse_default_value("true"), Some(1));
        assert_eq!(parse_default_value("false"), Some(0));
        assert_eq!(parse_default_value("1"), Some(1));
        assert_eq!(parse_default_value("\"hello\""), None);
        assert_eq!(parse_default_value(""), None);
    }

    #[test]
    fn builds_conflict_labels_from_flags() {
        assert_eq!(build_conflicts(false, false), Vec::<String>::new());
        assert_eq!(build_conflicts(true, false).len(), 1);
        assert!(build_conflicts(true, false)[0].contains("App"));
        assert_eq!(build_conflicts(false, true).len(), 1);
        assert!(build_conflicts(false, true)[0].contains("显示桌面"));
        assert_eq!(build_conflicts(true, true).len(), 2);
    }

    #[test]
    fn backup_file_roundtrip_and_version_check() {
        let dir = std::env::temp_dir().join(format!(
            "unilaunch-gesture-backup-test-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        let path = backup_path(&dir);
        assert!(read_backup(&path).expect("read missing").is_none());

        let backup = BackupFile {
            version: 1,
            entries: vec![BackupEntry {
                domain: TRACKPAD_DOMAINS[0].to_string(),
                key: MANAGED_GESTURES[0].key.to_string(),
                kind: "int".to_string(),
                value: Some(2),
            }],
        };
        write_backup(&path, &backup).expect("write backup");
        assert!(takeover_active(&dir));
        let loaded = read_backup(&path).expect("read").expect("present");
        assert_eq!(loaded.version, 1);
        assert_eq!(loaded.entries.len(), 1);
        assert_eq!(loaded.entries[0].value, Some(2));

        fs::write(&path, br#"{"version":2,"entries":[]}"#).expect("write bad version");
        assert!(read_backup(&path).is_err());
        let _ = fs::remove_dir_all(&dir);
    }
}
