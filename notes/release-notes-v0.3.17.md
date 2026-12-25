# UniLaunch 0.3.17

Dock 图标点击展开启动台与开机自动启动设置。

## 本次变更

- **点击 Dock 图标展开界面**：macOS 应用重新激活/点击 Dock 图标（Reopen）时始终显示并聚焦启动台，不再把可见窗口收起。
- **开机自动启动**：设置 →「启动」新增「开机自动启动」开关，接入系统登录项/LaunchAgent（按当前安装的 `/Applications/UniLaunch.app` 注册），可直接在应用内开启/关闭并即时读回状态；登录启动使用 `--autostart` 在后台托盘/手势常驻，不主动弹出全屏界面。
- 新增 `autostart_enabled` / `set_autostart_enabled` 后端命令与 9 种语言文案。
- 保留 0.3.16 文件夹弹窗按成员数自适应方阵宽度（3×3 / 4×4 / 5×5）与 0.3.15 权限弹窗。

## 验证

- typecheck 0；Vitest 83/83；Rust 48/48；E2E 129/129
- 实机：设置中开启/关闭开机自动启动生成/移除 LaunchAgent；隐藏窗口后点击 Dock 图标重新展开界面
- `npx tauri build` 成功；codesign 通过；DMG `UniLaunch_0.3.17_aarch64.dmg`（3,213,998 bytes，SHA-256 `8d0434bb08f9be7666036089a9ed42e505d637d476087f4e1c2e2dfa75c4c839`），`hdiutil verify` VALID
