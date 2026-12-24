use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

#[cfg(target_os = "linux")]
use crate::apps::linux as platform;
#[cfg(target_os = "macos")]
use crate::apps::macos as platform;
#[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
use crate::apps::unsupported as platform;
#[cfg(target_os = "windows")]
use crate::apps::windows as platform;

/// 前端用来分组 / 选择文件夹图标的粗粒度类别。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Category {
    Productivity,
    Developer,
    Utilities,
    Games,
    Media,
    Social,
    Other,
}

/// 返回给前端的应用条目。`icon` 为可直接放进 `<img src>` 的 data URL。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppEntry {
    pub id: String,
    pub name: String,
    /// 按 UniLaunch 语言代码索引的应用本地化显示名（来自 app bundle 的 loctable/lproj）。
    #[serde(default)]
    pub localized_names: HashMap<String, String>,
    pub path: String,
    pub bundle_id: Option<String>,
    pub icon: Option<String>,
    pub category: Category,
    pub is_system: bool,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanResult {
    pub apps: Vec<AppEntry>,
    pub scanned_at: u64,
    pub platform: String,
}

/// 当前平台的应用元数据 + 仅后端持有的启动句柄。
/// 前端只能凭扫描时发放的 id 启动，不能传任意路径或命令。
pub struct Catalog {
    pub apps: Vec<AppEntry>,
    pub scanned_at: u64,
    pub registry: HashMap<String, platform::LaunchTarget>,
}

impl Catalog {
    pub fn scan_result(&self) -> ScanResult {
        ScanResult {
            apps: self.apps.clone(),
            scanned_at: self.scanned_at,
            platform: std::env::consts::OS.to_string(),
        }
    }

    pub fn launch(&self, id: &str) -> Result<(), String> {
        let target = self
            .registry
            .get(id)
            .ok_or_else(|| "找不到该应用，请先重新扫描应用列表".to_string())?;
        platform::launch(target)
    }

    pub fn reveal(&self, id: &str) -> Result<(), String> {
        let target = self
            .registry
            .get(id)
            .ok_or_else(|| "找不到该应用，请先重新扫描应用列表".to_string())?;
        platform::reveal(target)
    }

    /// 把已扫描的非系统应用移入系统废纸篓/回收站，并从当前目录索引中移除。
    /// 只接受扫描时发放的 id，前端不能传任意路径。
    pub fn trash(&mut self, id: &str) -> Result<(), String> {
        let entry = self
            .apps
            .iter()
            .find(|app| app.id == id)
            .ok_or_else(|| "找不到该应用，请先重新扫描应用列表".to_string())?;
        if entry.is_system {
            return Err("系统内置应用不可删除".to_string());
        }
        let target = self
            .registry
            .get(id)
            .ok_or_else(|| "找不到该应用，请先重新扫描应用列表".to_string())?;
        platform::trash(target)?;
        self.registry.remove(id);
        self.apps.retain(|app| app.id != id);
        Ok(())
    }
}

pub fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// 以稳定输入（通常是应用路径或 desktop id）生成 20 位十六进制 id。
pub fn make_id(seed: &str) -> String {
    let digest = Sha256::digest(seed.as_bytes());
    let mut out = String::with_capacity(20);
    for byte in digest.iter().take(10) {
        out.push_str(&format!("{byte:02x}"));
    }
    out
}

/// 平台图标缓存目录（由 Tauri 传入 app_cache_dir）。
pub fn icon_dir(cache_root: &Path) -> std::path::PathBuf {
    cache_root.join("icons")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn make_id_is_stable_and_opaque() {
        let a = make_id("macos:/Applications/Safari.app");
        let b = make_id("macos:/Applications/Safari.app");
        let c = make_id("macos:/Applications/Chrome.app");
        assert_eq!(a, b);
        assert_ne!(a, c);
        assert_eq!(a.len(), 20);
        assert!(a.chars().all(|ch| ch.is_ascii_hexdigit()));
    }

    #[test]
    fn now_millis_is_wall_clock() {
        // 2024-01-01 之后即可，避免依赖固定时钟。
        assert!(now_millis() > 1_704_067_200_000);
    }

    #[test]
    fn trash_rejects_unknown_and_system_apps() {
        let mut catalog = Catalog {
            apps: vec![AppEntry {
                id: "sys".to_string(),
                name: "System App".to_string(),
                localized_names: HashMap::new(),
                path: "/System/Applications/System App.app".to_string(),
                bundle_id: Some("com.apple.example".to_string()),
                icon: None,
                category: Category::Utilities,
                is_system: true,
                source: "test".to_string(),
            }],
            scanned_at: 0,
            registry: HashMap::new(),
        };
        assert!(catalog.trash("missing").is_err());
        assert!(catalog.trash("sys").is_err());
        assert_eq!(catalog.apps.len(), 1);
    }
}
