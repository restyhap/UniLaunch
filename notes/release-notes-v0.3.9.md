# UniLaunch 0.3.9

系统授权入口修复：不再残留系统弹窗。

## 本次变更

- **移除会残留的 AX 系统提示弹窗**：macOS 27 的 `universalAccessAuthWarn` 弹窗在点击「打开系统设置」后可能长期不消失。UniLaunch 不再调用 `AXIsProcessTrustedWithOptions` 触发该弹窗：
  - 应用启动时只显示可关闭的提示 Toast，不再自动弹系统授权框；
  - 设置中点击「授权辅助功能」时，先检查权限，未授权则先将启动台降为普通窗口层级并直接打开「隐私与安全性 → 设备控制与数据访问 / 辅助功能」面板；
  - 所有打开系统设置的入口均有 1300ms 防重入锁，避免重复触发。
- 保留 0.3.8 的完整 `.app` ad-hoc 签名（`codesign --verify --deep --strict` 通过、Info.plist 与 icon.icns 已封装）与启动时 LaunchServices 重新注册。
- 保留 0.3.7 图标统一、点击可靠性、启动反馈，0.3.6 悬停与拖动光标，0.3.5 默认质感参数，0.3.2 刘海安全区等全部能力。

## 验证

- `npm run typecheck`：0 error
- Vitest：77/77
- Rust：43/43
- E2E：119/119
- `npx tauri build` 成功；完整 `.app` 与 DMG 内 `.app` 均通过 `codesign --verify --deep --strict`；DMG `UniLaunch_0.3.9_aarch64.dmg`（3,093,011 bytes，SHA-256 `c2ad8f1a01cc7fc0405cd52af9679e843494c776801b5992a28c9e0756fdbad0`），`hdiutil verify` VALID。

> 安装包为本机 arm64 构建 + 完整 .app ad-hoc 签名，未做 Developer ID 公证。旧版 ad-hoc 控制项可在系统设置删除后，通过「+」选择 Applications 里的新版 UniLaunch.app（签名完整，图标可正常显示）。
