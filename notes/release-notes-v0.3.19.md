# UniLaunch 0.3.19

修复首次启动带 quarantine 的新应用时界面卡死。

## 原因与修复

- **原因**：`launch_app` 是同步 Tauri 命令，在 macOS 主线程执行 `Command::new("open").arg(path).output()` 并等待退出；OnlySwitch 经 Homebrew Cask 安装带有 `com.apple.quarantine`，首次打开会触发 LaunchServices/Gatekeeper 校验，`open` 可能阻塞数秒，导致主线程无法处理 WebView/IPC/动画，表现为界面直接卡死；同时 `usage` 未写入也印证 `launchApp` IPC 尚未返回。
- **修复**：macOS `apps::launch` 改为非阻塞 `spawn()` 拉起 `open` 并后台线程 `wait()` 回收，不等待打开完成；`launch_app` / `reveal_app` / `trash_app` 改为 async 命令并经 `spawn_blocking` 在后台线程执行阻塞系统调用，避免冻结主线程。
- 保留 0.3.18 顶栏/搜索栏空白点击隐藏、0.3.17 Dock 点击展开与开机自动启动、0.3.16 文件夹自适应方阵宽度、0.3.15 权限弹窗与稳定签名。

## 验证

- typecheck 0；Vitest 83/83；Rust 48/48；E2E 131/131
- `npx tauri build` 成功；codesign、`hdiutil verify` 通过
- DMG `UniLaunch_0.3.19_aarch64.dmg`（3,211,310 bytes，SHA-256 `dcf8c4e1c0851b85fcb6e5c8d979c2ae1b75b6d44dcd0581af05281f662a36c2`）
