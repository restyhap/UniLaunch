//! 设置持久化：`<app_config_dir>/state.json`。
//! 后端只做最小校验与原子写，设置结构由前端定义并保持向后兼容合并。

use serde_json::Value;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

/// 设置 JSON 最大 2 MiB，防止异常调用把用户配置写成垃圾文件。
const MAX_STATE_BYTES: usize = 2 * 1024 * 1024;

pub fn state_path(config_dir: &Path) -> PathBuf {
    config_dir.join("state.json")
}

pub fn load(config_dir: &Path) -> Result<Option<Value>, String> {
    let path = state_path(config_dir);
    if !path.exists() {
        return Ok(None);
    }
    let meta = fs::metadata(&path).map_err(|err| format!("无法读取配置文件：{err}"))?;
    if meta.len() > MAX_STATE_BYTES as u64 {
        return Err("配置文件超过 2 MiB，已拒绝加载".to_string());
    }
    let bytes = fs::read(&path).map_err(|err| format!("无法读取配置文件：{err}"))?;
    let value: Value =
        serde_json::from_slice(&bytes).map_err(|err| format!("配置文件不是合法 JSON：{err}"))?;
    if !value.is_object() {
        return Err("配置文件顶层必须是对象".to_string());
    }
    Ok(Some(value))
}

pub fn save(config_dir: &Path, value: &Value) -> Result<(), String> {
    if !value.is_object() {
        return Err("设置必须是 JSON 对象".to_string());
    }
    let payload =
        serde_json::to_vec_pretty(value).map_err(|err| format!("无法序列化设置：{err}"))?;
    if payload.len() > MAX_STATE_BYTES {
        return Err("设置体积超过 2 MiB".to_string());
    }
    fs::create_dir_all(config_dir).map_err(|err| format!("无法创建配置目录：{err}"))?;

    let path = state_path(config_dir);
    let tmp = config_dir.join(format!("state.json.tmp-{}", std::process::id()));
    let mut file = fs::File::create(&tmp).map_err(|err| format!("无法写入临时配置文件：{err}"))?;
    file.write_all(&payload)
        .map_err(|err| format!("无法写入临时配置文件：{err}"))?;
    file.sync_all()
        .map_err(|err| format!("无法刷新配置文件：{err}"))?;
    drop(file);

    if let Err(first) = fs::rename(&tmp, &path) {
        // Windows 上 rename 不能覆盖已存在文件，退化为删除后改名。
        if path.exists() && fs::remove_file(&path).is_ok() && fs::rename(&tmp, &path).is_ok() {
            return Ok(());
        }
        let _ = fs::remove_file(&tmp);
        return Err(format!("无法保存配置文件：{first}"));
    }
    Ok(())
}

/// 启动时读取用户上次保存的全局快捷键。
pub fn saved_hotkey(config_dir: &Path) -> Option<String> {
    let value = load(config_dir).ok()??;
    value
        .get("settings")?
        .get("globalHotkey")?
        .as_str()
        .map(|text| text.trim().to_string())
        .filter(|text| !text.is_empty())
}

/// 启动时读取四指手势开关；旧配置缺少该字段或配置损坏时默认开启。
pub fn saved_gesture_enabled(config_dir: &Path) -> bool {
    let Some(value) = load(config_dir).ok().flatten() else {
        return true;
    };
    value
        .get("settings")
        .and_then(|settings| settings.get("gestureEnabled"))
        .and_then(serde_json::Value::as_bool)
        .unwrap_or(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn temp_dir(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "unilaunch-test-{label}-{}-{}",
            std::process::id(),
            super::super::apps::model::now_millis()
        ));
        fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    #[test]
    fn save_load_roundtrip_and_hotkey() {
        let dir = temp_dir("roundtrip");
        assert!(load(&dir).expect("load missing").is_none());
        let value = json!({"version": 1, "settings": {"globalHotkey": "Ctrl+Shift+Space", "theme": "dark"}});
        save(&dir, &value).expect("save");
        let loaded = load(&dir).expect("load").expect("present");
        assert_eq!(loaded, value);
        assert_eq!(saved_hotkey(&dir).as_deref(), Some("Ctrl+Shift+Space"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_non_object_and_oversize() {
        let dir = temp_dir("invalid");
        assert!(save(&dir, &json!([1, 2, 3])).is_err());
        let big = "x".repeat(MAX_STATE_BYTES + 10);
        assert!(save(&dir, &json!({"blob": big})).is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn tolerates_corrupt_state_on_hotkey_read() {
        let dir = temp_dir("corrupt");
        fs::write(state_path(&dir), b"{not-json").expect("write");
        assert!(load(&dir).is_err());
        assert!(saved_hotkey(&dir).is_none());
        assert!(saved_gesture_enabled(&dir));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn gesture_flag_defaults_to_enabled_and_reads_saved_value() {
        let dir = temp_dir("gesture");
        assert!(saved_gesture_enabled(&dir));
        save(
            &dir,
            &json!({"version": 1, "settings": {"globalHotkey": "Alt+Space"}}),
        )
        .expect("save");
        assert!(saved_gesture_enabled(&dir));
        save(
            &dir,
            &json!({"version": 1, "settings": {"gestureEnabled": false}}),
        )
        .expect("save");
        assert!(!saved_gesture_enabled(&dir));
        save(
            &dir,
            &json!({"version": 1, "settings": {"gestureEnabled": true}}),
        )
        .expect("save");
        assert!(saved_gesture_enabled(&dir));
        let _ = fs::remove_dir_all(&dir);
    }
}
