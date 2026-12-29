# UniLaunch 0.3.22

修复「跟随系统」主题在运行期间不跟随系统外观切换的问题。

## 改动

- **根因**：0.3.21 的原生外观同步把 `system` 解析后的 `light/dark` 传给 `set_window_appearance`；窗口在深色环境启动后被强制为 `NSAppearanceNameDarkAqua`，系统切回浅色时 `prefers-color-scheme` 无法更新，界面一直停留深色。
- **修复**：`set_window_appearance` 现在接受 `system/light/dark`；只有显式浅/深色才强制 `NSAppearanceNameAqua/DarkAqua`，`system` 时清除窗口外观覆盖，交还系统决定；前端改传原始 `settings.theme`，切回跟随系统后重新读取系统深浅色。
- 保留 0.3.21 深色磨砂独立参数与 0.3.20 底栏空白点击隐藏。

## 验证

- typecheck 0；Vitest 84/84；Rust 49/49；E2E 133/133
- `npx tauri build` 成功；codesign、`hdiutil verify` 通过；已本地安装 `/Applications/UniLaunch.app` 0.3.22 并确认浅色系统下以白天模式显示
- DMG `UniLaunch_0.3.22_aarch64.dmg`（3,207,929 bytes，SHA-256 `9e3f08f14a501bdb7d734e73e909ad100611cc79504f577543534c9a2576cdd7`）
