# UniLaunch 0.3.2

刘海屏安全区适配修复。

## 本次变更

- 顶栏与搜索框适配 MacBook 刘海/菜单栏安全区：
  - Rust `runtime_info` 通过 `NSScreen.safeAreaInsets` 读取屏幕顶部安全区高度（本机刘海屏为 38pt），随 `safeTop` 下发前端。
  - 顶栏总高度与顶部内边距都加上 `safeTop`，搜索框、品牌胶囊与设置按钮整体移到刘海下方，搜索框上下完整可见。
  - 网格布局 `computeLayout` 同步扣减 `safeTop`，避免新增的顶栏高度挤压首屏应用网格或导致底部溢出。
  - 非刘海屏 `safeTop=0`，布局与 0.3.1 保持一致。
- 默认壁纸质感参数保持截图确认值：背景模糊 20px、磨砂颗粒 30%、雾面亮度 51%、桌面透出 20%；默认壁纸仍为透明磨砂且位于第 1 位，四套壁纸共用同一组参数面板。

## 验证

- `npm run typecheck`：0 error
- Vitest：77/77
- Rust：42/42
- E2E：114/114
- `npx tauri build` 成功，DMG `UniLaunch_0.3.2_aarch64.dmg`（3,103,644 bytes，SHA-256 `58a64eb34a7ad5115fe48f553acecca7faf82e73cabf980de57c8b9c3240864f`），`hdiutil verify` VALID。
- 真机（本机 2056×1329、刘海安全区 38pt）验证：顶栏高度 122px，搜索框完整位于刘海下方；两平台发布资产均下载回读 SHA-256 一致。

> 安装包为本机 arm64 构建 + ad-hoc 签名，未做 Developer ID 公证；首次打开如被 Gatekeeper 拦截，请在“系统设置 → 隐私与安全性”允许或右键选择“打开”。
