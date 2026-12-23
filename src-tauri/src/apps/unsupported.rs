use super::model::{now_millis, Catalog};
use std::collections::HashMap;
use std::path::Path;

pub struct LaunchTarget;

pub fn scan(_cache_root: &Path) -> Result<Catalog, String> {
    Ok(Catalog {
        apps: Vec::new(),
        scanned_at: now_millis(),
        registry: HashMap::new(),
    })
}

pub fn launch(_target: &LaunchTarget) -> Result<(), String> {
    Err("当前平台暂不支持启动应用".to_string())
}

pub fn reveal(_target: &LaunchTarget) -> Result<(), String> {
    Err("当前平台暂不支持定位应用".to_string())
}

pub fn trash(_target: &LaunchTarget) -> Result<(), String> {
    Err("当前平台暂不支持删除应用".to_string())
}
