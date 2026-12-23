# UniLaunch 0.2.3 验证记录

> 环境：macOS 27.2.1（arm64）、Node v24.24、rustc 1.96、Tauri 2.13.1 / tauri-plugin-global-shortcut 2.4.1 / single-instance 2.5.5。
> 验证原则：只记录真实运行结果；未验证项单独列在末尾。
> 0.2.3 调整：**运行期间自动屏蔽系统四指捏合手势（补齐内核事件状态真实属性名）**；**正常退出应用时自动恢复系统默认四指手势**；设置文案同步说明退出自动恢复。

## 1. 0.2.3 需求与实现对照

| 用户要求 | 实现 | 状态 |
|---|---|---|
| 本程序运行过程中自动屏蔽系统四指捏合动作 | 启动 / 打开手势开关时自动快照备份 → 两套触控板域写 0 + Dock 门控关闭 → 发送触控板域变更通知 → `NXOpenEventStatus` + `IOConnectSetCFProperties` 写入内核手势属性 `com.apple.trackpad.fourFingerPinchSwipeGesture` / `com.apple.trackpad.fiveFingerPinchSwipeGesture = 0` → `killall Dock`。0.2.2 误把 defaults 键名当内核属性名，0.2.3 改为内核映射属性名。 | **已实测**：0.2.3 启动后偏好 0/0、Dock 门控 0、备份生成；内核属性设置返回 `kr=0x0`。真实物理四指手势需用户再次确认 |
| 本程序退出时自动打开系统四指捏合动作 | `lib.rs` 改用 `Builder::build().run(...)`，在 `tauri::RunEvent::Exit` 调用 `gesture::on_app_exit()`：停止监听，若存在接管备份则按快照恢复两套触控板域、Dock 键与内核手势属性并重启 Dock。覆盖 ⌘Q、应用菜单、托盘退出、`quit_app` 等正常退出路径。 | **已实测**：0.2.3 运行中通过 AppleScript `quit` 退出，进程归零；两套触控板域从 0/0 恢复为 2/2，原本不存在的 Dock 键被删除，`gesture_system_backup.json` 自动删除。再次启动自动恢复为 0/0 并重建备份 |
| 保留 0.2.2 能力 | 四指收缩显示、四指张开暂不隐藏；点击应用打开/切换；点击空白隐藏；每行 4–16、每列 3–12 可调（默认每行 8 个）；自动接管与手动接管/恢复。 | 回归测试全部通过（见 §3） |

## 2. 问题诊断证据

- 0.2.2 启动后 `defaults` 与 System Settings 均显示系统「App / 显示桌面」已关闭，但用户反馈四指收缩仍同时出现两套界面。
- 原因一（已修复）：0.2.2 在内核事件状态接口里使用了 defaults 键名（`TrackpadFourFingerPinchGesture`）而不是内核识别的手势属性名；据外部脚本映射，应为 `com.apple.trackpad.fourFingerPinchSwipeGesture` / `com.apple.trackpad.fiveFingerPinchSwipeGesture`。0.2.3 同时设置正确映射、发送触控板域变更通知并重启 Dock。
- 原因二（已修复）：0.2.2 仅在关闭开关或点击手动恢复时还原系统手势，应用退出不会还原。0.2.3 在 Tauri `RunEvent::Exit` 自动恢复。
- 另观察到本机 LaunchOS（原型应用，PID 651）在运行且 `TrackpadGesture=0`（其选项映射为 Off），窗口隐藏；若用户仍看到另一个启动台，应排查是否由 LaunchOS 或其他手势工具触发（见 §5）。

## 3. 自动化命令与结果（0.2.3 最终代码）

```bash
npm run typecheck        # tsc --noEmit → 0 error
npx vitest run           # 5 files / 46 tests passed
npm run test:e2e         # Playwright-core + Chrome headless → 55 项断言通过
(cd src-tauri && cargo test)   # 30 passed; 0 failed
npx tauri build          # release 构建 + 打包成功（0.2.3）
hdiutil verify src-tauri/target/release/bundle/dmg/UniLaunch_0.2.3_aarch64.dmg   # VALID
```

测试构成：

- Vitest 46：catalog 15、layout 15、pagination 5、settings 8、format 3。
- Rust 30：原有 14 + 四指手势状态机 13 + 系统手势冲突/备份 3。
- E2E 55：布局步进器、空白点击隐藏预览事件、点击图块不误触发等。

产物（构建于 2026-12-23）：

| 文件 | 大小 | 校验 |
|---|---|---|
| `src-tauri/target/release/bundle/macos/UniLaunch.app` | 4.16 MiB | arm64；`CFBundleShortVersionString=0.2.3`；`CFBundleIdentifier=com.unilaunch.desktop`；ad-hoc 签名；`NSAccessibilityUsageDescription` 存在 |
| `src-tauri/target/release/bundle/dmg/UniLaunch_0.2.3_aarch64.dmg` | 2.88 MiB | `hdiutil verify` checksum VALID；SHA-256 `ecd46b04062cd27c6ebcaa8c3b048f361b57a4f26e43f2a337f08f51e3fae9bd` |

## 4. 真实桌面核验

### 4.1 自动屏蔽与退出自动恢复（0.2.3 已实测）

- **启动 0.2.3 release 后 5 秒**（PID 95306 / 最终常驻 PID 95864）：
  - `com.apple.AppleMultitouchTrackpad` 与 `com.apple.driver.AppleBluetoothMultitouch.trackpad`：`TrackpadFourFingerPinchGesture=0`、`TrackpadFiveFingerPinchGesture=0`；
  - `com.apple.dock`：`showDesktopGestureEnabled=0`、`showLaunchpadGestureEnabled=0`；
  - 生成 `gesture_system_backup.json`；TCC `kTCCServiceAccessibility|com.unilaunch.desktop|2`；窗口 `is_on_screen=True`。
- **正常退出恢复**：`osascript -e 'tell application id "com.unilaunch.desktop" to quit'` → 进程数 0；两套触控板域恢复为 `2 / 2`；`showDesktopGestureEnabled` / `showLaunchpadGestureEnabled` 键均不存在（删除回原状）；备份文件删除，仅剩 `state.json`。
- **再次启动**：两套触控板域再次自动变 `0 / 0`、Dock 门控 `0`、重建备份，证明接管与退出恢复可重复。
- **内核接口**：`/tmp/nx_set` 探测 `NXOpenEventStatus` 返回有效 handle（如 7171），`IOConnectSetCFProperties` 设置映射属性返回 `kr=0x0 (0)`。
- **仍未由自动化验证**：真实物理四指捏合此刻是否只显示 UniLaunch（原始触点无法脚本合成）；需用户亲手验收。

### 4.2 手势识别与监听（0.2.0 实测延续）

- `dlopen` 私有 `MultitouchSupport.framework` 成功；调试构建持续收到真实原始帧 12,000+ 帧（只输出帧数/触点数/方向，不含坐标）。
- 四指状态机 13 项单测通过；`PinchOut` 仍在 `dispatch_gesture` 被忽略（`ENABLE_PINCH_OUT_HIDE=false`）。
- 未授权时启动自动触发一次授权提示；设置抽屉显示授权状态与重新检测。

### 4.3 点击应用 / 空白隐藏（0.2.2 延续）

- `open -a Calculator` → `open -a TextEdit` → `open Calculator.app` 实测前台依次切换。
- E2E：点击 `.stage` 空白触发 `unilaunch:preview-hide`（+1），点击图块不触发。

### 4.4 布局（0.2.2 延续）

- 自动 8 列；1440×900 下 8×6；手动 10/12 列、8 行及 2056×1215 下 12×8 均通过单测/E2E；图标自动缩小（≥36px）。

## 5. 未验证项与已知限制

- **仍需用户亲手验收**：① 四指收缩是否只唤出 UniLaunch 且不再触发系统「App」；② 四指张开应无动作（系统显示桌面已屏蔽）；③ 若仍出现第二个启动台，请确认是否由 LaunchOS 或其他手势应用触发（本机 LaunchOS 在运行；可退出 LaunchOS 或在它的设置中关闭触控板手势后重测）；④ 真实 Tauri 窗口空白点击手感；⑤ 应用内「恢复系统默认」按钮；⑥ 8 列 / 8 行以上真实大窗口观感。
- **应用必须保持运行**：退出后四指手势不响应；本版本无登录自启动，重启电脑后需重新打开。
- **退出路径限制**：正常退出（⌘Q、菜单、托盘、quit_app）会自动恢复；强制结束进程（`kill -9`）或崩溃无法执行退出钩子，此时备份保留、系统手势维持接管状态，下次正常启动并退出或手动恢复可还原。若卸载前未正常退出，请在「系统设置 → 触控板 → 更多手势」手动重新打开系统手势。
- **自动接管副作用**：启用/退出会写偏好并重启 Dock（短暂闪烁）；若备份被删除且应用不再运行，系统默认手势可能保持关闭，可手动在系统设置开启。
- **私有框架 / TCC**：依赖私有 `MultitouchSupport.framework` 与 `NXOpenEventStatus`，不可上架 Mac App Store；ad-hoc 重建后辅助功能授权可能需重新授予（本次最终构建后实测 TCC 仍为 2）；macOS 27.3+「设备控制与数据访问」面板未实测。
- **其他平台**：手势为 macOS 专属；Windows/Linux 未真机验证；托盘/菜单逐项点击、外接 Magic Trackpad、睡眠唤醒重启、全屏/多桌面空间、DMG 挂载坐标、Developer ID 签名与公证未逐项实测。
