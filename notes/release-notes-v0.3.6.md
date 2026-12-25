# UniLaunch 0.3.6

应用图标悬停动画与鼠标指针体验优化。

## 本次变更

- **悬停动画即时切换**：
  - 悬停热区扩大为整个 `.tile-slot` 应用格，指针进入格子即开始动画；
  - 动画时长从 220ms 回弹曲线调整为 **进入 130ms / 离开 110ms ease-out**，快速划过多个应用时旧图标及时收回、新图标及时放大；
  - 拖动过程中禁用其它格子的悬停动画，避免让位预览与悬停缩放互相干扰。
- **手型光标只在拖动时出现**：
  - 参考 LaunchOS 的 hover / cursor 状态处理：悬停与按下前保持普通箭头（取消原 `.tile.is-draggable { cursor: grab }`）；
  - 仅当拖动超过 5px 阈值、根节点进入 `is-dragging-item` 后，应用格、其他应用与界面空白处统一显示 `grabbing` 抓取手型；松手或 Esc 取消后恢复普通箭头。
- 保留默认质感参数、刘海安全区、首次点击启动修复、9 种界面语言、应用名本地化、拖拽/文件夹/分页等全部能力。

## 验证

- `npm run typecheck`：0 error
- Vitest：77/77
- Rust：42/42
- E2E：117/117（新增悬停 130ms 时长与普通箭头断言、两个应用间悬停即时切换断言、拖动开始才出现 grabbing 断言、取消拖动恢复箭头断言）
- `npx tauri build` 成功；DMG `UniLaunch_0.3.6_aarch64.dmg`（3,104,615 bytes，SHA-256 `b8a04a3edda6861e152e331ace15f2445705b1ee566f3f2b5357ba9c587e0d8d`），`hdiutil verify` VALID；两平台 Release 资产回读校验。

> 安装包为本机 arm64 构建 + ad-hoc 签名，未做 Developer ID 公证；首次打开如被 Gatekeeper 拦截，请在“系统设置 → 隐私与安全性”允许或右键选择“打开”。
