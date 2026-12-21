//! 纯函数解析 `.desktop` 文件（Linux 桌面条目）。
//! 即使在 macOS 上也被单元测试编译，保证解析规则可回归。

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DesktopEntry {
    pub desktop_id: String,
    pub name: String,
    pub exec: Vec<String>,
    pub icon_name: Option<String>,
    pub categories: Vec<String>,
    pub terminal: bool,
}

/// 把 `Exec=` 行切成参数，遵循单/双引号与双引号内反斜杠转义。
pub fn split_exec(raw: &str) -> Vec<String> {
    let mut args = Vec::new();
    let mut current = String::new();
    let mut in_single = false;
    let mut in_double = false;
    let mut started = false;
    let mut chars = raw.chars();
    while let Some(ch) = chars.next() {
        match ch {
            '\\' if in_double => {
                if let Some(next) = chars.next() {
                    current.push(next);
                    started = true;
                }
            }
            '\'' if !in_double => {
                in_single = !in_single;
                started = true;
            }
            '"' if !in_single => {
                in_double = !in_double;
                started = true;
            }
            ch if ch.is_whitespace() && !in_single && !in_double => {
                if started {
                    args.push(std::mem::take(&mut current));
                    started = false;
                }
            }
            ch => {
                current.push(ch);
                started = true;
            }
        }
    }
    if started {
        args.push(current);
    }
    args
}

/// 去掉 freedesktop 字段码（`%f`、`%U` 等），保留 `%%` 为字面 `%`。
/// 返回 `None` 表示整个参数都是可丢弃的字段码。
pub fn strip_field_codes(arg: &str) -> Option<String> {
    let mut out = String::new();
    let mut chars = arg.chars();
    while let Some(ch) = chars.next() {
        if ch != '%' {
            out.push(ch);
            continue;
        }
        match chars.next() {
            Some('%') => out.push('%'),
            Some(code) if "fFuUdDnNickvm".contains(code) => {}
            Some(other) => {
                out.push('%');
                out.push(other);
            }
            None => out.push('%'),
        }
    }
    if out.is_empty() {
        None
    } else {
        Some(out)
    }
}

/// 只读取 `[Desktop Entry]` 段；任何必要条件不满足就返回 `None`。
pub fn parse_desktop_entry(content: &str, desktop_id: &str) -> Option<DesktopEntry> {
    let mut in_entry = false;
    let mut fields: std::collections::HashMap<String, String> = std::collections::HashMap::new();
    for line in content.lines() {
        let line = line.trim();
        if line.starts_with('[') {
            in_entry = line == "[Desktop Entry]";
            continue;
        }
        if !in_entry || line.starts_with('#') {
            continue;
        }
        if let Some((k, v)) = line.split_once('=') {
            let key = k.trim();
            // 仅采用无 locale 后缀的基础键，避免中文翻译名覆盖稳定英文名。
            if !key.contains('[') {
                fields
                    .entry(key.to_string())
                    .or_insert_with(|| v.trim().to_string());
            }
        }
    }
    if fields
        .get("Type")
        .map(String::as_str)
        .unwrap_or("Application")
        != "Application"
    {
        return None;
    }
    if matches!(fields.get("Hidden").map(String::as_str), Some("true"))
        || matches!(fields.get("NoDisplay").map(String::as_str), Some("true"))
    {
        return None;
    }
    let name = fields.get("Name")?.trim().to_string();
    if name.is_empty() {
        return None;
    }
    let raw_exec = fields.get("Exec")?;
    let exec: Vec<String> = split_exec(raw_exec)
        .into_iter()
        .filter_map(|arg| strip_field_codes(&arg))
        .collect();
    if exec.is_empty() || exec[0].trim().is_empty() {
        return None;
    }
    let icon_name = fields.get("Icon").filter(|s| !s.is_empty()).cloned();
    let categories = fields
        .get("Categories")
        .map(|raw| {
            raw.split(';')
                .map(|item| item.trim().to_string())
                .filter(|item| !item.is_empty())
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let terminal = matches!(fields.get("Terminal").map(String::as_str), Some("true"));
    Some(DesktopEntry {
        desktop_id: desktop_id.to_string(),
        name,
        exec,
        icon_name,
        categories,
        terminal,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = "[Desktop Entry]\nType=Application\nName=Firefox\nName[zh_CN]=火狐\nComment=Web Browser\nExec=firefox %u\nIcon=firefox\nCategories=Network;WebBrowser;\nTerminal=false\n";

    #[test]
    fn parses_basic_entry_and_ignores_translations() {
        let entry = parse_desktop_entry(SAMPLE, "firefox").expect("should parse");
        assert_eq!(entry.name, "Firefox");
        assert_eq!(entry.exec, vec!["firefox"]);
        assert_eq!(entry.icon_name.as_deref(), Some("firefox"));
        assert_eq!(entry.categories, vec!["Network", "WebBrowser"]);
        assert!(!entry.terminal);
    }

    #[test]
    fn skips_hidden_nodisplay_and_non_application_types() {
        let hidden = SAMPLE.replace("Terminal=false", "Hidden=true");
        assert!(parse_desktop_entry(&hidden, "x").is_none());
        let nodisplay = SAMPLE.replace("Terminal=false", "NoDisplay=true");
        assert!(parse_desktop_entry(&nodisplay, "x").is_none());
        let link = SAMPLE.replace("Type=Application", "Type=Link");
        assert!(parse_desktop_entry(&link, "x").is_none());
        let no_exec = SAMPLE.replace("Exec=firefox %u", "Exec=");
        assert!(parse_desktop_entry(&no_exec, "x").is_none());
    }

    #[test]
    fn handles_quoted_exec_and_field_codes() {
        let raw = SAMPLE.replace(
            "Exec=firefox %u",
            "Exec=\"/opt/My App/bin/run\" --profile=\"%f\" --new-window 100%% %U",
        );
        let entry = parse_desktop_entry(&raw, "myapp").expect("should parse");
        assert_eq!(
            entry.exec,
            vec!["/opt/My App/bin/run", "--profile=", "--new-window", "100%"]
        );
        assert_eq!(split_exec("a 'b c' \"d e\""), vec!["a", "b c", "d e"]);
        assert_eq!(split_exec("a\\ b"), vec!["a\\", "b"]);
    }

    #[test]
    fn terminal_flag_is_kept() {
        let raw = SAMPLE.replace("Terminal=false", "Terminal=true");
        let entry = parse_desktop_entry(&raw, "htop").expect("should parse");
        assert!(entry.terminal);
    }
}
