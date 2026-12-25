use super::category::from_apple;
use super::model::{icon_dir, make_id, now_millis, AppEntry, Catalog};
use base64::Engine;
use plist::Value;
use std::collections::{HashMap, HashSet};
use std::ffi::OsString;
use std::fs;
use std::fs::File;
use std::io::BufReader;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;
use std::time::SystemTime;

pub struct LaunchTarget {
    pub path: PathBuf,
}

const ICON_PX: &str = "192";
const MAX_ICON_BYTES: u64 = 1_000_000;

/// 通过 JXA 调 NSWorkspace 取现代 App（只有 Assets.car、没有独立 .icns）的系统图标。
/// 走系统自带的 osascript，不依赖 Xcode 或额外二进制。
const ICONFORGE_JS: &str = r#"ObjC.import('AppKit');
ObjC.import('Foundation');
function run(argv) {
  var outDir = argv[0];
  var workspace = $.NSWorkspace.sharedWorkspace;
  var ok = [];
  for (var i = 1; i + 1 < argv.length; i += 2) {
    var sourcePath = argv[i];
    var rawName = argv[i + 1];
    try {
      var image = workspace.iconForFile(sourcePath);
      image.setSize($.NSMakeSize(192, 192));
      var tiff = image.TIFFRepresentation;
      var rep = $.NSBitmapImageRep.imageRepWithData(tiff);
      var data = rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $.NSDictionary.dictionary);
      if (data.writeToFileAtomically(outDir + '/' + rawName, true)) { ok.push(rawName); }
    } catch (error) {}
  }
  return ok.join('\n');
}"#;

enum IconSource {
    Icns(PathBuf),
    Workspace,
}

struct PendingApp {
    entry: AppEntry,
    icon_source: IconSource,
    stamp: SystemTime,
}

pub fn scan(cache_root: &Path) -> Result<Catalog, String> {
    let dir = icon_dir(cache_root);
    fs::create_dir_all(&dir)
        .map_err(|err| format!("无法创建图标缓存目录 {}：{err}", dir.display()))?;

    let mut bundles = Vec::new();
    for root in candidate_roots() {
        collect_bundles(&root, 2, &mut bundles);
    }
    bundles.sort();
    bundles.dedup();

    let mut pending = Vec::new();
    let mut registry = HashMap::new();
    for bundle in bundles {
        if let Some(app) = read_bundle(&bundle) {
            registry.insert(app.entry.id.clone(), LaunchTarget { path: bundle });
            pending.push(app);
        }
    }
    // 第三方应用也尽量使用中文/本地化名称；多个应用本地化后同名时，
    // 保留最贴近默认名称的那个为基名，其余用默认名差异后缀区分（如 WeChat-SIP → 微信 SIP）。
    resolve_localized_name_collisions(&mut pending);

    generate_icons(&dir, &pending);

    let mut apps = Vec::with_capacity(pending.len());
    for mut app in pending {
        let icon_path = dir.join(format!("{}.png", app.entry.id));
        app.entry.icon = read_png_data_url(&icon_path);
        apps.push(app.entry);
    }

    Ok(Catalog {
        apps,
        scanned_at: now_millis(),
        registry,
    })
}

pub fn launch(target: &LaunchTarget) -> Result<(), String> {
    // 只负责把 open 进程拉起来，不等待其退出：首次启动带 quarantine 的应用时，
    // LaunchServices/Gatekeeper 校验可能让 open 阻塞数秒，等待会卡住启动反馈与后续 IPC。
    let mut child = Command::new("open")
        .arg(&target.path)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map_err(|err| format!("无法调用系统 open：{err}"))?;
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

pub fn reveal(target: &LaunchTarget) -> Result<(), String> {
    let status = Command::new("open")
        .arg("-R")
        .arg(&target.path)
        .status()
        .map_err(|err| format!("无法在访达中显示：{err}"))?;
    if status.success() {
        Ok(())
    } else {
        Err("无法在访达中显示该应用".to_string())
    }
}

/// 用系统原生 NSFileManager 把 App 移入废纸篓（可恢复，不直接 remove）。
pub fn trash(target: &LaunchTarget) -> Result<(), String> {
    use objc2_foundation::{NSFileManager, NSString, NSURL};

    if !target.path.exists() {
        return Err("应用文件已不存在，可能已被移动或删除".to_string());
    }
    // 不处理 /System、/Applications 里的 Apple 应用由上层 is_system 拦截；这里再兜底阻止系统卷。
    let path = target.path.to_string_lossy();
    if target.path.starts_with("/System") {
        return Err("系统内置应用不可删除".to_string());
    }
    let ns_path = NSString::from_str(&path);
    let url = NSURL::fileURLWithPath(&ns_path);
    NSFileManager::defaultManager()
        .trashItemAtURL_resultingItemURL_error(&url, None)
        .map_err(|err| format!("无法移到废纸篓：{}", err.localizedDescription()))
}

fn candidate_roots() -> Vec<PathBuf> {
    let mut roots = vec![
        PathBuf::from("/Applications"),
        PathBuf::from("/System/Applications"),
    ];
    if let Some(home) = dirs::home_dir() {
        roots.push(home.join("Applications"));
    }
    roots
}

/// 广度上最多下探 `depth` 层子目录（例如 Utilities/ 或厂商文件夹），不进入 `.app` 内部。
fn collect_bundles(dir: &Path, depth: u8, out: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for item in entries.flatten() {
        let name = item.file_name();
        let name = name.to_string_lossy();
        if name.starts_with('.') {
            continue;
        }
        let Ok(file_type) = item.file_type() else {
            continue;
        };
        if !file_type.is_dir() {
            continue;
        }
        let path = item.path();
        if name.to_ascii_lowercase().ends_with(".app") {
            out.push(fs::canonicalize(&path).unwrap_or(path));
        } else if depth > 0 {
            collect_bundles(&path, depth - 1, out);
        }
    }
}

/// UniLaunch 的 9 种语言 → macOS 本地化目录/locatable 键的候选顺序。
const LANGUAGE_LOCALES: &[(&str, &[&str])] = &[
    ("zh-CN", &["zh_CN", "zh-Hans", "zh_Hans", "zh_Hans_CN", "zh"]),
    ("en", &["en", "en_US", "en_GB", "en_AU", "en_CA", "Base"]),
    ("de", &["de", "de_DE"]),
    ("fr", &["fr", "fr_FR"]),
    ("es", &["es", "es_ES"]),
    ("it", &["it", "it_IT"]),
    ("ko", &["ko", "ko_KR"]),
    ("ru", &["ru", "ru_RU"]),
    ("pt-BR", &["pt_BR", "pt-BR", "pt"]),
];

fn preferred_name_from_dict(dict: &plist::Dictionary) -> Option<String> {
    for key in ["CFBundleDisplayName", "CFBundleName"] {
        if let Some(name) = dict.get(key).and_then(|value| value.as_string()) {
            let trimmed = name.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    None
}

/// 解码 .strings 文件文本：支持 UTF-8、带 BOM 或无 BOM 的 UTF-16（Apple 常用 UTF-16）。
fn decode_strings_text(bytes: &[u8]) -> Option<String> {
    if let Some(rest) = bytes.strip_prefix(&[0xFF, 0xFE]) {
        let units: Vec<u16> = rest
            .chunks_exact(2)
            .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
            .collect();
        return Some(String::from_utf16_lossy(&units));
    }
    if let Some(rest) = bytes.strip_prefix(&[0xFE, 0xFF]) {
        let units: Vec<u16> = rest
            .chunks_exact(2)
            .map(|pair| u16::from_be_bytes([pair[0], pair[1]]))
            .collect();
        return Some(String::from_utf16_lossy(&units));
    }
    if let Some(rest) = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]) {
        return Some(String::from_utf8_lossy(rest).into_owned());
    }
    if bytes.len() >= 4 && bytes.len() % 2 == 0 {
        let sample = bytes.len().min(64);
        let even_zero = bytes[..sample].iter().step_by(2).filter(|byte| **byte == 0).count();
        let odd_zero = bytes[1..sample].iter().step_by(2).filter(|byte| **byte == 0).count();
        if even_zero > sample / 8 || odd_zero > sample / 8 {
            let little_endian = odd_zero > even_zero;
            let units: Vec<u16> = bytes
                .chunks_exact(2)
                .map(|pair| {
                    if little_endian {
                        u16::from_le_bytes([pair[0], pair[1]])
                    } else {
                        u16::from_be_bytes([pair[0], pair[1]])
                    }
                })
                .collect();
            return Some(String::from_utf16_lossy(&units));
        }
    }
    Some(String::from_utf8_lossy(bytes).into_owned())
}

fn skip_strings_space(chars: &mut std::iter::Peekable<std::str::Chars<'_>>) {
    loop {
        while chars.peek().is_some_and(|ch| ch.is_whitespace()) {
            chars.next();
        }
        if chars.peek() != Some(&'/') {
            break;
        }
        let mut lookahead = chars.clone();
        lookahead.next();
        match lookahead.peek().copied() {
            Some('/') => {
                chars.next();
                chars.next();
                for ch in chars.by_ref() {
                    if ch == '\n' {
                        break;
                    }
                }
            }
            Some('*') => {
                chars.next();
                chars.next();
                let mut previous = '\0';
                for ch in chars.by_ref() {
                    if previous == '*' && ch == '/' {
                        break;
                    }
                    previous = ch;
                }
            }
            _ => break,
        }
    }
}

fn read_strings_token(chars: &mut std::iter::Peekable<std::str::Chars<'_>>) -> Option<String> {
    skip_strings_space(chars);
    if chars.peek().copied() == Some('"') {
        chars.next();
        let mut out = String::new();
        loop {
            let ch = chars.next()?;
            if ch == '"' {
                return Some(out);
            }
            if ch != '\\' {
                out.push(ch);
                continue;
            }
            let escape = chars.next()?;
            match escape {
                'n' => out.push('\n'),
                'r' => out.push('\r'),
                't' => out.push('\t'),
                'a' => out.push('\u{07}'),
                'b' => out.push('\u{08}'),
                'f' => out.push('\u{0C}'),
                'v' => out.push('\u{0B}'),
                'u' | 'U' => {
                    let mut hex = String::new();
                    for _ in 0..4 {
                        hex.push(chars.next()?);
                    }
                    let value = u32::from_str_radix(&hex, 16).ok()?;
                    out.push(char::from_u32(value)?);
                }
                '0'..='7' => {
                    let mut octal = String::new();
                    octal.push(escape);
                    for _ in 0..2 {
                        if chars.peek().is_some_and(|next| matches!(next, '0'..='7')) {
                            octal.push(chars.next()?);
                        } else {
                            break;
                        }
                    }
                    let value = u32::from_str_radix(&octal, 8).ok()?;
                    out.push(char::from_u32(value)?);
                }
                other => out.push(other),
            }
        }
    }
    let mut out = String::new();
    while let Some(&ch) = chars.peek() {
        if ch.is_whitespace() || ch == '=' || ch == ';' {
            break;
        }
        out.push(ch);
        chars.next();
    }
    if out.is_empty() {
        None
    } else {
        Some(out)
    }
}

/// 直接解析老式 Old-Style `.strings`（`"key" = "value";`），避免每种语言都启动一次 plutil 子进程。
fn parse_old_style_strings(text: &str) -> Option<plist::Dictionary> {
    let mut chars = text.chars().peekable();
    let mut dict = plist::Dictionary::new();
    loop {
        skip_strings_space(&mut chars);
        match chars.peek().copied() {
            None => break,
            Some(';') => {
                chars.next();
                continue;
            }
            _ => {}
        }
        let key = read_strings_token(&mut chars)?;
        skip_strings_space(&mut chars);
        if chars.next()? != '=' {
            return None;
        }
        skip_strings_space(&mut chars);
        let value = read_strings_token(&mut chars)?;
        skip_strings_space(&mut chars);
        if chars.peek().copied() == Some(';') {
            chars.next();
        } else if chars.peek().is_some() {
            return None;
        }
        dict.insert(key, Value::String(value));
    }
    if dict.is_empty() {
        None
    } else {
        Some(dict)
    }
}

fn read_strings_dict(path: &Path) -> Option<plist::Dictionary> {
    if !path.is_file() {
        return None;
    }
    if let Ok(value) = Value::from_file(path) {
        if let Some(dict) = value.as_dictionary() {
            return Some(dict.clone());
        }
    }
    if let Some(text) = fs::read(path).ok().and_then(|bytes| decode_strings_text(&bytes)) {
        if let Some(dict) = parse_old_style_strings(&text) {
            return Some(dict);
        }
    }
    // 罕见编码/语法回退系统 plutil 转 XML 再解析。
    let output = Command::new("/usr/bin/plutil")
        .args(["-convert", "xml1", "-o", "-"])
        .arg(path)
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let value = Value::from_reader_xml(std::io::Cursor::new(output.stdout)).ok()?;
    value.as_dictionary().cloned()
}

/// 读取 app bundle 的本地化名称：新系统用 Resources/InfoPlist.loctable（locale → 字典），
/// 旧式/部分第三方应用用 Resource/<locale>.lproj/InfoPlist.strings。
fn read_localized_names(resources: &Path) -> HashMap<String, String> {
    let mut names = HashMap::new();

    if let Ok(value) = Value::from_file(resources.join("InfoPlist.loctable")) {
        if let Some(table) = value.as_dictionary() {
            for (code, candidates) in LANGUAGE_LOCALES {
                for candidate in *candidates {
                    if let Some(name) = table
                        .get(*candidate)
                        .and_then(|value| value.as_dictionary())
                        .and_then(preferred_name_from_dict)
                    {
                        names.insert((*code).to_string(), name);
                        break;
                    }
                }
            }
        }
    }

    if names.len() < LANGUAGE_LOCALES.len() {
        let mut lproj_dirs: HashMap<String, PathBuf> = HashMap::new();
        if let Ok(entries) = fs::read_dir(resources) {
            for entry in entries.flatten() {
                let file_name = entry.file_name();
                let Some(file_name) = file_name.to_str() else {
                    continue;
                };
                let Some(stem) = file_name.strip_suffix(".lproj") else {
                    continue;
                };
                lproj_dirs.insert(stem.to_ascii_lowercase(), entry.path());
            }
        }
        for (code, candidates) in LANGUAGE_LOCALES {
            if names.contains_key(*code) {
                continue;
            }
            for candidate in *candidates {
                let Some(dir) = lproj_dirs.get(&candidate.to_ascii_lowercase()) else {
                    continue;
                };
                if let Some(name) = read_strings_dict(&dir.join("InfoPlist.strings"))
                    .as_ref()
                    .and_then(preferred_name_from_dict)
                {
                    names.insert((*code).to_string(), name);
                    break;
                }
            }
        }
    }
    names
}

fn suffix_tokens(value: &str, primary_lower: &str) -> Vec<String> {
    let lower = value.to_lowercase();
    let remainder = if !primary_lower.is_empty() && lower.starts_with(primary_lower) {
        &value[primary_lower.len()..]
    } else {
        value
    };
    let generic = [
        "export", "app", "copy", "backup", "beta", "release", "mac", "macos", "for", "the",
        "edition", "client",
    ];
    let mut tokens = Vec::new();
    for token in remainder.split(|ch: char| ch.is_whitespace() || matches!(ch, '-' | '_' | '.' | '/')) {
        let trimmed = token.trim();
        if trimmed.is_empty() {
            continue;
        }
        if generic.contains(&trimmed.to_lowercase().as_str()) {
            continue;
        }
        tokens.push(trimmed.to_string());
    }
    tokens
}

fn distinct_localized_suffix(entry: &AppEntry, primary_name: &str) -> String {
    let primary_lower = primary_name.to_lowercase();
    let mut tokens = suffix_tokens(&entry.name, &primary_lower);
    if tokens.is_empty() {
        if let Some(bundle_id) = entry.bundle_id.as_deref() {
            let tail = bundle_id.rsplit('.').next().unwrap_or("").trim();
            if !tail.is_empty() && !tail.eq_ignore_ascii_case(primary_lower.as_str()) {
                tokens.push(tail.to_string());
            }
        }
    }
    if tokens.is_empty() {
        let parent = Path::new(&entry.path)
            .parent()
            .and_then(|dir| dir.file_name())
            .map(|name| name.to_string_lossy().trim().to_string())
            .unwrap_or_default();
        if !parent.is_empty() && parent != "Applications" && parent != "System" {
            tokens.push(parent);
        }
    }
    if tokens.is_empty() {
        return "2".to_string();
    }
    tokens.join(" ")
}

/// 对每种语言分别处理本地化显示名冲突：默认名称更短/系统应用优先保留基名，
/// 其余应用从默认名称差异（或 bundle id/父目录）取后缀，例如 WeChat-SIP → “微信 SIP”。
fn resolve_localized_name_collisions(pending: &mut [PendingApp]) {
    use std::collections::BTreeMap;
    for (code, _) in LANGUAGE_LOCALES {
        let mut groups: BTreeMap<String, Vec<usize>> = BTreeMap::new();
        for (index, app) in pending.iter().enumerate() {
            if let Some(localized) = app.entry.localized_names.get(*code) {
                let base = localized.trim();
                if !base.is_empty() {
                    groups.entry(base.to_string()).or_default().push(index);
                }
            }
        }
        for (base, mut indices) in groups {
            if indices.len() < 2 {
                continue;
            }
            indices.sort_by(|&left, &right| {
                let a = &pending[left].entry;
                let b = &pending[right].entry;
                (if a.is_system { 0 } else { 1 })
                    .cmp(&(if b.is_system { 0 } else { 1 }))
                    .then_with(|| a.name.chars().count().cmp(&b.name.chars().count()))
                    .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
                    .then_with(|| a.path.cmp(&b.path))
            });
            let primary_name = pending[indices[0]].entry.name.clone();
            let mut used: Vec<String> = vec![base.clone()];
            for index in indices.into_iter().skip(1) {
                let entry = &pending[index].entry;
                let suffix = distinct_localized_suffix(entry, &primary_name);
                let mut candidate = format!("{base} {suffix}");
                let mut counter = 2;
                while used.iter().any(|name| name == &candidate) {
                    candidate = format!("{base} {suffix} {counter}");
                    counter += 1;
                }
                used.push(candidate.clone());
                pending[index]
                    .entry
                    .localized_names
                    .insert((*code).to_string(), candidate);
            }
        }
    }
}

fn read_bundle(bundle: &Path) -> Option<PendingApp> {
    let info_path = bundle.join("Contents/Info.plist");
    let info = Value::from_file(&info_path).ok()?;
    let dict = info.as_dictionary()?;

    let bundle_id = dict
        .get("CFBundleIdentifier")
        .and_then(|value| value.as_string())
        .map(str::to_string);

    let stem = bundle
        .file_stem()
        .map(|name| name.to_string_lossy().trim_end_matches(".app").to_string())?;

    let name = ["CFBundleDisplayName", "CFBundleName"]
        .iter()
        .find_map(|key| {
            dict.get(*key)
                .and_then(|value| value.as_string())
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .map(str::to_string)
        })
        .unwrap_or(stem);

    let resources = bundle.join("Contents/Resources");
    let icon_source = resolve_icon_source(dict, &resources, &name);

    let path_string = bundle.to_string_lossy().to_string();
    let is_utilities = path_string.starts_with("/System/Applications")
        && bundle
            .components()
            .any(|part| part.as_os_str() == "Utilities");
    let category = from_apple(
        dict.get("LSApplicationCategoryType")
            .and_then(|value| value.as_string()),
        is_utilities,
    );
    let is_system = path_string.starts_with("/System/Applications")
        || bundle_id
            .as_deref()
            .map(|id| id.starts_with("com.apple."))
            .unwrap_or(false);
    // 所有应用都读取 bundle 本地化名称（尽量中文名）；重名冲突在扫描结束后统一消歧。
    let localized_names = read_localized_names(&resources);

    let id = make_id(&format!("macos:{path_string}"));
    let stamp = fs::metadata(&info_path)
        .and_then(|meta| meta.modified())
        .unwrap_or(SystemTime::UNIX_EPOCH);

    Some(PendingApp {
        entry: AppEntry {
            id,
            name,
            localized_names,
            path: path_string,
            bundle_id,
            icon: None,
            category,
            is_system,
            source: "macos".to_string(),
        },
        icon_source,
        stamp,
    })
}

fn resolve_icon_source(dict: &plist::Dictionary, resources: &Path, app_name: &str) -> IconSource {
    for key in ["CFBundleIconFile", "CFBundleIconName"] {
        let Some(raw) = dict.get(key).and_then(|value| value.as_string()) else {
            continue;
        };
        let raw = raw.trim();
        if raw.is_empty() {
            continue;
        }
        let mut names = vec![raw.to_string()];
        if !raw.to_ascii_lowercase().ends_with(".icns") {
            names.push(format!("{raw}.icns"));
        }
        for name in names {
            if !name.contains('/') && !name.contains('\\') {
                let candidate = resources.join(&name);
                if candidate.is_file() {
                    return IconSource::Icns(candidate);
                }
            }
        }
    }
    let named = resources.join(format!("{app_name}.icns"));
    if !app_name.trim().is_empty() && named.is_file() {
        return IconSource::Icns(named);
    }
    IconSource::Workspace
}

/// 判断图标 PNG 是否全透明/空白（例如 macOS 27 Books 的占位 AppIcon.icns）。
/// 解码失败也视为不可用，让调用方回退到 NSWorkspace 的真实图标。
fn png_is_blank(path: &Path) -> bool {
    let Ok(file) = File::open(path) else {
        return true;
    };
    let decoder = png::Decoder::new(BufReader::new(file));
    let Ok(mut reader) = decoder.read_info() else {
        return true;
    };
    let mut buffer = vec![0_u8; reader.output_buffer_size().unwrap_or(0)];
    if buffer.is_empty() {
        return true;
    }
    let Ok(info) = reader.next_frame(&mut buffer) else {
        return true;
    };
    let pixels = &buffer[..info.buffer_size()];
    match info.color_type {
        png::ColorType::Rgba => pixels.chunks_exact(4).all(|pixel| pixel[3] <= 8),
        png::ColorType::GrayscaleAlpha => pixels.chunks_exact(2).all(|pixel| pixel[1] <= 8),
        _ => false,
    }
}

/// 图标统一画布与可见内容标准：所有应用图标都输出 192×192 透明 PNG，
/// 并将非透明主体的最长边缩放到 160px（约 83.3%），居中放置。
/// 解决部分系统应用（如 Phone 全画布 192px）与带透明内边距的应用（如 Passwords 约 160px）
/// 并排显示时大小不一致的问题。
const ICON_CANVAS_PX: u32 = 192;
const ICON_CONTENT_PX: u32 = 160;
const ICON_ALPHA_THRESHOLD: u8 = 16;
const ICON_NORMALIZE_REVISION: &str = "v1";

/// 返回不透明内容包围盒 (min_x, min_y, max_x, max_y)；忽略低透明度阴影。
fn alpha_bbox(width: u32, height: u32, rgba: &[u8], threshold: u8) -> Option<(u32, u32, u32, u32)> {
    let mut min_x = width;
    let mut min_y = height;
    let mut max_x = 0_u32;
    let mut max_y = 0_u32;
    let mut found = false;
    for y in 0..height {
        for x in 0..width {
            let alpha = rgba[((y * width + x) * 4 + 3) as usize];
            if alpha > threshold {
                found = true;
                min_x = min_x.min(x);
                min_y = min_y.min(y);
                max_x = max_x.max(x);
                max_y = max_y.max(y);
            }
        }
    }
    found.then_some((min_x, min_y, max_x, max_y))
}

/// 解码 PNG 为 RGBA8（支持 RGB / RGBA / 灰度 / 灰度+Alpha；不支持的编码返回 None 保留原图）。
fn decode_png_rgba(path: &Path) -> Option<(u32, u32, Vec<u8>)> {
    let file = File::open(path).ok()?;
    let mut decoder = png::Decoder::new(BufReader::new(file));
    decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut reader = decoder.read_info().ok()?;
    let mut buffer = vec![0_u8; reader.output_buffer_size()?];
    let info = reader.next_frame(&mut buffer).ok()?;
    if info.bit_depth != png::BitDepth::Eight {
        return None;
    }
    let pixels = &buffer[..info.buffer_size()];
    let count = (info.width * info.height) as usize;
    let mut rgba = Vec::with_capacity(count * 4);
    match info.color_type {
        png::ColorType::Rgba => rgba.extend_from_slice(pixels),
        png::ColorType::Rgb => {
            for chunk in pixels.chunks_exact(3) {
                rgba.extend_from_slice(&[chunk[0], chunk[1], chunk[2], 255]);
            }
        }
        png::ColorType::GrayscaleAlpha => {
            for chunk in pixels.chunks_exact(2) {
                rgba.extend_from_slice(&[chunk[0], chunk[0], chunk[0], chunk[1]]);
            }
        }
        png::ColorType::Grayscale => {
            for &gray in pixels {
                rgba.extend_from_slice(&[gray, gray, gray, 255]);
            }
        }
        _ => return None,
    }
    if rgba.len() != count * 4 {
        return None;
    }
    Some((info.width, info.height, rgba))
}

/// 在裁剪包围盒内做带 alpha 预乘的双线性采样，避免缩放出现黑边或半透明毛刺。
fn sample_rgba_bilinear(
    source: &[u8],
    width: u32,
    height: u32,
    min_x: u32,
    min_y: u32,
    max_x: u32,
    max_y: u32,
    sx: f64,
    sy: f64,
) -> [u8; 4] {
    let clamp_x = |value: i64| value.clamp(min_x as i64, max_x as i64) as u32;
    let clamp_y = |value: i64| value.clamp(min_y as i64, max_y as i64) as u32;
    let x0f = sx.floor();
    let y0f = sy.floor();
    let fx = sx - x0f;
    let fy = sy - y0f;
    let x0 = clamp_x(x0f as i64);
    let x1 = clamp_x(x0f as i64 + 1);
    let y0 = clamp_y(y0f as i64);
    let y1 = clamp_y(y0f as i64 + 1).min(height.saturating_sub(1));
    let weights = [
        (x0, y0, (1.0 - fx) * (1.0 - fy)),
        (x1, y0, fx * (1.0 - fy)),
        (x0, y1, (1.0 - fx) * fy),
        (x1, y1, fx * fy),
    ];
    let mut r = 0.0;
    let mut g = 0.0;
    let mut b = 0.0;
    let mut a = 0.0;
    for (px, py, weight) in weights {
        if weight <= 0.0 {
            continue;
        }
        let index = ((py * width + px) * 4) as usize;
        let alpha = source[index + 3] as f64 / 255.0;
        let factor = weight * alpha;
        r += source[index] as f64 * factor;
        g += source[index + 1] as f64 * factor;
        b += source[index + 2] as f64 * factor;
        a += source[index + 3] as f64 * weight;
    }
    if a <= 0.0 {
        return [0, 0, 0, 0];
    }
    let unpremultiply = 255.0 / a;
    [
        (r * unpremultiply).round().clamp(0.0, 255.0) as u8,
        (g * unpremultiply).round().clamp(0.0, 255.0) as u8,
        (b * unpremultiply).round().clamp(0.0, 255.0) as u8,
        a.round().clamp(0.0, 255.0) as u8,
    ]
}

/// 将单个缓存图标归一化到统一可见尺寸；返回是否成功写回。
fn normalize_icon_file(path: &Path) -> bool {
    let Some((width, height, rgba)) = decode_png_rgba(path) else {
        return false;
    };
    let Some((min_x, min_y, max_x, max_y)) =
        alpha_bbox(width, height, &rgba, ICON_ALPHA_THRESHOLD)
    else {
        return false;
    };
    let bbox_w = max_x - min_x + 1;
    let bbox_h = max_y - min_y + 1;
    let longest = bbox_w.max(bbox_h);
    let target_w = ((bbox_w as f64) * (ICON_CONTENT_PX as f64) / (longest as f64))
        .round()
        .max(1.0) as u32;
    let target_h = ((bbox_h as f64) * (ICON_CONTENT_PX as f64) / (longest as f64))
        .round()
        .max(1.0) as u32;
    let offset_x = (ICON_CANVAS_PX - target_w) / 2;
    let offset_y = (ICON_CANVAS_PX - target_h) / 2;
    let mut out = vec![0_u8; (ICON_CANVAS_PX * ICON_CANVAS_PX * 4) as usize];
    let scale_x = target_w as f64 / bbox_w as f64;
    let scale_y = target_h as f64 / bbox_h as f64;
    for dy in 0..target_h {
        for dx in 0..target_w {
            let sx = min_x as f64 + (dx as f64 + 0.5) / scale_x - 0.5;
            let sy = min_y as f64 + (dy as f64 + 0.5) / scale_y - 0.5;
            let pixel = sample_rgba_bilinear(
                &rgba, width, height, min_x, min_y, max_x, max_y, sx, sy,
            );
            let index = (((offset_y + dy) * ICON_CANVAS_PX + offset_x + dx) * 4) as usize;
            out[index..index + 4].copy_from_slice(&pixel);
        }
    }
    let temp_path = path.with_extension("png.tmp");
    let Ok(file) = File::create(&temp_path) else {
        return false;
    };
    let mut encoder = png::Encoder::new(file, ICON_CANVAS_PX, ICON_CANVAS_PX);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    let write_ok = (|| -> Result<(), png::EncodingError> {
        let mut writer = encoder.write_header()?;
        writer.write_image_data(&out)?;
        writer.finish()?;
        Ok(())
    })();
    if write_ok.is_err() {
        let _ = fs::remove_file(&temp_path);
        return false;
    }
    if fs::rename(&temp_path, path).is_err() {
        let _ = fs::remove_file(&temp_path);
        return false;
    }
    true
}

const ICON_CACHE_REVISION: &str = "v3";

fn cache_is_usable(dest: &Path, stamp: SystemTime, audit_png: bool) -> bool {
    let fresh = fs::metadata(dest)
        .ok()
        .and_then(|meta| meta.modified().ok())
        .map(|cached| cached >= stamp)
        .unwrap_or(false);
    fresh && (!audit_png || !png_is_blank(dest))
}

fn generate_icons(dir: &Path, apps: &[PendingApp]) {
    // 缓存版本首次升级时审计一次 PNG 是否空白；通过后写入版本标记，
    // 后续扫描直接信任新鲜缓存，避免每次启动都解码 150+ 张 PNG（约 435ms）。
    let revision_path = dir.join("_cache_revision");
    let audit_png = fs::read_to_string(&revision_path)
        .map(|revision| revision.trim() != ICON_CACHE_REVISION)
        .unwrap_or(true);
    let normalize_marker = dir.join("_icon_normalize_revision");
    let normalize_all = fs::read_to_string(&normalize_marker)
        .map(|revision| revision.trim() != ICON_NORMALIZE_REVISION)
        .unwrap_or(true);
    let mut icns_jobs = Vec::new();
    let mut workspace_jobs = Vec::new();
    let mut regenerated = HashSet::new();
    for app in apps {
        let dest = dir.join(format!("{}.png", app.entry.id));
        if cache_is_usable(&dest, app.stamp, audit_png) {
            continue;
        }
        // 缓存过期，或旧版本缓存了全透明的占位图：删除后重新生成。
        let _ = fs::remove_file(&dest);
        regenerated.insert(dest.clone());
        match &app.icon_source {
            IconSource::Icns(src) => icns_jobs.push((src.clone(), dest)),
            IconSource::Workspace => workspace_jobs.push((PathBuf::from(&app.entry.path), dest)),
        }
    }
    let failed = run_sips_parallel(icns_jobs);
    if !failed.is_empty() {
        let failed_set: HashSet<PathBuf> = failed.into_iter().collect();
        for app in apps {
            let dest = dir.join(format!("{}.png", app.entry.id));
            if failed_set.contains(&dest) {
                workspace_jobs.push((PathBuf::from(&app.entry.path), dest));
            }
        }
    }
    generate_workspace_icons(dir, workspace_jobs);
    let _ = fs::write(&revision_path, ICON_CACHE_REVISION);
    if normalize_all || !regenerated.is_empty() {
        // 新生成图标只处理本次重建项；升级后的首次扫描统一归一化旧缓存并写入版本标记。
        for app in apps {
            let dest = dir.join(format!("{}.png", app.entry.id));
            if normalize_all || regenerated.contains(&dest) {
                let _ = normalize_icon_file(&dest);
            }
        }
        let _ = fs::write(&normalize_marker, ICON_NORMALIZE_REVISION);
    }
}

/// 返回转换失败/输出为空白图的 dest 列表。
fn run_sips_parallel(jobs: Vec<(PathBuf, PathBuf)>) -> Vec<PathBuf> {
    if jobs.is_empty() {
        return Vec::new();
    }
    let queue = &jobs;
    let next = AtomicUsize::new(0);
    let workers = std::thread::available_parallelism()
        .map(|count| count.get())
        .unwrap_or(4)
        .clamp(1, 6)
        .min(queue.len());
    let failed = Mutex::new(Vec::new());
    std::thread::scope(|scope| {
        for _ in 0..workers {
            let queue = queue;
            let next = &next;
            let failed = &failed;
            scope.spawn(move || loop {
                let index = next.fetch_add(1, Ordering::Relaxed);
                if index >= queue.len() {
                    break;
                }
                let (source, dest) = &queue[index];
                if !run_sips(source, dest) {
                    let _ = fs::remove_file(dest);
                    if let Ok(mut list) = failed.lock() {
                        list.push(dest.clone());
                    }
                }
            });
        }
    });
    failed.into_inner().unwrap_or_default()
}

fn run_sips(source: &Path, dest: &Path) -> bool {
    let ok = Command::new("sips")
        .args(["-s", "format", "png", "-Z", ICON_PX])
        .arg(source)
        .arg("--out")
        .arg(dest)
        .output()
        .map(|output| output.status.success())
        .unwrap_or(false);
    ok && !png_is_blank(dest)
}

fn generate_workspace_icons(dir: &Path, jobs: Vec<(PathBuf, PathBuf)>) {
    if jobs.is_empty() {
        return;
    }
    let raw_dir = dir.join("_raw");
    let _ = fs::remove_dir_all(&raw_dir);
    if fs::create_dir_all(&raw_dir).is_err() {
        return;
    }
    let script_path = dir.join("_iconforge.js");
    if fs::write(&script_path, ICONFORGE_JS).is_err() {
        return;
    }

    let mut args: Vec<OsString> = vec![
        "-l".into(),
        "JavaScript".into(),
        script_path.clone().into_os_string(),
        raw_dir.clone().into_os_string(),
    ];
    let mut raw_to_dest = Vec::new();
    for (source, dest) in &jobs {
        let Some(file_name) = dest.file_name() else {
            continue;
        };
        args.push(source.clone().into_os_string());
        args.push(file_name.to_os_string());
        raw_to_dest.push((raw_dir.join(file_name), dest.clone()));
    }

    let _ = Command::new("osascript").args(&args).output();

    let shrink_jobs: Vec<(PathBuf, PathBuf)> = raw_to_dest
        .into_iter()
        .filter(|(raw, _)| raw.is_file())
        .collect();
    for dest in run_sips_parallel(shrink_jobs) {
        let _ = fs::remove_file(dest);
    }
    let _ = fs::remove_dir_all(&raw_dir);
    let _ = fs::remove_file(&script_path);
}

fn read_png_data_url(path: &Path) -> Option<String> {
    let meta = fs::metadata(path).ok()?;
    if meta.len() == 0 || meta.len() > MAX_ICON_BYTES {
        return None;
    }
    let bytes = fs::read(path).ok()?;
    let encoded = base64::engine::general_purpose::STANDARD.encode(bytes);
    Some(format!("data:image/png;base64,{encoded}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn trash_moves_file_to_user_trash_and_rejects_system_paths() {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|value| value.as_nanos())
            .unwrap_or(0);
        let name = format!("unilaunch-trash-probe-{}-{stamp}.app", std::process::id());
        let source = std::env::temp_dir().join(&name);
        fs::write(&source, b"probe").expect("创建废纸篓测试文件");
        let target = LaunchTarget {
            path: source.clone(),
        };

        trash(&target).expect("原生 NSFileManager 应能把测试文件移到废纸篓");
        assert!(!source.exists(), "原路径应已被移走");
        if let Some(home) = dirs::home_dir() {
            // 清理测试产生的废纸篓条目，避免污染用户废纸篓。
            let trashed = home.join(".Trash").join(&name);
            let _ = fs::remove_file(trashed);
        }

        let system = LaunchTarget {
            path: PathBuf::from("/System/Applications/Calculator.app"),
        };
        assert!(trash(&system).is_err(), "系统卷路径必须被拒绝");
    }

    #[test]
    fn png_is_blank_detects_transparent_placeholder_and_accepts_real_icon() {
        let path =
            std::env::temp_dir().join(format!("unilaunch-blank-probe-{}.png", std::process::id()));
        let write = |pixels: &[u8]| {
            let file = File::create(&path).expect("创建测试 PNG");
            let mut encoder = png::Encoder::new(file, 2, 2);
            encoder.set_color(png::ColorType::Rgba);
            encoder.set_depth(png::BitDepth::Eight);
            let mut writer = encoder.write_header().expect("写入 PNG 头");
            writer.write_image_data(pixels).expect("写入 PNG 像素");
        };

        // 2x2 全透明：等价于 Books 的占位 AppIcon.icns 经 sips 转出的空白 PNG。
        write(&[0; 16]);
        assert!(png_is_blank(&path));

        // 只要有一个可见像素就视为有效图标。
        let mut visible = [0_u8; 16];
        visible[3] = 255;
        write(&visible);
        assert!(!png_is_blank(&path));

        let _ = fs::remove_file(&path);
    }

    #[test]
    fn normalize_icon_file_unifies_full_bleed_and_padded_icons() {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|value| value.as_nanos())
            .unwrap_or(0);
        let write_icon = |name: &str, visible: u32| -> PathBuf {
            let path = std::env::temp_dir().join(format!(
                "unilaunch-icon-norm-{}-{stamp}-{name}.png",
                std::process::id()
            ));
            let mut pixels = vec![0_u8; (ICON_CANVAS_PX * ICON_CANVAS_PX * 4) as usize];
            let start = (ICON_CANVAS_PX - visible) / 2;
            for y in start..start + visible {
                for x in start..start + visible {
                    let index = ((y * ICON_CANVAS_PX + x) * 4) as usize;
                    pixels[index..index + 4].copy_from_slice(&[40, 120, 240, 255]);
                }
            }
            let file = File::create(&path).expect("创建图标测试 PNG");
            let mut encoder = png::Encoder::new(file, ICON_CANVAS_PX, ICON_CANVAS_PX);
            encoder.set_color(png::ColorType::Rgba);
            encoder.set_depth(png::BitDepth::Eight);
            let mut writer = encoder.write_header().expect("写入 PNG 头");
            writer.write_image_data(&pixels).expect("写入 PNG 像素");
            path
        };
        let full_bleed = write_icon("full", ICON_CANVAS_PX);
        let padded = write_icon("padded", 160);
        assert!(normalize_icon_file(&full_bleed));
        assert!(normalize_icon_file(&padded));
        let check = |path: &Path| -> (u32, u32, f64, f64) {
            let (w, h, rgba) = decode_png_rgba(path).expect("解码归一化图标");
            let (min_x, min_y, max_x, max_y) =
                alpha_bbox(w, h, &rgba, ICON_ALPHA_THRESHOLD).expect("找到可见内容");
            let bw = max_x - min_x + 1;
            let bh = max_y - min_y + 1;
            let larger = bw.max(bh);
            let center_x = (min_x + max_x) as f64 / 2.0;
            let center_y = (min_y + max_y) as f64 / 2.0;
            (larger, bw.min(bh), center_x, center_y)
        };
        let full_bbox = check(&full_bleed);
        let padded_bbox = check(&padded);
        assert_eq!(full_bbox.0, ICON_CONTENT_PX);
        assert_eq!(padded_bbox.0, ICON_CONTENT_PX);
        assert!((full_bbox.2 - 95.5).abs() <= 0.6);
        assert!((padded_bbox.2 - 95.5).abs() <= 0.6);
        assert!((full_bbox.3 - 95.5).abs() <= 0.6);
        assert!((padded_bbox.3 - 95.5).abs() <= 0.6);
        let _ = fs::remove_file(&full_bleed);
        let _ = fs::remove_file(&padded);
    }
}


#[cfg(test)]
mod localization_tests {
    use super::*;

    #[test]
    fn parses_loctable_names_for_supported_languages() {
        let resources = Path::new("/System/Applications/Calculator.app/Contents/Resources");
        if !resources.exists() {
            return;
        }
        let names = read_localized_names(resources);
        assert_eq!(names.get("zh-CN").map(String::as_str), Some("计算器"));
        assert_eq!(names.get("de").map(String::as_str), Some("Rechner"));
        assert_eq!(names.get("fr").map(String::as_str), Some("Calculatrice"));
        assert!(names.contains_key("en"));
    }

    #[test]
    fn parses_lproj_strings_names() {
        let resources = Path::new("/Applications/Safari.app/Contents/Resources");
        if !resources.exists() {
            return;
        }
        let names = read_localized_names(resources);
        assert!(names
            .get("zh-CN")
            .map(|name| name.contains("Safari"))
            .unwrap_or(false));
        assert!(names.contains_key("de"));
    }

    #[test]
    fn localized_names_disambiguate_duplicate_wechat_titles() {
        let mut pending = Vec::new();
        let mut primary_path = None;
        let mut sip_path = None;
        for path in [PathBuf::from("/Applications/WeChat.app")] {
            if let Some(app) = read_bundle(&path) {
                primary_path = Some(path);
                pending.push(app);
            }
        }
        if let Some(home) = dirs::home_dir() {
            let path = home.join("Applications/WeChat-SIP.app");
            if let Some(app) = read_bundle(&path) {
                sip_path = Some(path);
                pending.push(app);
            }
        }
        if pending.len() < 2 {
            return;
        }
        resolve_localized_name_collisions(&mut pending);
        let primary = pending
            .iter()
            .find(|app| app.entry.name == "WeChat")
            .expect("找到 WeChat.app");
        let sip = pending
            .iter()
            .find(|app| app.entry.name == "WeChat SIP Export")
            .expect("找到 WeChat-SIP.app");
        assert_eq!(
            primary.entry.localized_names.get("zh-CN").map(String::as_str),
            Some("微信")
        );
        assert_eq!(
            sip.entry.localized_names.get("zh-CN").map(String::as_str),
            Some("微信 SIP")
        );
        assert!(!primary.entry.is_system);
        assert!(!sip.entry.is_system);
    }
}
