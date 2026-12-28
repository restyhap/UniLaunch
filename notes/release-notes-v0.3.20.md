# UniLaunch 0.3.20

修复底栏 / Dock 高度空白区域点击不隐藏界面。

## 原因与修复

- **原因**：底栏 `.footer` 之前设置 `pointer-events: none`，且没有绑定空白点击处理；点击底栏/Dock 高度区域的空白只会穿透到 `.app` 根节点，不会触发 `dismissLauncher()`。
- **修复**：底栏改为可接收 `pointerdown` 并复用 `handleStagePointerDown`；点击底栏空白（含 Dock 高度区域）立即隐藏界面；分页圆点/按钮等交互元素通过 `.pager` 与 button 排除列表保持原行为，不会被误隐藏。
- 保留 0.3.19 OnlySwitch 非阻塞启动、0.3.18 顶栏/搜索栏空白隐藏、0.3.17 Dock 点击展开与开机自启、0.3.16 文件夹自适应宽度。

## 验证

- typecheck 0；Vitest 83/83；Rust 48/48；E2E 132/132
- `npx tauri build` 成功；codesign、`hdiutil verify` 通过
- DMG `UniLaunch_0.3.20_aarch64.dmg`（3,211,943 bytes，SHA-256 `05fa218f0e343d685a1d65955176cefc2f361d5eab55e0e80bdead354ded81c8`）
