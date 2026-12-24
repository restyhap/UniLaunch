use super::category::from_windows_name;
use std::collections::HashMap;
use super::model::{make_id, now_millis, AppEntry, Catalog};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

pub struct LaunchTarget {
    pub path: PathBuf,
}

const LIST_SCRIPT: &str = "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $dirs=@([Environment]::GetFolderPath('Programs'),[Environment]::GetFolderPath('CommonPrograms')); foreach($d in $dirs){ if($d -and (Test-Path -LiteralPath $d)){ Get-ChildItem -LiteralPath $d -Filter *.lnk -Recurse -ErrorAction SilentlyContinue | ForEach-Object { 'LNK|' + $_.FullName } } }";

pub fn scan(_cache_root: &Path) -> Result<Catalog, String> {
    let output = Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", LIST_SCRIPT])
        .output()
        .map_err(|err| format!("无法调用 PowerShell 扫描开始菜单：{err}"))?;
    if !output.status.success() {
        return Err("PowerShell 扫描开始菜单失败".to_string());
    }

    let mut apps = Vec::new();
    let mut registry = HashMap::new();
    let mut seen = HashSet::new();
    for line in String::from_utf8_lossy(&output.stdout).lines() {
        let Some(raw_path) = line.trim().strip_prefix("LNK|") else {
            continue;
        };
        let path = PathBuf::from(raw_path);
        if !path.is_file() || !seen.insert(path.clone()) {
            continue;
        }
        let Some(name) = path
            .file_stem()
            .map(|stem| stem.to_string_lossy().trim().to_string())
            .filter(|name| !name.is_empty())
        else {
            continue;
        };
        let path_string = path.to_string_lossy().to_string();
        let id = make_id(&format!("windows:{path_string}"));
        apps.push(AppEntry {
            id: id.clone(),
            name: name.clone(),
            localized_names: HashMap::new(),
            path: path_string,
            bundle_id: None,
            icon: None,
            category: from_windows_name(&name),
            is_system: false,
            source: "windows".to_string(),
        });
        registry.insert(id, LaunchTarget { path: path.clone() });
    }

    Ok(Catalog {
        apps,
        scanned_at: now_millis(),
        registry,
    })
}

pub fn launch(target: &LaunchTarget) -> Result<(), String> {
    let path_string = target.path.to_string_lossy();
    if path_string.contains('"') {
        return Err("快捷方式路径包含非法字符".to_string());
    }
    let command = format!("start \"\" \"{}\"", path_string);
    Command::new("cmd")
        .arg("/C")
        .arg(command)
        .spawn()
        .map(|_| ())
        .map_err(|err| format!("无法启动 {}：{err}", target.path.display()))
}

pub fn reveal(target: &LaunchTarget) -> Result<(), String> {
    let argument = format!("/select,{}", target.path.display());
    let _ = fs::metadata(&target.path);
    Command::new("explorer")
        .arg(argument)
        .spawn()
        .map(|_| ())
        .map_err(|err| format!("无法在资源管理器中显示：{err}"))
}

/// 通过 Visual Basic FileSystem 把开始菜单快捷方式移入回收站（路径经环境变量传递，避免拼接脚本注入）。
pub fn trash(target: &LaunchTarget) -> Result<(), String> {
    let script = "Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($env:UNILAUNCH_TRASH_PATH,'OnlyErrorDialogs','SendToRecycleBin')";
    let status = Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", script])
        .env("UNILAUNCH_TRASH_PATH", &target.path)
        .status()
        .map_err(|err| format!("无法调用 PowerShell 回收站：{err}"))?;
    if status.success() {
        Ok(())
    } else {
        Err("无法把快捷方式移入回收站".to_string())
    }
}
