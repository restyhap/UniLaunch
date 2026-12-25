# UniLaunch 0.3.10

修复“搜索框聚焦时首次点击应用只聚焦、不启动”。

## 本次变更

- **根因**：搜索框默认自动聚焦；应用图块是 `tabIndex=0` 的可聚焦元素，鼠标左键 mousedown 会把焦点从搜索框迁到图块。在部分 WebKit 路径下这次焦点迁移会吞掉首次点击（或让用户看到只聚焦到应用、第二次才启动）。
- **修复**：
  - 图块左键 `mousedown` 阻止默认焦点迁移（`onMouseDown` preventDefault），鼠标点击不再把焦点从搜索框抢到图块；
  - 应用启动继续由 `pointerup` 直接完成（不依赖 click 合成或焦点变化），即使搜索框保持聚焦、窗口刚获得焦点或 WebKit 未补发 click，也能一次点击启动；
  - 搜索框默认聚焦保留，方便直接打字/中文输入；键盘方向键、Tab、Enter、⌘K 等焦点行为不变。
- **验证**：新增 E2E：聚焦搜索框后单击日历图块，一次点击即启动（usage=1）且 `document.activeElement` 仍为搜索框；总 E2E **120/120**。
- 保留 0.3.9 系统授权入口/0.3.8 完整签名/0.3.7 图标统一与启动反馈等全部能力。

## 验证

- `npm run typecheck`：0 error
- Vitest：77/77
- Rust：43/43
- E2E：120/120
- `npx tauri build` 成功；完整 `.app` 与 DMG 内 `.app` 均通过 `codesign --verify --deep --strict`；DMG `UniLaunch_0.3.10_aarch64.dmg`（3,092,713 bytes，SHA-256 `77ed83222d7d4b38402a40e48d17f3d2241febde449519ca695f881c3c32ae27`），`hdiutil verify` VALID。

> 安装包为本机 arm64 构建 + 完整 .app ad-hoc 签名，未做 Developer ID 公证。
