use super::category::from_linux;
use super::desktop_entry::parse_desktop_entry;
use std::collections::HashMap;
use super::model::{make_id, now_millis, AppEntry, Catalog};
use base64::Engine;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

pub struct LaunchTarget {
    pub program: String,
    pub args: Vec<String>,
    pub desktop_id: String,
    pub path: PathBuf,
    pub terminal: bool,
}

pub fn scan(_cache_root: &Path) -> Result<Catalog, String> {
    let mut seen = HashSet::new();
    let mut apps = Vec::new();
    let mut registry = HashMap::new();
    let home = dirs::home_dir()
        .map(|path| path.to_string_lossy().to_string())
        .unwrap_or_default();

    for dir in desktop_dirs() {
        for (desktop_id, path, content) in read_desktop_dir(&dir) {
            if !seen.insert(desktop_id.clone()) {
                continue;
            }
            let Some(entry) = parse_desktop_entry(&content, &desktop_id) else {
                continue;
            };
            let path_string = path.to_string_lossy().to_string();
            let id = make_id(&format!("linux:{desktop_id}"));
            let icon = entry.icon_name.as_deref().and_then(icon_data_url);
            let is_system = home.is_empty() || !path_string.starts_with(&home);
            apps.push(AppEntry {
                id: id.clone(),
                name: entry.name.clone(),
                localized_names: HashMap::new(),
                path: path_string,
                bundle_id: Some(desktop_id.clone()),
                icon,
                category: from_linux(&entry.categories),
                is_system,
                source: "linux".to_string(),
            });
            registry.insert(
                id,
                LaunchTarget {
                    program: entry.exec[0].clone(),
                    args: entry.exec[1..].to_vec(),
                    desktop_id,
                    path: path.clone(),
                    terminal: entry.terminal,
                },
            );
        }
    }

    Ok(Catalog {
        apps,
        scanned_at: now_millis(),
        registry,
    })
}

pub fn launch(target: &LaunchTarget) -> Result<(), String> {
    if target.terminal {
        let terminal = std::env::var("TERMINAL")
            .ok()
            .filter(|value| !value.trim().is_empty())
            .unwrap_or_else(|| "x-terminal-emulator".to_string());
        return Command::new(terminal)
            .arg("-e")
            .arg(&target.program)
            .args(&target.args)
            .spawn()
            .map(|_| ())
            .map_err(|err| format!("无法打开终端启动 {}：{err}", target.program));
    }
    match Command::new(&target.program).args(&target.args).spawn() {
        Ok(_) => Ok(()),
        Err(primary) => Command::new("gtk-launch")
            .arg(&target.desktop_id)
            .spawn()
            .map(|_| ())
            .map_err(|_| format!("无法启动 {}：{primary}", target.program)),
    }
}

pub fn reveal(target: &LaunchTarget) -> Result<(), String> {
    let folder = target
        .path
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("/usr/share/applications"));
    Command::new("xdg-open")
        .arg(folder)
        .spawn()
        .map(|_| ())
        .map_err(|err| format!("无法打开应用目录：{err}"))
}

/// 通过 XDG trash（gio trash）把 .desktop 文件移入回收站。
pub fn trash(target: &LaunchTarget) -> Result<(), String> {
    let status = Command::new("gio")
        .args(["trash", "--"])
        .arg(&target.path)
        .status()
        .map_err(|err| format!("无法调用 gio trash：{err}"))?;
    if status.success() {
        Ok(())
    } else {
        Err("无法把该应用条目移入回收站".to_string())
    }
}

fn desktop_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Some(home) = dirs::data_local_dir() {
        dirs.push(home.join("applications"));
    }
    if let Ok(xdg) = std::env::var("XDG_DATA_HOME") {
        dirs.push(PathBuf::from(xdg).join("applications"));
    }
    if let Some(data) = dirs::data_dir() {
        dirs.push(data.join("applications"));
    }
    if let Some(home) = dirs::home_dir() {
        dirs.push(home.join(".local/share/flatpak/exports/share/applications"));
        dirs.push(home.join(".local/share/applications"));
    }
    dirs.push(PathBuf::from("/usr/local/share/applications"));
    dirs.push(PathBuf::from("/usr/share/applications"));
    dirs.push(PathBuf::from("/var/lib/flatpak/exports/share/applications"));
    dirs.push(PathBuf::from("/var/lib/snapd/desktop/applications"));
    dirs
}

fn read_desktop_dir(dir: &Path) -> Vec<(String, PathBuf, String)> {
    let mut out = Vec::new();
    let mut stack = vec![(dir.to_path_buf(), 0u8)];
    while let Some((current, depth)) = stack.pop() {
        let Ok(entries) = fs::read_dir(&current) else {
            continue;
        };
        for item in entries.flatten() {
            let path = item.path();
            if path.is_dir() {
                if depth < 1 {
                    stack.push((path, depth + 1));
                }
                continue;
            }
            if path
                .extension()
                .map(|ext| ext == "desktop")
                .unwrap_or(false)
            {
                let Some(stem) = path.file_stem() else {
                    continue;
                };
                let desktop_id = stem.to_string_lossy().to_string();
                if let Ok(bytes) = fs::read(&path) {
                    let content = String::from_utf8_lossy(&bytes).into_owned();
                    out.push((desktop_id, path.clone(), content));
                }
            }
        }
    }
    out
}

fn icon_roots() -> Vec<PathBuf> {
    let mut roots = vec![
        PathBuf::from("/usr/share/icons"),
        PathBuf::from("/usr/local/share/icons"),
    ];
    if let Some(data) = dirs::data_local_dir() {
        roots.push(data.join("icons"));
    }
    if let Some(home) = dirs::home_dir() {
        roots.push(home.join(".icons"));
    }
    roots
}

fn icon_data_url(icon_name: &str) -> Option<String> {
    let name = icon_name.trim();
    if name.is_empty() {
        return None;
    }
    let mut candidates = Vec::new();
    let as_path = Path::new(name);
    if as_path.is_absolute() {
        candidates.push(as_path.to_path_buf());
    } else {
        for root in icon_roots() {
            for sub in [
                "hicolor/256x256/apps",
                "hicolor/128x128/apps",
                "hicolor/64x64/apps",
                "hicolor/48x48/apps",
                "hicolor/scalable/apps",
            ] {
                for ext in ["png", "svg"] {
                    candidates.push(root.join(sub).join(format!("{name}.{ext}")));
                }
            }
            candidates.push(root.join("pixmaps").join(format!("{name}.png")));
            candidates.push(root.join("pixmaps").join(format!("{name}.svg")));
        }
    }
    for candidate in candidates {
        let Ok(meta) = fs::metadata(&candidate) else {
            continue;
        };
        if !meta.is_file() || meta.len() == 0 || meta.len() > 512 * 1024 {
            continue;
        }
        let ext = candidate
            .extension()
            .map(|value| value.to_string_lossy().to_ascii_lowercase())
            .unwrap_or_default();
        let mime = match ext.as_str() {
            "svg" => "image/svg+xml",
            "png" => "image/png",
            _ => continue,
        };
        let Ok(bytes) = fs::read(&candidate) else {
            continue;
        };
        return Some(format!(
            "data:{mime};base64,{}",
            base64::engine::general_purpose::STANDARD.encode(bytes)
        ));
    }
    None
}
