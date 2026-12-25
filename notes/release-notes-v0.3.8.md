# UniLaunch 0.3.8

系统权限提示显示层级与安装包签名修复。

## 本次变更

- **系统权限提示不再被启动台遮挡**：
  - 点击“授权辅助功能 / 打开系统设置 / 打开触控板设置”时，原生窗口先降为普通层级并后置，让「设备控制与数据访问 / 辅助功能」授权弹窗与 System Settings 显示在启动台之上，而不是藏在全屏启动台后面。
  - 返回 UniLaunch（窗口获得焦点、热键或手势唤出）时自动恢复全屏层级与位置；打开系统设置的按钮增加 1300ms 防连点锁，避免重复触发“一直在打开”的弹窗/图标跳动。
- **安装包正确签名与 LaunchServices 注册**：
  - Tauri macOS bundle 使用 `signingIdentity: "-"` 对整个 `.app` 做 ad-hoc 签名（关闭 hardenedRuntime）：Info.plist、icon.icns 与二进制被 CodeResources 正确封装，`codesign --verify --deep --strict` 通过，签名 Identifier 稳定为 `com.unilaunch.desktop`；此前仅二进制 linker-signed、`Info.plist=not bound` 且 `codesign --verify` 失败，容易让系统隐私面板/应用选择器识别或图标缓存异常。
  - 应用启动时通过 LaunchServices `lsregister -f` 刷新当前 `/Applications/UniLaunch.app` 注册，修复多次挂载 DMG / 旧缓存导致“添加控制”选择器找不到 UniLaunch 图标的问题。
- **旧版本控制项说明**：ad-hoc 签名每次构建的代码哈希不同，系统隐私列表可能保留旧版 UniLaunch 记录；在系统设置删除旧记录后，通过“+”选择 Applications 中签名完整的新版 UniLaunch.app 即可。要长期保持跨版本授权不失效仍需 Developer ID 签名与公证。
- 保留 0.3.7 图标统一、点击启动修复与 170ms 启动反馈，0.3.5 默认质感参数，0.3.2 刘海安全区等全部能力。

## 验证

- `npm run typecheck`：0 error
- Vitest：77/77
- Rust：43/43
- E2E：119/119
- `npx tauri build` 成功；`codesign --verify --deep --strict UniLaunch.app` 通过（Sealed Resources 包含 icon.icns）；DMG `UniLaunch_0.3.8_aarch64.dmg`（3,093,115 bytes，SHA-256 `be333b4ea413fc2bfd359925a2bad15a368371348609ec8b7573e17aab5e2793`），`hdiutil verify` VALID；DMG 内 .app 同样通过 codesign 校验；两平台 Release 资产校验。

> 本安装包为本机 arm64 构建 + 完整 .app ad-hoc 签名，未做 Developer ID 公证；首次打开如被 Gatekeeper 拦截，请在“系统设置 → 隐私与安全性”允许或右键选择“打开”。
