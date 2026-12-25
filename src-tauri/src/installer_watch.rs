//! 检测新挂载的 UniLaunch 安装镜像并自动退出当前运行实例。
//!
//! Finder 无法覆盖正在运行的 `.app`，替换时只会报「项目正在使用中」并让图标弹回。
//! UniLaunch 为了托盘与四指手势会常驻后台，因此当用户在运行期间挂载新的安装镜像时，
//! 主动退出当前实例（触发 `RunEvent::Exit` 恢复系统手势），让拖入 Applications 顺利完成。
//! 若应用是从镜像内直接启动、或者镜像在应用启动前就已挂载，则不触发自动退出。

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::Duration;
use tauri::AppHandle;

const VOLUMES_ROOT: &str = "/Volumes";
const INSTALLER_EXECUTABLE: &str = "UniLaunch.app/Contents/MacOS/unilaunch";
const POLL_INTERVAL: Duration = Duration::from_millis(300);

/// 判断当前可执行文件是否直接位于挂载卷中（例如用户直接从 DMG 启动）。
fn is_running_from_volume(executable: &Path) -> bool {
    executable.starts_with(Path::new(VOLUMES_ROOT))
}

/// 枚举 `/Volumes` 下包含 UniLaunch.app 的已挂载安装镜像。
fn installer_volumes(root: &Path) -> HashSet<PathBuf> {
    let Ok(entries) = std::fs::read_dir(root) else {
        return HashSet::new();
    };
    entries
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .filter(|path| path.is_dir() && path.join(INSTALLER_EXECUTABLE).is_file())
        .collect()
}

/// 返回相对已知镜像集合「新出现」的安装镜像。
fn new_installer_volume(
    known: &HashSet<PathBuf>,
    current: &HashSet<PathBuf>,
) -> Option<PathBuf> {
    current.iter().find(|path| !known.contains(*path)).cloned()
}

/// 启动后台监听线程；应用启动时已挂载的镜像只记入初始集合，不会立刻触发退出。
pub fn watch_for_installer_image(app: AppHandle) {
    let executable = std::env::current_exe().unwrap_or_default();
    if is_running_from_volume(&executable) {
        return;
    }
    let root = Path::new(VOLUMES_ROOT);
    let mut known = installer_volumes(root);
    let _ = thread::Builder::new()
        .name("unilaunch-installer-watch".to_string())
        .spawn(move || loop {
            thread::sleep(POLL_INTERVAL);
            let current = installer_volumes(root);
            if let Some(volume) = new_installer_volume(&known, &current) {
                eprintln!(
                    "[unilaunch] 检测到新挂载的安装镜像 {}，自动退出以便 Finder 替换应用",
                    volume.display()
                );
                let app_for_main = app.clone();
                if app
                    .run_on_main_thread(move || app_for_main.exit(0))
                    .is_err()
                {
                    app.exit(0);
                }
                return;
            }
            known = current;
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ignores_when_running_directly_from_volume() {
        assert!(is_running_from_volume(Path::new(
            "/Volumes/UniLaunch/UniLaunch.app/Contents/MacOS/unilaunch"
        )));
        assert!(!is_running_from_volume(Path::new(
            "/Applications/UniLaunch.app/Contents/MacOS/unilaunch"
        )));
    }

    #[test]
    fn detects_only_newly_mounted_installer_volume() {
        let root =
            std::env::temp_dir().join(format!("unilaunch-installer-watch-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let first = root.join("UniLaunch");
        let first_exe = first.join(INSTALLER_EXECUTABLE);
        std::fs::create_dir_all(first_exe.parent().unwrap()).unwrap();
        std::fs::write(&first_exe, b"stub").unwrap();
        std::fs::create_dir_all(root.join("OtherVolume")).unwrap();

        let initial = installer_volumes(&root);
        assert!(initial.contains(&first));
        assert_eq!(initial.len(), 1);
        // 启动时已挂载的镜像不触发退出。
        assert_eq!(new_installer_volume(&initial, &initial), None);

        let second = root.join("UniLaunch 1");
        let second_exe = second.join(INSTALLER_EXECUTABLE);
        std::fs::create_dir_all(second_exe.parent().unwrap()).unwrap();
        std::fs::write(&second_exe, b"stub").unwrap();
        let after_mount = installer_volumes(&root);
        assert_eq!(new_installer_volume(&initial, &after_mount), Some(second));
        std::fs::remove_dir_all(&root).unwrap();
    }
}
