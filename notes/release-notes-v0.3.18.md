# UniLaunch 0.3.18

点击顶栏/搜索栏周围空白处隐藏界面，并汇总 0.3.16–0.3.17 的本地改进。

## 本次变更

- **搜索栏空白点击隐藏**：顶栏（`header.topbar`）复用启动台空白点击处理；点击搜索栏周围、品牌标签之外的顶部空白区域立即隐藏启动台；搜索框输入、清除按钮、搜索图标/快捷键提示、品牌标签与设置按钮保持原交互，不会误触发隐藏。
- **Dock 图标点击展开界面**：点击隐藏后的 Dock 图标（应用重新激活）始终展开并聚焦全屏启动台；`--autostart` 后台启动最初 2 秒忽略激活，避免开机自启弹出界面。
- **开机自动启动**：设置 →「启动」新增开关，使用 LaunchAgent（`~/Library/LaunchAgents/UniLaunch.plist` + `--autostart`），登录后在后台托盘/手势常驻；支持读取状态、开启/关闭与 9 种语言文案。
- **文件夹弹窗自适应宽度**：9 个应用 3×3、16 个 4×4、25 个 5×5，卡片宽度随列数增长并支持窄屏自动缩放。
- 保留 0.3.15 的首次启动权限弹窗、Apple Development 稳定签名与授权后自动重挂监听。

## 验证

- typecheck 0；Vitest 83/83；Rust 48/48；E2E 131/131
- `npx tauri build` 成功；`.app` 通过 codesign；DMG `UniLaunch_0.3.18_aarch64.dmg`（3,215,281 bytes，SHA-256 `a68228a3faec9e2402f0c9dafd37f69dedd7dfce3a5b8bc82d2deeffd56cf26d`），`hdiutil verify` VALID
