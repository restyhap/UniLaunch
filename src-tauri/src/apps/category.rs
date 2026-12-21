use crate::apps::model::Category;

/// macOS `LSApplicationCategoryType` → UniLaunch 类别。
/// `/System/Applications/Utilities` 下的系统应用即使没有类别字段也归入 Utilities。
pub fn from_apple(raw: Option<&str>, path_is_utilities: bool) -> Category {
    if path_is_utilities {
        return Category::Utilities;
    }
    let value = raw.unwrap_or("").to_ascii_lowercase();
    if value.contains("games") || value.ends_with(".game") {
        Category::Games
    } else if value.contains("developer") {
        Category::Developer
    } else if ["graphics", "photography", "video", "music", "entertainment"]
        .iter()
        .any(|key| value.contains(key))
    {
        Category::Media
    } else if ["social", "news"].iter().any(|key| value.contains(key)) {
        Category::Social
    } else if [
        "productivity",
        "business",
        "finance",
        "education",
        "reference",
        "medical",
        "word-processing",
        "spreadsheet",
        "presentation",
    ]
    .iter()
    .any(|key| value.contains(key))
    {
        Category::Productivity
    } else if value.contains("utilit") {
        Category::Utilities
    } else {
        Category::Other
    }
}

/// Linux `.desktop` 的 `Categories=a;b;c;` → UniLaunch 类别。
#[cfg(any(target_os = "linux", test))]
pub fn from_linux(categories: &[String]) -> Category {
    let has = |needle: &str| {
        categories
            .iter()
            .any(|item| item.eq_ignore_ascii_case(needle))
    };
    if has("Game") {
        Category::Games
    } else if has("Development") || has("IDE") {
        Category::Developer
    } else if has("AudioVideo") || has("Graphics") || has("Photography") || has("Audio") {
        Category::Media
    } else if has("Network") || has("Chat") || has("InstantMessaging") {
        Category::Social
    } else if has("Office") || has("Education") || has("Finance") || has("Science") {
        Category::Productivity
    } else if has("Utility") || has("System") || has("Settings") {
        Category::Utilities
    } else {
        Category::Other
    }
}

/// Windows 开始菜单快捷方式没有统一类别字段，做保守的名称启发式。
#[cfg(any(target_os = "windows", test))]
pub fn from_windows_name(name: &str) -> Category {
    let lower = name.to_ascii_lowercase();
    let contains_any = |keys: &[&str]| keys.iter().any(|key| lower.contains(key));
    if contains_any(&[
        "game",
        "steam",
        "epic games",
        "xbox",
        "riot",
        "minecraft",
        "原神",
    ]) {
        Category::Games
    } else if contains_any(&[
        "visual studio",
        "code",
        "git",
        "terminal",
        "powershell",
        "python",
        "docker",
        "postman",
        "android studio",
        "intellij",
        "pycharm",
        "node",
        "dev",
    ]) {
        Category::Developer
    } else if contains_any(&[
        "media", "video", "music", "photo", "player", "vlc", "spotify", "obs",
    ]) {
        Category::Media
    } else if contains_any(&["chat", "teams", "discord", "slack", "wechat", "qq", "mail"]) {
        Category::Social
    } else if contains_any(&[
        "word",
        "excel",
        "powerpoint",
        "office",
        "notes",
        "todo",
        "pdf",
    ]) {
        Category::Productivity
    } else if contains_any(&["utility", "tool", "control", "setting", "explorer"]) {
        Category::Utilities
    } else {
        Category::Other
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn apple_categories_map_to_expected_buckets() {
        assert_eq!(
            from_apple(Some("public.app-category.games"), false),
            Category::Games
        );
        assert_eq!(
            from_apple(Some("public.app-category.developer-tools"), false),
            Category::Developer
        );
        assert_eq!(
            from_apple(Some("public.app-category.video"), false),
            Category::Media
        );
        assert_eq!(
            from_apple(Some("public.app-category.productivity"), false),
            Category::Productivity
        );
        assert_eq!(
            from_apple(Some("public.app-category.utilities"), false),
            Category::Utilities
        );
        assert_eq!(
            from_apple(Some("public.app-category.finance"), false),
            Category::Productivity
        );
        assert_eq!(from_apple(Some(""), false), Category::Other);
        assert_eq!(from_apple(None, false), Category::Other);
    }

    #[test]
    fn utilities_path_wins_over_missing_plist_category() {
        assert_eq!(from_apple(None, true), Category::Utilities);
    }

    #[test]
    fn linux_categories_follow_priority_order() {
        let cats = |items: &[&str]| items.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert_eq!(from_linux(&cats(&["Development", "Game"])), Category::Games);
        assert_eq!(
            from_linux(&cats(&["Development", "Utility"])),
            Category::Developer
        );
        assert_eq!(
            from_linux(&cats(&["Network", "AudioVideo"])),
            Category::Media
        );
        assert_eq!(from_linux(&cats(&["Network", "Chat"])), Category::Social);
        assert_eq!(from_linux(&cats(&["Office"])), Category::Productivity);
        assert_eq!(from_linux(&cats(&["Utility"])), Category::Utilities);
        assert_eq!(from_linux(&cats(&[])), Category::Other);
    }

    #[test]
    fn windows_heuristic_is_never_panicking_on_unicode() {
        assert_eq!(from_windows_name("Visual Studio Code"), Category::Developer);
        assert_eq!(from_windows_name("Steam"), Category::Games);
        assert_eq!(from_windows_name("微信"), Category::Other);
    }
}
