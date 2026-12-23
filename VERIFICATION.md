# UniLaunch 0.2.5 验证记录

> 环境：macOS 27.2.1（arm64）、Node v24.24、rustc 1.96、Tauri 2.13.1 / tauri-plugin-global-shortcut 2.4.1 / single-instance 2.5.5。
> 验证原则：只记录真实运行结果；未验证项单独列在末尾。
> 0.2.5 调整：**应用不足一页改为顶部对齐**；**右键新增删除应用（确认后移到废纸篓，系统应用禁用）**；**重做动画：整页所有应用同步进出（280ms 入场 / 200ms 离场，旧页+新页同时在场）、网格整体同步入场、220ms 柔和回弹悬停放大**；同时保留 0.2.4 的四指判定优化与 0.2.3 的自动屏蔽/退出恢复。

## 1. 0.2.5 需求与实现对照

| 用户要求 | 实现 | 状态 |
|---|---|---|
| 本程序运行过程中自动屏蔽系统四指捏合动作 | 启动 / 打开手势开关时自动快照备份 → 两套触控板域写 0 + Dock 门控关闭 → 发送触控板域变更通知 → `NXOpenEventStatus` + `IOConnectSetCFProperties` 写入内核手势属性 `com.apple.trackpad.fourFingerPinchSwipeGesture` / `com.apple.trackpad.fiveFingerPinchSwipeGesture = 0` → `killall Dock`。0.2.2 误把 defaults 键名当内核属性名，0.2.5 改为内核映射属性名。 | **已实测**：0.2.5 启动后偏好 0/0、Dock 门控 0、备份生成；内核属性设置返回 `kr=0x0`。真实物理四指手势需用户再次确认 |
| 本程序退出时自动打开系统四指捏合动作 | `lib.rs` 改用 `Builder::build().run(...)`，在 `tauri::RunEvent::Exit` 调用 `gesture::on_app_exit()`：停止监听，若存在接管备份则按快照恢复两套触控板域、Dock 键与内核手势属性并重启 Dock。覆盖 ⌘Q、应用菜单、托盘退出、`quit_app` 等正常退出路径。 | **已实测**：0.2.5 运行中通过 AppleScript `quit` 退出，进程归零；两套触控板域从 0/0 恢复为 2/2，原本不存在的 Dock 键被删除，`gesture_system_backup.json` 自动删除。再次启动自动恢复为 0/0 并重建备份 |
| 应用不足一页不要居中，应从上到下显示 | `.pages-layer` 改为 `align-items: flex-start`，`.launcher-grid` 的 `align-content: center → start`，保持水平居中但按行从顶部向下排列；`.pages-layer` 作为翻页层不再与 `.pages-view` 嵌套动画。 | E2E 断言计算样式 `layer=flow-start`/`grid=start` 通过；真实窗口截图确认应用从顶栏下方开始排列 |
| 右键缺少删除应用选项 | 右键菜单新增「删除应用…」（危险样式）；系统内置应用显示禁用项「系统内置应用不可删除」。确认弹窗 `DeleteDialog`（`role=alertdialog`，默认聚焦「取消」，说明可移入废纸篓恢复）。后端 `trash_app` 仅接受扫描 id，`Catalog::trash` 拒绝 `is_system`，macOS 调用原生 `NSFileManager.trashItemAtURL` 移入用户废纸篓；Windows 使用 PowerShell VisualBasic SendToRecycleBin，Linux 使用 `gio trash`。删除成功后前端移除条目并清理重命名/隐藏/排序/使用记录。 | E2E 验证系统应用禁用、确认弹窗文案/默认焦点、确认后图块移除与提示/设置清理；Rust 2 项删除测试通过（真实临时文件移入废纸篓并清理、系统路径/系统应用/未知 id 拒绝） |
| 翻页动画应整页所有应用同步显示/隐藏，悬停放大平滑 | 翻页保留离开页：`.pages-layer.is-active` 280ms 滑入（translateX 40px + scale .985→1 + opacity 0→1），`.pages-layer.is-leaving` 200ms 滑出，旧页/新页应用各自整层同步；`LauncherGrid animateIn` 改为整网格 280ms 同步入场（无逐项延迟）；悬停 `.tile-icon-wrap` 220ms `cubic-bezier(0.34,1.36,0.64,1)` 柔和回弹 `translateY(-5px) scale(1.075)`，离场 180ms ease-out，按压 110ms；仅在 `(hover:hover) and (pointer:fine)` 生效；保留 `prefers-reduced-motion` 降级；滚轮切页节流 240ms。参考 Apple HIG Motion、Material 3 motion、Modern Web Guidance 的 physics-based-easing / natural-interactions / dialog 指南。 | E2E 验证翻页时同时存在 `.pages-layer.is-leaving` 与 `.pages-layer.is-active.dir-next`、活动层动画为 `page-enter-next` 且所有 tile-slot `animationName=none`（整层统一动画、无逐项延迟）、悬停 transform 非 none 且时长 0.22s；真实手感待用户验收 |
| 四指收缩有时激活不到 | 阈值由基准 72% 调为跟踪期最大间距的 80%（20% 收缩即触发）；跟踪期同时记录最大/最小间距极值，落指舒展后回弹不再把基准卡窄；窗口 0.70→1.20s；最短时长 20→12ms；冷却 120→100ms；新增 60ms 内手指数单帧抖动容忍（明确抬指仍立即复位）；张开阈值调为 1.25 使回弹后能正确进入下一次捏合。 | **Rust 16 项手势状态机单测通过**（含新增 20% 触发、峰值基准、单帧丢指抖动、长休/窗口重基准用例）；真实手感需用户验收 |
| 保留 0.2.2 能力 | 四指收缩显示、四指张开暂不隐藏；点击应用打开/切换；点击空白隐藏；每行 4–16、每列 3–12 可调（默认每行 8 个）；自动接管与手动接管/恢复。 | 回归测试全部通过（见 §3） |

## 2. 问题诊断证据

- 0.2.2 启动后 `defaults` 与 System Settings 均显示系统「App / 显示桌面」已关闭，但用户反馈四指收缩仍同时出现两套界面。
- 原因一（已修复）：0.2.2 在内核事件状态接口里使用了 defaults 键名（`TrackpadFourFingerPinchGesture`）而不是内核识别的手势属性名；据外部脚本映射，应为 `com.apple.trackpad.fourFingerPinchSwipeGesture` / `com.apple.trackpad.fiveFingerPinchSwipeGesture`。0.2.5 同时设置正确映射、发送触控板域变更通知并重启 Dock。
- 原因二（已修复）：0.2.2 仅在关闭开关或点击手动恢复时还原系统手势，应用退出不会还原。0.2.5 在 Tauri `RunEvent::Exit` 自动恢复。
- 另观察到本机 LaunchOS（原型应用，PID 651）在运行且 `TrackpadGesture=0`（其选项映射为 Off），窗口隐藏；若用户仍看到另一个启动台，应排查是否由 LaunchOS 或其他手势工具触发（见 §5）。

## 3. 自动化命令与结果（0.2.5 最终代码）

```bash
npm run typecheck        # tsc --noEmit → 0 error
npx vitest run           # 5 files / 46 tests passed
npm run test:e2e         # Playwright-core + Chrome headless → 63 项断言通过
(cd src-tauri && cargo test)   # 35 passed; 0 failed
npx tauri build          # release 构建 + 打包成功（0.2.5）
hdiutil verify src-tauri/target/release/bundle/dmg/UniLaunch_0.2.5_aarch64.dmg   # VALID
```

测试构成：

- Vitest 46：catalog 15、layout 15、pagination 5、settings 8、format 3。
- Rust 35：原有 14 + 四指手势状态机 16 + 系统手势冲突/备份 3 + 删除安全校验 2（macOS 原生废纸篓移动与系统路径拒绝；Catalog 未知/系统应用拒绝）。
- E2E 63：新增顶部对齐、悬停 220ms 放大、翻页旧页+新页同步在场与无逐项延迟、系统应用删除禁用、删除确认默认取消/确认后移除与设置清理；覆盖既有搜索、文件夹、重命名、隐藏撤销、拖放、设置持久化、空白隐藏等。

产物（构建于 2026-12-23）：

| 文件 | 大小 | 校验 |
|---|---|---|
| `src-tauri/target/release/bundle/macos/UniLaunch.app` | 4.16 MiB | arm64；`CFBundleShortVersionString=0.2.5`；`CFBundleIdentifier=com.unilaunch.desktop`；ad-hoc 签名；`NSAccessibilityUsageDescription` 存在 |
| `src-tauri/target/release/bundle/dmg/UniLaunch_0.2.5_aarch64.dmg` | 2.89 MiB | `hdiutil verify` checksum VALID；SHA-256 `9d27fcddf7cd734175acb2d5dbde4938e57a791bf7b75fe87677db2e6a4d5b3f` |

## 4. 真实桌面核验

### 4.1 自动屏蔽与退出自动恢复（0.2.5 已实测）

- **启动 0.2.5 release 后 5 秒**（PID 88430；前序 0.2.4 复测 PID 32562）：
  - `com.apple.AppleMultitouchTrackpad` 与 `com.apple.driver.AppleBluetoothMultitouch.trackpad`：`TrackpadFourFingerPinchGesture=0`、`TrackpadFiveFingerPinchGesture=0`；
  - `com.apple.dock`：`showDesktopGestureEnabled=0`、`showLaunchpadGestureEnabled=0`；
  - 生成 `gesture_system_backup.json`；TCC `kTCCServiceAccessibility|com.unilaunch.desktop|2`；窗口 `is_on_screen=True`。
- **正常退出恢复**：`osascript -e 'tell application id "com.unilaunch.desktop" to quit'` → 进程数 0；两套触控板域恢复为 `2 / 2`；`showDesktopGestureEnabled` / `showLaunchpadGestureEnabled` 键均不存在（删除回原状）；备份文件删除，仅剩 `state.json`。
- **再次启动**：两套触控板域再次自动变 `0 / 0`、Dock 门控 `0`、重建备份，证明接管与退出恢复可重复。
- **内核接口**：`/tmp/nx_set` 探测 `NXOpenEventStatus` 返回有效 handle（如 7171），`IOConnectSetCFProperties` 设置映射属性返回 `kr=0x0 (0)`。
- **仍未由自动化验证**：真实物理四指捏合此刻是否只显示 UniLaunch（原始触点无法脚本合成）；需用户亲手验收。

### 4.2 手势识别与监听（0.2.0 实测延续）

- `dlopen` 私有 `MultitouchSupport.framework` 成功；调试构建持续收到真实原始帧 12,000+ 帧（只输出帧数/触点数/方向，不含坐标）。
- 0.2.5 状态机 16 项单测通过：20% 收缩触发、跟踪期峰值/谷值动态基准、60ms 内 3 指单帧抖动保留进度、1.2s 长等待后重基准、回弹反向与冷却、平移/旋转/15% 抖动不触发等。
- `PinchOut` 仍在 `dispatch_gesture` 被忽略（`ENABLE_PINCH_OUT_HIDE=false`）。
- 未授权时启动自动触发一次授权提示；设置抽屉显示授权状态与重新检测。

### 4.2.1 动画、顶部对齐与删除（0.2.5）

- **顶部对齐**：真实窗口截图（1366×807 缩略）确认应用网格从顶栏下方开始按行向下排列，未再垂直居中；E2E 断言 `.pages-layer` 计算 `align-items` 为 `flow-start`、`.launcher-grid` `align-content` 为 `start`。
- **同步翻页**：翻页时 React 保留旧页作为 `.pages-layer.is-leaving`（200ms 滑出），新页 `.pages-layer.is-active.dir-next`（280ms 滑入）；所有图块位于整层动画内且无独立 animation，避免逐项延迟。E2E 验证 2 个层同时存在、活动层 `animationName` 含 `page-enter-next`、所有 `.tile-slot` `animationName=none`。
- **网格同步入场**：`.launcher-grid.animate-in` 由逐项 `tile-enter` 改为整容器 `grid-enter 280ms var(--ease-out)`；`.tile-slot` 不再有 `--i` 延迟动画。滚轮切页阈值 36、节流 240ms。
- **悬停放大**：`@media (hover:hover) and (pointer:fine)` 下 `.tile:hover .tile-icon-wrap` 以 220ms `cubic-bezier(0.34,1.36,0.64,1)` 过渡到 `translateY(-5px) scale(1.075)`，离场 180ms ease-out，按压缩放 110ms；E2E 悬停后读取到 transform 非 none、transitionDuration 含 `0.22s`。`prefers-reduced-motion` 下全局降至 0.001ms 且无位移/缩放。
- **删除应用**：右键普通应用显示「删除应用…」，点击弹出 `alertdialog` 确认框（默认聚焦「取消」）；确认后 Tauri 调用 `trash_app`，浏览器演示模式在本地移除示例应用并清理设置。系统内置应用菜单项禁用。Rust 单测验证 `NSFileManager.trashItemAtURL` 实际把临时文件移入用户废纸篓并清理，且 `/System/...` 路径、`is_system` 应用和未知 id 会被拒绝。
- **设计参考**：Apple HIG Motion（动效克制、连续性、尊重减少动态）、Material 3 Motion（easing/duration、退出通常短于入场）、Modern Web Guidance `physics-based-easing`（`linear()`/物理缓动用于 transform）、`natural-interactions`（hover/press/focus 分层反馈、hover 仅限精确指针）、`dialog`（阻塞式确认、初始焦点、Esc 关闭）。只采用其中与本地 CSS/React 兼容的原则，未逐字照搬外部实现。
- **未自动验证**：真实桌面上的主观动画顺畅度（尤其整页同步进出与 220ms hover 回弹）与真实点击删除后的系统废纸篓界面需用户亲手体验确认（删除底层单测已通过）。

### 4.3 点击应用 / 空白隐藏（0.2.2 延续）

- `open -a Calculator` → `open -a TextEdit` → `open Calculator.app` 实测前台依次切换。
- E2E：点击 `.stage` 空白触发 `unilaunch:preview-hide`（+1），点击图块不触发。

### 4.4 布局（0.2.2 延续）

- 自动 8 列；1440×900 下 8×6；手动 10/12 列、8 行及 2056×1215 下 12×8 均通过单测/E2E；图标自动缩小（≥36px）。

## 5. 未验证项与已知限制

- **仍需用户亲手验收**：① 0.2.5 顶部对齐、整页应用同步进出与 220ms 悬停放大/回弹的主观手感；② 在真实 Tauri 窗口右键删除一个非系统应用后，确认它出现在废纸篓且可从废纸篓恢复（自动化已验证底层 NSFileManager 与浏览器预览流程，但未在真实窗口点删用户应用）；③ 四指收缩的命中率/响应速度与是否只唤出 UniLaunch；④ 四指张开应无动作（系统显示桌面已屏蔽）；⑤ 若仍出现第二个启动台，请确认是否由 LaunchOS 或其他手势应用触发；⑥ 真实 Tauri 窗口空白点击手感；⑦ 应用内「恢复系统默认」按钮；⑧ 8 列 / 8 行以上真实大窗口观感。
- **应用必须保持运行**：退出后四指手势不响应；本版本无登录自启动，重启电脑后需重新打开。
- **退出路径限制**：正常退出（⌘Q、菜单、托盘、quit_app）会自动恢复；强制结束进程（`kill -9`）或崩溃无法执行退出钩子，此时备份保留、系统手势维持接管状态，下次正常启动并退出或手动恢复可还原。若卸载前未正常退出，请在「系统设置 → 触控板 → 更多手势」手动重新打开系统手势。
- **自动接管副作用**：启用/退出会写偏好并重启 Dock（短暂闪烁）；若备份被删除且应用不再运行，系统默认手势可能保持关闭，可手动在系统设置开启。
- **私有框架 / TCC**：依赖私有 `MultitouchSupport.framework` 与 `NXOpenEventStatus`，不可上架 Mac App Store；ad-hoc 重建后辅助功能授权可能需重新授予（本次最终构建后实测 TCC 仍为 2）；macOS 27.3+「设备控制与数据访问」面板未实测。
- **其他平台**：手势为 macOS 专属；Windows/Linux 未真机验证；托盘/菜单逐项点击、外接 Magic Trackpad、睡眠唤醒重启、全屏/多桌面空间、DMG 挂载坐标、Developer ID 签名与公证未逐项实测。
