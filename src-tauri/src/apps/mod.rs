pub mod category;
#[cfg(any(target_os = "linux", test))]
pub mod desktop_entry;
#[cfg(target_os = "linux")]
pub mod linux;
#[cfg(target_os = "macos")]
pub mod macos;
pub mod model;
#[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
pub mod unsupported;
#[cfg(target_os = "windows")]
pub mod windows;

pub use model::{Catalog, ScanResult};

use std::path::Path;

/// 扫描当前平台的已安装应用；图标缓存放在 `cache_root/icons`。
pub fn scan(cache_root: &Path) -> Result<Catalog, String> {
    #[cfg(target_os = "macos")]
    {
        return macos::scan(cache_root);
    }
    #[cfg(target_os = "linux")]
    {
        return linux::scan(cache_root);
    }
    #[cfg(target_os = "windows")]
    {
        return windows::scan(cache_root);
    }
    #[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
    {
        unsupported::scan(cache_root)
    }
}
