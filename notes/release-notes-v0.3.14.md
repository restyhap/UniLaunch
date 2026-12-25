# UniLaunch 0.3.14

修复系统更新后四指手势无法激活，并稳定 macOS 辅助功能授权。

## 原因

此前每次构建都用 ad-hoc 签名，macOS TCC 记录绑定旧构建的 cdhash。安装 0.3.13 后当前构建 cdhash 与系统「辅助功能」中已允许记录不一致，`AXIsProcessTrusted` 为 false，四指监听无法激活界面。

## 修复

- 改用本机已安装的 Apple Development 证书（`tauri.conf.json` 的 `bundle.macOS.signingIdentity` 填证书 SHA-1）签名；稳定的 designated requirement 让后续升级复用同一条辅助功能授权，不再每次替换都失效。
- 权限从「未授予 → 已授予」后自动重新注册触控板监听器（`gesture/macos.rs` 增加权限同步状态机与 2 项单测）；未授权期间前端每 2 秒轻量查询状态，授权后无需重启应用。
- 说明：本次从 ad-hoc 切到 Apple Development 签名仍需在「系统设置 → 隐私与安全性 → 辅助功能」移除旧条目并重新添加当前 `/Applications/UniLaunch.app` 一次；之后同证书构建升级无需重复授权。未使用 Developer ID、未公证。

## 验证

- typecheck 0；Vitest 78/78；Rust 48/48；E2E 126/126
- `npx tauri build` 成功；`codesign --verify --deep --strict` 通过；DMG `UniLaunch_0.3.14_aarch64.dmg`（3,165,403 bytes，SHA-256 `c05d126267a60f7cf5296b1b916506d415d0fcc1146cdc39b1ef4bf21e424a5f`），`hdiutil verify` VALID
- 签名身份读回 Apple Development；designated requirement 稳定（含 identifier 与证书 CN/TeamIdentifier）
