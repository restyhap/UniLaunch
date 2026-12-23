# UniLaunch 0.2.4 验证记录

> 环境：macOS 27.2.1（arm64）、Node v24.24、rustc 1.96、Tauri 2.13.1 / tauri-plugin-global-shortcut 2.4.1 / single-instance 2.5.5。
> 验证原则：只记录真实运行结果；未验证项单独列在末尾。
> 0.2.4 调整：**四指收缩判定调优（20% 阈值、动态极值基准、1.2s 窗口、60ms 手指数抖动容忍）**；**显示/翻页动画提速（整页 0.2s 合成层动画、移除页面图块逐个入场与图标常驻图层、滚轮切页 240ms 节流）**；保留 0.2.3 的自动屏蔽系统手势与退出自动恢复。

## 1. 0.2.4 需求与实现对照

| 用户要求 | 实现 | 状态 |
|---|---|---|
| 本程序运行过程中自动屏蔽系统四指捏合动作 | 启动 / 打开手势开关时自动快照备份 → 两套触控板域写 0 + Dock 门控关闭 → 发送触控板域变更通知 → `NXOpenEventStatus` + `IOConnectSetCFProperties` 写入内核手势属性 `com.apple.trackpad.fourFingerPinchSwipeGesture` / `com.apple.trackpad.fiveFingerPinchSwipeGesture = 0` → `killall Dock`。0.2.2 误把 defaults 键名当内核属性名，0.2.4 改为内核映射属性名。 | **已实测**：0.2.4 启动后偏好 0/0、Dock 门控 0、备份生成；内核属性设置返回 `kr=0x0`。真实物理四指手势需用户再次确认 |
| 本程序退出时自动打开系统四指捏合动作 | `lib.rs` 改用 `Builder::build().run(...)`，在 `tauri::RunEvent::Exit` 调用 `gesture::on_app_exit()`：停止监听，若存在接管备份则按快照恢复两套触控板域、Dock 键与内核手势属性并重启 Dock。覆盖 ⌘Q、应用菜单、托盘退出、`quit_app` 等正常退出路径。 | **已实测**：0.2.4 运行中通过 AppleScript `quit` 退出，进程归零；两套触控板域从 0/0 恢复为 2/2，原本不存在的 Dock 键被删除，`gesture_system_backup.json` 自动删除。再次启动自动恢复为 0/0 并重建备份 |
| 四指显示/左右切换动画有迟钝感 | `.pages-view` 改为 0.2s 纯合成层位移/透明度，取消缩放与长尾；翻页时不再给图块重复 `tile-enter` 逐个入场；文件夹/搜索入场缩短为 0.26s、步进 6ms；移除 50+ 图标常驻 `will-change`；滚轮切页阈值 48→36、节流 420→240ms；图标悬停过渡 0.24→0.18s。 | 代码与 E2E 断言通过（`pages-view` 无 `animate-in`、方向类正确）；真实桌面手感需用户验收 |
| 四指收缩有时激活不到 | 阈值由基准 72% 调为跟踪期最大间距的 80%（20% 收缩即触发）；跟踪期同时记录最大/最小间距极值，落指舒展后回弹不再把基准卡窄；窗口 0.70→1.20s；最短时长 20→12ms；冷却 120→100ms；新增 60ms 内手指数单帧抖动容忍（明确抬指仍立即复位）；张开阈值调为 1.25 使回弹后能正确进入下一次捏合。 | **Rust 16 项手势状态机单测通过**（含新增 20% 触发、峰值基准、单帧丢指抖动、长休/窗口重基准用例）；真实手感需用户验收 |
| 保留 0.2.2 能力 | 四指收缩显示、四指张开暂不隐藏；点击应用打开/切换；点击空白隐藏；每行 4–16、每列 3–12 可调（默认每行 8 个）；自动接管与手动接管/恢复。 | 回归测试全部通过（见 §3） |

## 2. 问题诊断证据

- 0.2.2 启动后 `defaults` 与 System Settings 均显示系统「App / 显示桌面」已关闭，但用户反馈四指收缩仍同时出现两套界面。
- 原因一（已修复）：0.2.2 在内核事件状态接口里使用了 defaults 键名（`TrackpadFourFingerPinchGesture`）而不是内核识别的手势属性名；据外部脚本映射，应为 `com.apple.trackpad.fourFingerPinchSwipeGesture` / `com.apple.trackpad.fiveFingerPinchSwipeGesture`。0.2.4 同时设置正确映射、发送触控板域变更通知并重启 Dock。
- 原因二（已修复）：0.2.2 仅在关闭开关或点击手动恢复时还原系统手势，应用退出不会还原。0.2.4 在 Tauri `RunEvent::Exit` 自动恢复。
- 另观察到本机 LaunchOS（原型应用，PID 651）在运行且 `TrackpadGesture=0`（其选项映射为 Off），窗口隐藏；若用户仍看到另一个启动台，应排查是否由 LaunchOS 或其他手势工具触发（见 §5）。

## 3. 自动化命令与结果（0.2.4 最终代码）

```bash
npm run typecheck        # tsc --noEmit → 0 error
npx vitest run           # 5 files / 46 tests passed
npm run test:e2e         # Playwright-core + Chrome headless → 56 项断言通过
(cd src-tauri && cargo test)   # 33 passed; 0 failed
npx tauri build          # release 构建 + 打包成功（0.2.4）
hdiutil verify src-tauri/target/release/bundle/dmg/UniLaunch_0.2.4_aarch64.dmg   # VALID
```

测试构成：

- Vitest 46：catalog 15、layout 15、pagination 5、settings 8、format 3。
- Rust 33：原有 14 + 四指手势状态机 16（0.2.4 新增 3 项）+ 系统手势冲突/备份 3。
- E2E 56：新增翻页时 `.pages-view .launcher-grid.animate-in` 不存在且 `.dir-next` 生效断言；覆盖布局步进器、空白点击隐藏、点击图块不误触发等。

产物（构建于 2026-12-23）：

| 文件 | 大小 | 校验 |
|---|---|---|
| `src-tauri/target/release/bundle/macos/UniLaunch.app` | 4.16 MiB | arm64；`CFBundleShortVersionString=0.2.4`；`CFBundleIdentifier=com.unilaunch.desktop`；ad-hoc 签名；`NSAccessibilityUsageDescription` 存在 |
| `src-tauri/target/release/bundle/dmg/UniLaunch_0.2.4_aarch64.dmg` | 2.88 MiB | `hdiutil verify` checksum VALID；SHA-256 `cb135badd6719f2958b197ab3fa10c1975d1b2b56ca08d8b3f4154e78ef14f39` |

## 4. 真实桌面核验

### 4.1 自动屏蔽与退出自动恢复（0.2.4 已实测）

- **启动 0.2.4 release 后 5 秒**（PID 32124；复测常驻 PID 32562）：
  - `com.apple.AppleMultitouchTrackpad` 与 `com.apple.driver.AppleBluetoothMultitouch.trackpad`：`TrackpadFourFingerPinchGesture=0`、`TrackpadFiveFingerPinchGesture=0`；
  - `com.apple.dock`：`showDesktopGestureEnabled=0`、`showLaunchpadGestureEnabled=0`；
  - 生成 `gesture_system_backup.json`；TCC `kTCCServiceAccessibility|com.unilaunch.desktop|2`；窗口 `is_on_screen=True`。
- **正常退出恢复**：`osascript -e 'tell application id "com.unilaunch.desktop" to quit'` → 进程数 0；两套触控板域恢复为 `2 / 2`；`showDesktopGestureEnabled` / `showLaunchpadGestureEnabled` 键均不存在（删除回原状）；备份文件删除，仅剩 `state.json`。
- **再次启动**：两套触控板域再次自动变 `0 / 0`、Dock 门控 `0`、重建备份，证明接管与退出恢复可重复。
- **内核接口**：`/tmp/nx_set` 探测 `NXOpenEventStatus` 返回有效 handle（如 7171），`IOConnectSetCFProperties` 设置映射属性返回 `kr=0x0 (0)`。
- **仍未由自动化验证**：真实物理四指捏合此刻是否只显示 UniLaunch（原始触点无法脚本合成）；需用户亲手验收。

### 4.2 手势识别与监听（0.2.0 实测延续）

- `dlopen` 私有 `MultitouchSupport.framework` 成功；调试构建持续收到真实原始帧 12,000+ 帧（只输出帧数/触点数/方向，不含坐标）。
- 0.2.4 状态机 16 项单测通过：20% 收缩触发、跟踪期峰值/谷值动态基准、60ms 内 3 指单帧抖动保留进度、1.2s 长等待后重基准、回弹反向与冷却、平移/旋转/15% 抖动不触发等。
- `PinchOut` 仍在 `dispatch_gesture` 被忽略（`ENABLE_PINCH_OUT_HIDE=false`）。
- 未授权时启动自动触发一次授权提示；设置抽屉显示授权状态与重新检测。

### 4.2.1 动画与翻页（0.2.4）

- `.pages-view`：0.2s `cubic-bezier(0.16,1,0.3,1)` 位移 18px + 透明度 0.45→1，仅使用 `transform`/`opacity` 合成层，不再有 `scale` 与 0.34s 长尾。
- 翻页时 `LauncherGrid animateIn={false}`：不再对每页 48 个图块逐个播放 0.48s `tile-enter` 与最多 336ms 延迟；E2E 第 56 项断言验证翻到第 2 页后 `.pages-view .launcher-grid.animate-in` 数量为 0 且 `.dir-next` 存在。
- 文件夹/搜索入场缩短为 0.26s + 6ms 步进（`--i` 上限 12）；移除 `.tile-icon-wrap` 的常驻 `will-change`；图标悬停过渡 0.18s；滚轮切页阈值 36、节流 240ms。
- 真实桌面上的翻页/唤起主观流畅度与四指命中率需用户实际体验确认（原始触控板手势无法脚本合成）。

### 4.3 点击应用 / 空白隐藏（0.2.2 延续）

- `open -a Calculator` → `open -a TextEdit` → `open Calculator.app` 实测前台依次切换。
- E2E：点击 `.stage` 空白触发 `unilaunch:preview-hide`（+1），点击图块不触发。

### 4.4 布局（0.2.2 延续）

- 自动 8 列；1440×900 下 8×6；手动 10/12 列、8 行及 2056×1215 下 12×8 均通过单测/E2E；图标自动缩小（≥36px）。

## 5. 未验证项与已知限制

- **仍需用户亲手验收**：① 0.2.4 四指收缩的命中率/响应速度与是否只唤出 UniLaunch；② 翻页与界面显示动画是否已不再迟钝；③ 四指张开应无动作（系统显示桌面已屏蔽）；④ 若仍出现第二个启动台，请确认是否由 LaunchOS 或其他手势应用触发（本机 LaunchOS 在运行；可退出 LaunchOS 或在它的设置中关闭触控板手势后重测）；⑤ 真实 Tauri 窗口空白点击手感；⑥ 应用内「恢复系统默认」按钮；⑦ 8 列 / 8 行以上真实大窗口观感。
- **应用必须保持运行**：退出后四指手势不响应；本版本无登录自启动，重启电脑后需重新打开。
- **退出路径限制**：正常退出（⌘Q、菜单、托盘、quit_app）会自动恢复；强制结束进程（`kill -9`）或崩溃无法执行退出钩子，此时备份保留、系统手势维持接管状态，下次正常启动并退出或手动恢复可还原。若卸载前未正常退出，请在「系统设置 → 触控板 → 更多手势」手动重新打开系统手势。
- **自动接管副作用**：启用/退出会写偏好并重启 Dock（短暂闪烁）；若备份被删除且应用不再运行，系统默认手势可能保持关闭，可手动在系统设置开启。
- **私有框架 / TCC**：依赖私有 `MultitouchSupport.framework` 与 `NXOpenEventStatus`，不可上架 Mac App Store；ad-hoc 重建后辅助功能授权可能需重新授予（本次最终构建后实测 TCC 仍为 2）；macOS 27.3+「设备控制与数据访问」面板未实测。
- **其他平台**：手势为 macOS 专属；Windows/Linux 未真机验证；托盘/菜单逐项点击、外接 Magic Trackpad、睡眠唤醒重启、全屏/多桌面空间、DMG 挂载坐标、Developer ID 签名与公证未逐项实测。
