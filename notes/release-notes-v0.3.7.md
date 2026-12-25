# UniLaunch 0.3.7

图标统一、点击可靠性与启动反馈优化。

## 本次变更

- **应用图标统一标准**：
  - 所有图标缓存统一为 192×192 透明画布，检测 alpha > 16 的可见主体包围盒，按最长边缩放到 160px（约 83.3%）并居中；采用 alpha 预乘双线性采样，避免缩放产生黑边/半透明毛刺。
  - 解决 Phone（电话）全画布 192px 与 Passwords（密码）自带约 160px 内边距导致的大小差异；对过小、偏移或超出的图标同时放大/缩小/回中。
  - 新增 `_icon_normalize_revision=v1` 缓存标记：升级后首次扫描统一归一化旧缓存，之后只处理新生成/过期图标，不拖慢日常扫描；新增 Rust 单测验证全画布与带内边距图标归一化后可见尺寸一致。
- **点击应用偶发失效修复**：
  - 根因一：pointerdown 时立即 `setPointerCapture`，普通点击在部分 WebKit 路径下 release 后未补发 click 或 click 落点丢失；现延迟到移动超过 5px、确认进入拖动后才采集格位并捕获指针。
  - 根因二：点击激活依赖合成 `click`；现由 window 捕获阶段 pointerup 在同一图块上直接触发普通左键点击（包括不可拖动/搜索结果的图块），并拦截补发 click 防重复；Cmd/Ctrl 多选继续走 click，避免与 Mac Ctrl+点击右键菜单冲突；右键/拖动/Esc 逻辑保持不变。
  - 保留 macOS `acceptFirstMouse`，未激活窗口第一次点击仍直达应用；`launchBusyRef` 防重复启动。
- **点击应用后的启动反馈**：
  - 点击即播放一次性 `launch-feedback` 动画（约 170ms：轻微下压 → 弹起并扩散光晕），替换原来 0.55s 无限脉冲。
  - 分析建议后采用更优并行方案：**应用打开与反馈同时启动**，只等待反馈动画达到最短可见时长后再关闭启动台（淡出 100ms），避免“先等动画再开程序”带来额外延迟；启动失败则不隐藏并显示错误提示；`prefers-reduced-motion` 下跳过等待。
- 保留 0.3.6 悬停 130ms/110ms 与拖动才显示抓取手型、0.3.5 默认磨砂质感、0.3.2 刘海安全区等全部能力。

## 验证

- `npm run typecheck`：0 error
- Vitest：77/77
- Rust：43/43（新增图标归一化单测）
- E2E：119/119（新增 pointerup 无 click 兜底启动、启动反馈动画 170ms 断言）
- `npx tauri build` 成功；DMG `UniLaunch_0.3.7_aarch64.dmg`（3,112,506 bytes，SHA-256 `508650da73766606934e61fb5a98cdad5e3b33233f42241b861210629462c748`），`hdiutil verify` VALID；两平台 Release 资产校验。

> 安装包为本机 arm64 构建 + ad-hoc 签名，未做 Developer ID 公证；首次打开如被 Gatekeeper 拦截，请在“系统设置 → 隐私与安全性”允许或右键选择“打开”。
