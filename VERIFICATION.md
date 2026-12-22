# UniLaunch 0.2.1 验证记录

> 环境：macOS 27.2.1（arm64）、Node v24.24、rustc 1.96、Tauri 2.13.1 / tauri-plugin-global-shortcut 2.4.1 / single-instance 2.5.5。
> 验证原则：只记录真实运行结果；未验证项单独列在末尾。
> 0.2.1 重点修复：系统默认四指手势（系统「App」/「显示桌面」）抢占 UniLaunch；首次启动未授权引导不足。

## 1. 问题诊断（用户反馈：「四指收缩和打开都有默认动作，现在显示不到咱们的应用」）

在用户反馈后检查本机状态，得到三项叠加原因：

1. **UniLaunch 没有在运行**：`pgrep -fl 'unilaunch|UniLaunch'` 无结果；`~/Library/Application Support/com.unilaunch.desktop/state.json` 最后修改时间为 2026-12-22 20:29（终端验收时），之后未再启动过。
2. **辅助功能权限未授予**：`/Library/Application Support/com.apple.TCC/TCC.db` 中 `kTCCServiceAccessibility|com.unilaunch.desktop|0`（auth_value=0 即关闭）。
3. **系统默认四指手势仍开启并会抢占**：`defaults read com.apple.AppleMultitouchTrackpad` 显示 `TrackpadFourFingerPinchGesture = 2`、`TrackpadFiveFingerPinchGesture = 2`（蓝牙触控板域同样为 2）；系统 `TrackpadExtension.appex` 的本地化字符串确认 macOS 27 中文界面中「捏拢拇指和其他三指 → App」「张开拇指和其他三指 → 显示桌面」。`MultitouchSupport` 原始监听是只读的，不能消费系统手势，所以即使 UniLaunch 运行并获授权，若不关闭系统默认手势，系统仍会先执行「App / 显示桌面」。

## 2. 0.2.1 对应改动

- 启动时若手势开关开启且未授权：Toast 提示，并自动调用一次 `AXIsProcessTrustedWithOptions(prompt=true)` 触发系统辅助功能授权提示（`NSAccessibilityUsageDescription` 已合并进 `Info.plist`）。
- `GestureStatus` 新增 `systemConflicts` / `takeoverActive`；启动时检测到冲突会 Toast 提示「去接管」，设置 → 触控板手势显示黄色警告卡片。
- 新增 Rust 模块 `src-tauri/src/gesture/system_gestures.rs` 与命令：
  - `takeover_system_gestures`：把涉及键的原始值快照到 `<app_config_dir>/gesture_system_backup.json`（不存在则记录 None）→ 写入 `com.apple.AppleMultitouchTrackpad` 与 `com.apple.driver.AppleBluetoothMultitouch.trackpad` 的 `TrackpadFourFingerPinchGesture=0`、`TrackpadFiveFingerPinchGesture=0` → 写入 `com.apple.dock` 的 `showLaunchpadGestureEnabled=false`、`showDesktopGestureEnabled=false` → 通过 `NXOpenEventStatus` / `IOConnectSetCFProperties` 立即更新内核事件状态驱动 → `killall Dock`。任一步骤写入失败则回滚已写内容。
  - `restore_system_gestures`：按快照写回原始值（原本不存在的键执行 `defaults delete`），恢复内核属性并重启 Dock，成功删除备份文件。
  - 关闭「四指捏合手势」开关时（`set_gesture_enabled(false)`）若存在接管备份会自动恢复系统默认手势；启动时若配置为关闭且备份存在也会恢复。
  - `open_trackpad_settings`：打开「系统设置 → 触控板」页面，供用户手动关闭系统手势。
- C 桥接新增 `ul_gesture_set_system_property(key, value)`（IOKit `IOConnectSetCFProperties` + 私有 `NXOpenEventStatus`，参考 MIT 项目 Glide 的 `SystemGestureManager.swift`，已写入 `THIRD_PARTY_NOTICES.md`）。
- 设置冲突卡片按钮：「关闭系统默认并接管四指手势 / 重新接管」「打开触控板设置」「恢复系统默认」；接管生效后显示「已接管四指手势：系统的 App / 显示桌面默认手势已关闭」与「恢复系统默认」。

## 3. 自动化命令与本次结果

```bash
npm run typecheck        # tsc --noEmit → 0 error
npm test                 # Vitest 5 files / 41 tests passed
npm run test:e2e         # Playwright-core + 本机 Chrome headless → 49 项断言通过
npm run build            # vite build → dist JS ≈291 KB（gzip 90 KB）、CSS ≈37 KB
(cd src-tauri && cargo test)   # 30 passed; 0 failed
npx tauri build          # release 构建 + 打包成功（0.2.1）
hdiutil verify src-tauri/target/release/bundle/dmg/UniLaunch_0.2.1_aarch64.dmg   # VALID
```

Rust 30 项单测构成：原有 14 项（类别映射 4、desktop 解析 4、model 2、state 4）+ 四指手势状态机 13 项 + 系统手势冲突/备份 3 项（defaults 输出解析、冲突标签构建、备份文件读写与版本校验）。

产物（构建于 2026-12-23）：

| 文件 | 大小 | 校验 |
|---|---|---|
| `src-tauri/target/release/bundle/macos/UniLaunch.app` | 4.16 MiB | arm64；`CFBundleShortVersionString=0.2.1`；`CFBundleIdentifier=com.unilaunch.desktop`；ad-hoc 签名；`Info.plist` 含 `NSAccessibilityUsageDescription` |
| `src-tauri/target/release/bundle/dmg/UniLaunch_0.2.1_aarch64.dmg` | 2.88 MiB | `hdiutil verify` checksum VALID；SHA-256 `b98c311b1acf5246ae0425f28722693375f90e555ee2641e5e68d7f3924ebb5b` |

## 4. 真实桌面核验（累计）

### 4.1 0.1.0 既有项（已实测）

- 真实扫描 **155 个应用**、**155 个 192×192 图标缓存**；网格 8 列 × 8 行 / 2 页（第 2 页含 29 个应用的「实用工具」文件夹）。
- 点击 Calculator：进程拉起、UniLaunch 窗口 `is_on_screen=false`、`state.json` 使用计数 +1。
- 桌面级 `Option+Space` 唤回窗口；单实例 `open -na` 两次进程数为 1。
- 设置抽屉「当前生效：⌥ Space」；深色主题切换即时生效。

### 4.2 0.2.0 手势链路（已实测）

- `dlopen` 私有 `MultitouchSupport.framework` 成功；调试构建 `ul_gesture_start -> code=0, devices=1`。
- 调试构建带 `UNILAUNCH_GESTURE_DEBUG=1` 实测持续收到真实原始帧 12,000+ 帧（1/2 指状态）；仅输出帧数/触点数/方向，不含触点坐标。
- 四指状态机 13 项单测通过。
- release 设置页在未授权时显示「尚未授予辅助功能权限」与「授权辅助功能 / 打开系统设置 / 重新检测」；用辅助功能点击开关两次，状态在「已关闭 ↔ 尚未授予」切换，`state.json` 的 `gestureEnabled` 同步写入。
- 锁定屏幕前，0.2.0 release 的 `Info.plist` 已确认合并 `NSAccessibilityUsageDescription`。

### 4.3 0.2.1 新增核验

- 本机 `NXOpenEventStatus` 在加载 CoreGraphics 后可解析，调用返回非零 `io_connect_t` handle（探测程序 `/tmp/nx_handle`：`open_fn=0x…`、`handle=7171`），说明私有内核状态接口在本机可用（实际 takeover 写入仍走 Glide 同款 best-effort + defaults + Dock 重启兜底）。
- `defaults read com.apple.AppleMultitouchTrackpad TrackpadFourFingerPinchGesture` = 2、`TrackpadFiveFingerPinchGesture` = 2，`showDesktopGestureEnabled` 在 Dock 域不存在——与冲突检测/快照逻辑一致（不存在键恢复时删除）。
- 0.2.1 的 Rust 侧 30/30 单测、前端 41/41、E2E 49/49、typecheck、`npx tauri build`、`hdiutil verify` 全部通过（见 §3）。
- **未实际点击验证**：诊断期间 macOS 屏幕锁定（`CGSSessionScreenIsLocked=Yes`），CUA 无法驱动 UI，因此没有用脚本真实点击「关闭系统默认并接管四指手势 / 恢复系统默认」来改写本机系统偏好；接管/恢复的结果需用户在解锁后点击并观察冲突卡片消失、系统「App / 显示桌面」不再触发来验收。若接管后仍有冲突，卡片会保留「重新接管」并提供「打开触控板设置」手动关闭路径。

## 5. 未验证项与已知限制

- **仍需用户本机验收**：① 授予辅助功能权限（当前 TCC 为 `com.unilaunch.desktop` auth_value=0）；② 点击接管后四指收缩显示、张开隐藏的实际手感；③ 恢复系统默认后系统「App / 显示桌面」是否恢复。
- **应用必须保持运行**：UniLaunch 退出后四指手势不会触发；本版本不含登录时自动启动，重启电脑后需重新打开应用。
- **接管是系统级修改**：只应在用户点击按钮时执行；若卸载前未恢复且备份被删，系统默认四指手势会保持关闭，需要在「系统设置 → 触控板 → 更多手势」或重新安装应用后恢复。若 macOS 未来版本更改偏好键名，冲突检测/接管可能失效，可手动关闭系统手势。
- **物理手势无法自动化**：原始 `MultitouchSupport` 触点不能用脚本合成；外接 Magic Trackpad、睡眠唤醒自动重启、全屏/多桌面空间切换未实测；阈值（收缩 ≤72% / 张开 ≥138% / 700ms）为初始值，需按真实手感微调（`pinch.rs` 的 `PinchConfig::default()`）。
- **私有框架/TCC 风险**：依赖私有 `MultitouchSupport.framework`，不可上架 Mac App Store；macOS 升级可能变更接口；ad-hoc 重建/替换 `.app` 后辅助功能授权可能需要重新授予；macOS 27.3+ 的「设备控制与数据访问」新面板未实测。
- **Windows / Linux**：手势为 macOS 专属，非 macOS 为占位实现；扫描/启动逻辑仍未在 Windows/Linux 真机验证；Windows 应用图标回退为字母块。
- **托盘菜单项点击、macOS 应用菜单项点击、DMG 挂载后的图标坐标**未逐项实测；`hdiutil verify` 通过，Tauri 默认模板含 `Applications` 链接。
- **签名/公证**：ad-hoc，仅适合本机；对外分发需 Developer ID + notarization。
- 未实现：Launchpad 数据库导入、系统 Dock 集成、自动更新、付费/试用授权；未包含任何破解或绕过第三方授权的内容。
