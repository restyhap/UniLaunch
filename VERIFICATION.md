# UniLaunch 0.2.2 验证记录

> 环境：macOS 27.2.1（arm64）、Node v24.24、rustc 1.96、Tauri 2.13.1 / tauri-plugin-global-shortcut 2.4.1 / single-instance 2.5.5。
> 验证原则：只记录真实运行结果；未验证项单独列在末尾。
> 0.2.2 调整：**开启四指手势时自动屏蔽系统默认四指手势**；暂不实现四指张开隐藏；**点击应用打开/切换、点击空白隐藏**；**每行 / 每列应用数可手动全面设置（默认每行 8 个，可设更多）**。

## 1. 0.2.2 需求与实现对照

| 用户要求 | 实现 | 状态 |
|---|---|---|
| 屏蔽系统默认操作（此前两边同时生效），打开时需要屏蔽 | 开启四指手势时（应用启动或重新打开开关）自动检测系统 `TrackpadFourFingerPinchGesture` / `TrackpadFiveFingerPinchGesture`；若开启则快照备份后将其置 0（两套触控板域）+ 关闭 Dock 门控键 + `NXOpenEventStatus` 立即生效 + 重启 Dock。 | **已实测**：启动 0.2.2 后偏好由 2/2 自动变 0/0，生成备份；关闭开关后精确恢复为 2/2 并删除备份与原本不存在的 Dock 键 |
| 先不用实现隐藏（四指张开） | `PinchOut` 仍被状态机识别，但 `ENABLE_PINCH_OUT_HIDE = false`，不执行窗口隐藏；界面文案同步改为「张开隐藏暂未启用」。 | 已实现，单测仍覆盖 PinchOut 识别 |
| 点击应用实现打开或切换 | macOS `launch_app` 使用 `open <App>`（已运行的同 App 会被激活到前台）；启动后按设置隐藏启动台。 | `open` 行为已实测（Calculator → TextEdit → 重新 `open` Calculator，前台切回 Calculator） |
| 点击空白处隐藏界面 | `main.stage` 的 `handleStageClick`：点击落在空白背景（非图块 / 按钮 / 输入控件 / 空状态 / 文件夹标题）时调用 `hide_window` 并清理临时状态。 | E2E 以浏览器预览事件验证（空白点击隐藏计数 +1，图块点击不触发）；真实 Tauri 窗口的空白点击未人工复核 |
| 设置全面可调：每行、每列应用数；默认每行 8 个、可更多 | 新增 `rows` 设置；布局面板改为「每行应用数」（自动 / 4–16 步进器）与「每列应用数」（自动 / 3–12 步进器）。自动模式保持默认行为（最多 8 列 × 8 行；1440×900 下 8×6，每行 8 个）；手动设为更多时逐步缩小图标与间距（最小 36px）直到容纳，仍放不下则夹紧到可容纳行列数。设置页实时显示当前网格与缩放后的图标尺寸。 | Vitest（layout 15 项）与 E2E 步进器实操均通过 |

## 2. 问题诊断证据（延续 0.2.1，已实测）

- 用户反馈「四指收缩和打开都有默认动作，现在显示不到咱们的应用」时：
  - `pgrep` 无 UniLaunch 进程；`state.json` 最后修改停在 2026-12-22 20:29（之后未启动过）。
  - TCC：`kTCCServiceAccessibility|com.unilaunch.desktop|0`（未授权）。
  - 系统默认 `TrackpadFourFingerPinchGesture=2`、`TrackpadFiveFingerPinchGesture=2`（两套触控板域）；TrackpadExtension 本地化字符串确认「捏拢拇指和其他三指 → App」「张开拇指和其他三指 → 显示桌面」。
- 0.2.2 开工前再次检查：用户已授权（TCC `auth_value=2`）且 0.2.1 应用在运行，但系统默认仍为 2/2、无 `gesture_system_backup.json`（用户未点手动接管），因此出现「UniLaunch 与系统默认同时生效」。
- 0.2.2 改为**自动接管**，不再依赖用户点击设置里的接管按钮。

## 3. 自动化命令与结果（0.2.2 最终代码）

```bash
npm run typecheck        # tsc --noEmit → 0 error
npm test                 # Vitest 5 files / 46 tests passed
npm run test:e2e         # Playwright-core + Chrome headless → 55 项断言通过
npm run build            # vite build → dist JS ≈295 KB（gzip 91 KB）、CSS ≈38 KB
(cd src-tauri && cargo test)   # 30 passed; 0 failed（lint/编译无 warning）
npx tauri build          # release 构建 + 打包成功（0.2.2）
hdiutil verify src-tauri/target/release/bundle/dmg/UniLaunch_0.2.2_aarch64.dmg   # VALID
```

测试构成：

- Vitest 46：catalog 15、**layout 15**、pagination 5、settings 8、format 3。
  - 新增 layout 用例：手动 12 列自动缩放图标并适配宽度；最小窗口（960×640）手动 8 列自适应；手动 8 行；2056×1215 下 12 列 × 8 行（96 格/页）；最小窗口极端行列夹紧；自动模式 8×8 上限与原有 1102×717/1440×900/960×640 基线。
  - 新增 settings 用例：columns 4–16、rows 3–12 校验与越界回退 `auto`。
- Rust 30：原有 14 + 四指手势状态机 13 + 系统手势冲突/备份 3。
- E2E 55：原 49 + 每行应用数步进器（自动 8 → 5 → 恢复自动 → 10 且图标自动缩放）+ 每列应用数步进器（8 行）+ 点击空白触发隐藏（预览事件 +1）且点击图块不触发（计数不变）。

产物（构建于 2026-12-23）：

| 文件 | 大小 | 校验 |
|---|---|---|
| `src-tauri/target/release/bundle/macos/UniLaunch.app` | 4.16 MiB | arm64；`CFBundleShortVersionString=0.2.2`；`CFBundleIdentifier=com.unilaunch.desktop`；ad-hoc 签名；`Info.plist` 含 `NSAccessibilityUsageDescription`（「四指收缩时显示启动台」） |
| `src-tauri/target/release/bundle/dmg/UniLaunch_0.2.2_aarch64.dmg` | 2.88 MiB | `hdiutil verify` checksum VALID；SHA-256 `0519406c4eb6355271e9e716df0a161f9473e5ea4e1d56664702e7e155769ee7` |

## 4. 真实桌面核验

### 4.1 0.2.2 自动屏蔽系统默认手势（已实测）

- **启动前**：`com.apple.AppleMultitouchTrackpad` 与 `com.apple.driver.AppleBluetoothMultitouch.trackpad` 的 `TrackpadFourFingerPinchGesture=2`、`TrackpadFiveFingerPinchGesture=2`；`com.apple.dock` 的 `showDesktopGestureEnabled` / `showLaunchpadGestureEnabled` 不存在；无 `gesture_system_backup.json`。
- **启动 0.2.2 release 后 5 秒**：
  - 两套触控板域的上述两个键均变为 `0`；
  - `com.apple.dock` 的 `showDesktopGestureEnabled=0`、`showLaunchpadGestureEnabled=0`；
  - 生成 `gesture_system_backup.json`（939 字节，记录原值 2 与原本不存在键的 `null`）；
  - 应用进程运行（PID 52201/后续 80043）、窗口 `is_on_screen=True`；TCC 仍为 `auth_value=2`。
- **恢复实测**：终止应用 → 将 `state.json` 中 `gestureEnabled` 置 false → 重新 `open -na UniLaunch.app` → 两套触控板域恢复为 `2 / 2`，Dock 两个门控键被删除（恢复原本不存在状态），备份文件自动删除；再次置 `gestureEnabled=true` 启动 → 再次自动变为 `0 / 0`、生成新备份，应用运行。说明自动接管与恢复都可逆、可重复。
- 内核接口探测：`NXOpenEventStatus`（从 CoreGraphics 解析）返回非零 `io_connect_t`（handle=7171），`ul_gesture_set_system_property` 在 0.2.2 接管路径中已实际调用（best-effort，失败时由 defaults + Dock 重启兜底）。
- **仍未由自动化验证**：系统「App / 显示桌面」是否在真实四指物理手势下彻底不响应，以及四指收缩是否只显示 UniLaunch，需要用户亲手验收（原始触点无法脚本合成）。系统偏好已被置为关闭，内核接口已调用。

### 4.2 手势识别与监听（0.2.0 实测延续）

- `dlopen` 私有 `MultitouchSupport.framework` 成功；调试构建 `ul_gesture_start -> code=0, devices=1`；带 `UNILAUNCH_GESTURE_DEBUG=1` 持续收到真实原始帧 12,000+ 帧（只输出帧数/触点数/方向，不含坐标）。
- 四指状态机 13 项单测全部通过（收缩/张开/流体反向/防抖/多指过滤/冷却/时间回退等）。
- `PinchOut` 当前在 `dispatch_gesture` 被忽略（`ENABLE_PINCH_OUT_HIDE=false`），不隐藏窗口。
- TCC 未授权时 release 设置页显示「尚未授予辅助功能权限」与授权/设置/重检按钮；启动时自动触发一次系统授权提示；已用辅助功能点击开关验证状态切换与 `state.json` 的 `gestureEnabled` 写入。

### 4.3 点击应用 / 空白隐藏

- `open` 打开或切换实测：`open -a Calculator` → 前台 Calculator；`open -a TextEdit` → 前台 TextEdit；`open /System/Applications/Calculator.app` → 前台切回 Calculator（已有实例被激活，而非另开实例）。`launch_app` 在 macOS 上使用同一 `open <path>` 调用，随后前端按「启动后隐藏启动台」调用 `hide_window`。
- E2E 空白点击：点击 `.stage` 空白坐标触发 `unilaunch:preview-hide`（浏览器演示模式对 `hideWindow()` 的可观察封装），计数 1；点击 Figma 图块启动后计数仍为 1，证明图块点击不会被误判为空白。`hide_window` 在 0.1.0 的真实 Tauri 启动 Calculator 后自动隐藏中已实测（窗口 `is_on_screen=false`）。
- 真实 Tauri 窗口上的点击空白隐藏未由自动化再次点击（诊断期间曾锁屏；E2E 验证的是同一处理逻辑）。

### 4.4 布局与页面容量

- 1440×900 自动：8 列 × 6 行 / 48 格（与旧版一致）；1102×717：7×5 / 35；960×640：6×4 / 24；2560×1440 自动上限 8×8 / 64。
- 1440×900 手动每行 12：图标由 70px 自动缩小（≥36px），12 列全部落在可用宽度内，pageSize = 12 × 自动行数。
- 1440×900 手动每列 8：8 行 × 自动 8 列 = 64 格/页，图标缩小适配高度。
- 2056×1215（本机实际窗口 CSS 尺寸）手动 12 列 × 8 行：96 格/页，图标 ≥36px 且宽高都不超出预算。
- 960×640 极端请求（16 列 / 12 行）：按 36px 最小图标可容纳范围夹紧，仍不溢出。
- E2E 实测设置步进器：自动 8 → 5（5×6/30 格，30 个图块）→ 恢复自动（48 图块）→ 10（10×6/60 格，51 个顶层项全部在一页，页面提示「图标已自动缩放」）→ 恢复自动 → 每列 8 行（8×8/64 格，51 项全部显示，提示图标缩放）→ 恢复自动；设置写入 localStorage。
- 注意：E2E 中 51 个顶层项 = 50 个直接应用 + 1 个「实用工具」文件夹（7 个示例系统工具被折叠），所以 pageSize ≥ 51 时显示 51 个图块。

## 5. 未验证项与已知限制

- **仍需用户亲手验收**：① 四指收缩是否只唤出 UniLaunch 且不再触发系统「App」（系统偏好已关闭并重启 Dock，但物理手势无法脚本合成）；② 四指张开现在应无任何动作（隐藏暂未启用，系统显示桌面已屏蔽）；③ 真实 Tauri 窗口点击空白隐藏的手感；④ 在应用内点击「恢复系统默认」按钮（逻辑与自动恢复路径已通过 `gestureEnabled=false` 启动实测）；⑤ 8 列 / 8 行以上在真实大窗口下的观感。
- **应用必须保持运行**：UniLaunch 退出后四指手势不响应；本版本未包含登录时自动启动，重启电脑后需重新打开应用。退出时系统默认四指手势保持接管状态（备份存在）；如需系统默认手势回来，请先在设置中恢复或关闭手势开关后再退出/卸载。
- **自动接管副作用**：启用四指手势会在首次启动或重新开启时写入偏好并重启 Dock（约短暂闪烁）；若备份被删除且应用被卸载，系统默认四指手势会保持关闭，需在「系统设置 → 触控板 → 更多手势」手动开启。macOS 未来版本若更改偏好键或内核接口，接管可能失效（设置页会显示冲突警告可手动处理）。
- **私有框架 / TCC**：依赖私有 `MultitouchSupport.framework` 与 `NXOpenEventStatus`，不可上架 Mac App Store；macOS 升级可能改变接口；ad-hoc 重建/替换 `.app` 后辅助功能授权可能需重新授予；macOS 27.3+「设备控制与数据访问」面板未实测。
- **其他平台**：手势为 macOS 专属，非 macOS 为占位；Windows/Linux 尚未真机编译与运行；Windows 应用图标回退字母块。
- **其他**：托盘菜单项点击、macOS 应用菜单项点击、外接 Magic Trackpad、睡眠唤醒自动重启、全屏/多桌面空间切换未逐项实测；DMG 挂载后的图标坐标未实查（`hdiutil verify` 通过）；无 Launchpad 数据库导入、无系统 Dock 集成、无自动更新、无付费/试用授权；当前为 ad-hoc 签名，未公证。
