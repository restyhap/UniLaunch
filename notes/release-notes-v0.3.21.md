# UniLaunch 0.3.21

深色模式下磨砂效果优化：明暗两套参数、一个设置界面。

## 改动

- **深色磨砂预设**：浅色保持 `55% / 14% / 30px / 34%`（雾面亮度 / 桌面透出 / 背景模糊 / 磨砂颗粒），深色独立预设 `38% / 20% / 32px / 22%`，减少发灰发白，叠加冷色微光与更深暗角。
- **两套参数、一个设置界面**：自动模式按当前生效主题使用对应预设；手动模式分别保存浅色/深色参数，设置页显示「主题：浅色/深色」并只编辑当前主题那一组，切换主题互不覆盖；关闭自动时把当前有效值写入当前主题字段。
- **旧配置迁移**：原有浅色字段保留；新增 `frostDarkOpacity / frostDarkClarity / frostDarkBlur / frostDarkTexture` 独立校验钳制，旧配置深色缺失时用独立默认值。
- **原生外观同步**：新 Tauri 命令 `set_window_appearance`，强制浅/深色时同步 `NSAppearance`，保证 `NSVisualEffectView` 毛玻璃材质与界面主题一致。
- **i18n**：9 种界面语言新增磨砂主题范围文案。
- 保留 0.3.20 底栏空白点击隐藏、0.3.19 OnlySwitch 非阻塞启动、0.3.18 顶栏/搜索栏空白隐藏、0.3.17 Dock 点击展开与开机自启、0.3.16 文件夹自适应宽度。

## 验证

- typecheck 0；Vitest 84/84；Rust 48/48；E2E 133/133
- `npx tauri build` 成功；codesign、`hdiutil verify` 通过
- DMG `UniLaunch_0.3.21_aarch64.dmg`（3,212,377 bytes，SHA-256 `11377a7214a1fcac02ec287f9ae1ee7d7f7b80840ffc2602af5fb80e1ca6587c`）
