# UniLaunch 0.3.0 验证记录

> 环境：macOS 27.2.1（arm64）、Node v24.24、rustc 1.96、Tauri 2.13.1 / tauri-plugin-global-shortcut 2.4.1 / single-instance 2.5.5。
> 验证原则：只记录真实运行结果；未验证项单独列在末尾。
> 0.3.0 调整：**窗口改为真正满屏 `NSScreen.frame`（实测 bounds `(0,0,2056,1329)`、layer 25），完整遮盖顶部菜单栏、系统 Dock 与 Sidebar 底栏**；**翻页动画按 LaunchOS 实测还原为临界阻尼弹簧整页横滑（边进边出等速、无缩放/淡入淡出、680ms 采样 `linear()`，≈response 0.5s / dampingFraction 1.0）**。保留 0.2.9 顶栏精简、即时刷新、首行悬停余量、三页切换防连跳，以及 0.2.8 Pointer Events 拖拽与文件夹 token 优先级。

## 1. 0.3.0 需求与实现对照

| 用户要求 | 实现 | 状态 |
|---|---|---|
| 本程序运行过程中自动屏蔽系统四指捏合动作 | 启动 / 打开手势开关时自动快照备份 → 两套触控板域写 0 + Dock 门控关闭 → 发送触控板域变更通知 → `NXOpenEventStatus` + `IOConnectSetCFProperties` 写入内核手势属性 `com.apple.trackpad.fourFingerPinchSwipeGesture` / `com.apple.trackpad.fiveFingerPinchSwipeGesture = 0` → `killall Dock`。0.2.2 误把 defaults 键名当内核属性名，0.3.0 改为内核映射属性名。 | **已实测**：0.3.0 启动后偏好 0/0、Dock 门控 0、备份生成；内核属性设置返回 `kr=0x0`。真实物理四指手势需用户再次确认 |
| 本程序退出时自动打开系统四指捏合动作 | `lib.rs` 改用 `Builder::build().run(...)`，在 `tauri::RunEvent::Exit` 调用 `gesture::on_app_exit()`：停止监听，若存在接管备份则按快照恢复两套触控板域、Dock 键与内核手势属性并重启 Dock。覆盖 ⌘Q、应用菜单、托盘退出、`quit_app` 等正常退出路径。 | **已实测**：0.3.0 运行中通过 AppleScript `quit` 退出，进程归零；两套触控板域从 0/0 恢复为 2/2，原本不存在的 Dock 键被删除，`gesture_system_backup.json` 自动删除。再次启动自动恢复为 0/0 并重建备份 |
| 应用不足一页不要居中，应从上到下显示 | `.pages-slide` 使用 `align-items: flex-start`，`.launcher-grid` `align-content: start`，保持水平居中但按行从顶部向下排列。 | E2E 断言计算样式 `layer=flow-start`/`grid=start` 通过；0.3.0 真实窗口截图确认平铺应用从顶栏下方开始排列 |
| 右键缺少删除应用选项 | 右键菜单新增「删除应用…」（危险样式）；系统内置应用显示禁用项「系统内置应用不可删除」。确认弹窗 `DeleteDialog`（`role=alertdialog`，默认聚焦「取消」，说明可移入废纸篓恢复）。后端 `trash_app` 仅接受扫描 id，`Catalog::trash` 拒绝 `is_system`，macOS 调用原生 `NSFileManager.trashItemAtURL` 移入用户废纸篓；Windows 使用 PowerShell VisualBasic SendToRecycleBin，Linux 使用 `gio trash`。删除成功后前端移除条目并清理重命名/隐藏/排序/使用记录。 | E2E 验证系统应用禁用、确认弹窗文案/默认焦点、确认后图块移除与提示/设置清理；Rust 2 项删除测试通过（真实临时文件移入废纸篓并清理、系统路径/系统应用/未知 id 拒绝） |
| 分页改成整页左右滑动，解决单页切换应用显示动画问题 | `.pages-view` 内渲染横向 `.pages-track`（flex，所有页 `.pages-slide` 均宽 100%）与 `transform: translate3d(-safePage*100%, 0, 0)`，`transition: transform 320ms cubic-bezier(0.22,1,0.36,1)`；翻页时整条轨道平移，页内应用随页面同步滑动；非当前页 `inert`/`aria-hidden`，焦点只在 `.pages-slide.is-active`；初始挂载网格保留整容器 280ms `grid-enter`；悬停 220ms 柔和回弹、离开 180ms，`prefers-reduced-motion` 降级。 | E2E 断言：PageDown 后活动页 `data-page=1`、2 个 slide、`.pages-track` 内联 transform 含 `-100%`、transitionDuration 含 `0.32s`、无 `.pages-layer`、所有 `.tile-slot` 无独立 animation；真实桌面滑动观感待用户验收 |
| 初始所有应用图标平铺 | `DEFAULT_SETTINGS.grouping = 'flat'`；存储版本升为 2，旧 v1 `classic` 自动迁移为 `flat`（设置 UI 保留自动分组旧模式可手动选回）；真实 state.json 启动后确认 `version=2, grouping=flat, customFolders=[]`。 | Vitest 默认平铺/迁移用例通过；E2E 初始断言无 `folder:*`、首页 48 个应用图块；真实窗口截图确认所有应用平铺 |
| 左右切换直接跳到第三页 | 抽出纯函数 `wheelGestureDirection`（`src/lib/wheel.ts`）：同一连续横向滚轮/触控板手势达到 48 阈值翻一次页后标记 `consumed`，忽略剩余惯性事件；事件间隔 >180ms 或方向反转才开启下一手势。App 的 `handleStageWheel` 改为调用该函数。 | Vitest `wheel.test.ts` 3 项通过（累计触发、惯性尾事件全忽略、停顿/反向新手势）；E2E 翻页轨道仍通过 |
| Books 应用图标空白 | `png_is_blank` 用 `png` crate 解码检查全透明/空白 RGBA/灰度+alpha；`cache_is_usable` 发现旧缓存空白会删除重建；`run_sips` 对空白输出判失败并把对应应用转入 NSWorkspace/JXA 图标生成；新增 Rust 单测用透明/可见 2×2 PNG 验证检测。 | Rust 39 项通过；真实 0.3.0 启动后 Books 缓存从 1,363 字节全透明 PNG 更新为 22,780 字节真实图标（解码非零字节 17,859），真实窗口截图确认橙色 Books 图标正常显示 |
| 目前顺序无法更改（真实窗口） | 根因一：真实 WKWebView 的 HTML5 drag/drop 落点/事件不稳定（同一套坐标连续拖动时有时不触发）。LauncherGrid 改为 Pointer Events 自定义拖拽：指针移动超过 6px 启动，pointer capture + `document.elementFromPoint` 找目标，`clientX` 相对目标矩形判断 before/after/combine，pointerup 提交；拖完抑制一次 click。根因二：`buildCatalogView` 在显式文件夹 token 存在时仍会被更早出现的成员 app token 抢先输出文件夹，导致文件夹向右拖过自己的成员 token 时画面不变；现改为显式文件夹 token 决定文件夹位置，成员 token 只服务旧配置回退。 | **真实 Tauri 窗口实测**（macOS 27.2.1，CUA 原生 HID 拖拽）：Activity Monitor 拖到 App Store 右侧，`customOrder` 从 `[Activity, AirPort, AppStore,...]` 变为 `[AirPort, AppStore, Activity,...]` 且截图确认换位；自定义文件夹「系统无用」从 row4 col6 拖到 Photo Booth 右侧，截图确认与 Photo Booth 互换、token 从 38 移到 41；Vitest 56 项（含显式 token 优先级回归）、E2E 69 项（文件夹向右越过自身成员后仍必须换位）全部通过 |
| 应用排序无法实现 / 文件夹不能拖动排序 | `orderedViewTokens` 生成当前顶层 token 列表（应用 id、`custom:folderId`、文件夹成员 id）；`LauncherGrid` 允许自定义文件夹 `draggable`，文件夹拖动按目标中线分 before/after（不与合并混淆），应用仍按左/右 30% 排序、中间 40% 合并/加入；`handleDrop` 通过 `reorderByToken` 写入 `sortBy:'custom'` 的 `customOrder`；`buildCatalogView` 在 custom 模式优先识别文件夹 token，把文件夹放到 token 位置（旧配置无 token 仍回退到首个成员锚点）。新建文件夹时在目标位置插入 `<folderId, targetId, sourceId>`，添加成员保留文件夹 token 位置。 | Vitest catalog 新增文件夹 token 排序测试；E2E 69 项新增：自定义文件夹拖到 Figma 之后索引正确变化且 customOrder 含 `custom:` token；既有 Figma 拖到 Firefox 右侧排序断言继续通过 |
| 拖动应用进行自定义分组，且不影响应用/系统布局 | 直接拖拽（无需先进入整理模式）：左/右 30% 显示插入竖线并切换排序；中央 40% 显示 `新建文件夹` 吸附提示并弹出 `FolderNameDialog`，`suggestFolderName` 按类别预填默认名（同类别→类别名，混合→主导类别+合集）；拖到已有自定义文件夹显示 `添加到文件夹` 并追加成员。自定义文件夹持久化到 `settings.customFolders`，仅影响 UniLaunch 的 `buildCatalogView` 虚拟视图，不写应用文件、不改系统布局；删除应用会同步移出成员并清理空文件夹。 | Vitest 新增自定义文件夹视图/默认命名/设置校验迁移；E2E 68 项包含鼠标拖到应用中央看到「新建文件夹」提示→默认名「效率办公」→命名创建→拖 Linear 到已有文件夹→文件夹视图 3 个应用→刷新后仍保留；真实 Tauri 窗口拖拽手感待用户验收 |
| 四指收缩有时激活不到 | 阈值由基准 72% 调为跟踪期最大间距的 80%（20% 收缩即触发）；跟踪期同时记录最大/最小间距极值，落指舒展后回弹不再把基准卡窄；窗口 0.70→1.20s；最短时长 20→12ms；冷却 120→100ms；新增 60ms 内手指数单帧抖动容忍（明确抬指仍立即复位）；张开阈值调为 1.25 使回弹后能正确进入下一次捏合。 | **Rust 16 项手势状态机单测通过**（含新增 20% 触发、峰值基准、单帧丢指抖动、长休/窗口重基准用例）；真实手感需用户验收 |
| 保留 0.2.2 能力 | 四指收缩显示、四指张开暂不隐藏；点击应用打开/切换；点击空白隐藏；每行 4–16、每列 3–12 可调（默认每行 8 个）；自动接管与手动接管/恢复。 | 回归测试全部通过（见 §3） |

## 2. 问题诊断证据

- 0.2.2 启动后 `defaults` 与 System Settings 均显示系统「App / 显示桌面」已关闭，但用户反馈四指收缩仍同时出现两套界面。
- 原因一（已修复）：0.2.2 在内核事件状态接口里使用了 defaults 键名（`TrackpadFourFingerPinchGesture`）而不是内核识别的手势属性名；据外部脚本映射，应为 `com.apple.trackpad.fourFingerPinchSwipeGesture` / `com.apple.trackpad.fiveFingerPinchSwipeGesture`。0.3.0 同时设置正确映射、发送触控板域变更通知并重启 Dock。
- 原因二（已修复）：0.2.2 仅在关闭开关或点击手动恢复时还原系统手势，应用退出不会还原。0.3.0 在 Tauri `RunEvent::Exit` 自动恢复。
- 另观察到本机 LaunchOS（原型应用，PID 651）在运行且 `TrackpadGesture=0`（其选项映射为 Off），窗口隐藏；若用户仍看到另一个启动台，应排查是否由 LaunchOS 或其他手势工具触发（见 §5）。

## 3. 自动化命令与结果（0.3.0 最终代码）

```bash
npm run typecheck        # tsc --noEmit → 0 error
npx vitest run           # 9 files / 76 tests passed
npm run test:e2e         # Playwright-core + Chrome headless → 113 项断言通过
(cd src-tauri && cargo test)   # 42 passed; 0 failed
npx tauri build          # release 构建 + 打包成功（0.3.0）
hdiutil verify src-tauri/target/release/bundle/dmg/UniLaunch_0.3.0_aarch64.dmg   # VALID
```

测试构成：

- Vitest 76（9 files）：catalog、layout、pagination、settings、format、wheel、nativeWheel、i18n 与 frost（透明磨砂自动/手动/持久化）。
- Rust 42：原有 14 + 四指手势状态机 16 + 系统手势冲突/备份 3 + 删除安全校验 2 + 空白图标检测 1 + 原生滚轮相位桥 3 + 其他 3。
- E2E 113：整页横滑轨道、默认平铺、拖到应用中央动态提示、默认文件夹名、命名创建、拖到已有文件夹追加成员、文件夹拖动排序 token、文件夹浮层弹窗/内部键盘焦点/拖出卡片移出成员并回到原排序位置/移出提示与空文件夹清理/刷新后自定义文件夹保留；根容器 `overflow: clip` 与分页网格无入场动画；新增首行悬停 clip-path 顶部余量、顶栏无整理/刷新按钮且无 × 隐藏、三页分页点与逐帧噪声惯性/紧接着第二次滑动逐页切换；覆盖搜索、键盘、重命名、隐藏撤销、常态拖拽重排、设置持久化、空白隐藏、系统应用删除禁用/普通应用确认删除等。

产物（构建于 2026-12-23）：

| 文件 | 大小 | 校验 |
|---|---|---|
| `src-tauri/target/release/bundle/macos/UniLaunch.app` | 4.16 MiB | arm64；`CFBundleShortVersionString=0.3.0`；`CFBundleIdentifier=com.unilaunch.desktop`；ad-hoc 签名；`NSAccessibilityUsageDescription` 存在 |
| `src-tauri/target/release/bundle/dmg/UniLaunch_0.3.0_aarch64.dmg` | 2.89 MiB | `hdiutil verify` checksum VALID；SHA-256 `dfe1d78d7fe8d947742f0a42e682b8f1637b85a60d882e7d3d240cfff6dd57b2` |

## 4. 真实桌面核验

### 4.1 自动屏蔽与退出自动恢复（0.3.0 已实测）

- **启动 0.3.0 release 后 7 秒**（最终常驻 PID 71885；测试期 PID 45282/66573；前序 PID 7350）：
  - `com.apple.AppleMultitouchTrackpad` 与 `com.apple.driver.AppleBluetoothMultitouch.trackpad`：`TrackpadFourFingerPinchGesture=0`、`TrackpadFiveFingerPinchGesture=0`；
  - `com.apple.dock`：`showDesktopGestureEnabled=0`、`showLaunchpadGestureEnabled=0`；
  - 生成 `gesture_system_backup.json`；TCC `kTCCServiceAccessibility|com.unilaunch.desktop|2`；窗口 `is_on_screen=True`。
- **正常退出恢复**：`osascript -e 'tell application id "com.unilaunch.desktop" to quit'` → 进程数 0；两套触控板域恢复为 `2 / 2`；`showDesktopGestureEnabled` / `showLaunchpadGestureEnabled` 键均不存在（删除回原状）；备份文件删除，仅剩 `state.json`。
- **再次启动**：两套触控板域再次自动变 `0 / 0`、Dock 门控 `0`、重建备份，证明接管与退出恢复可重复。
- **内核接口**：`/tmp/nx_set` 探测 `NXOpenEventStatus` 返回有效 handle（如 7171），`IOConnectSetCFProperties` 设置映射属性返回 `kr=0x0 (0)`。
- **仍未由自动化验证**：真实物理四指捏合此刻是否只显示 UniLaunch（原始触点无法脚本合成）；需用户亲手验收。

### 4.2 手势识别与监听（0.2.0 实测延续）

- `dlopen` 私有 `MultitouchSupport.framework` 成功；调试构建持续收到真实原始帧 12,000+ 帧（只输出帧数/触点数/方向，不含坐标）。
- 0.3.0 状态机 16 项单测通过：20% 收缩触发、跟踪期峰值/谷值动态基准、60ms 内 3 指单帧抖动保留进度、1.2s 长等待后重基准、回弹反向与冷却、平移/旋转/15% 抖动不触发等。
- `PinchOut` 仍在 `dispatch_gesture` 被忽略（`ENABLE_PINCH_OUT_HIDE=false`）。
- 未授权时启动自动触发一次授权提示；设置抽屉显示授权状态与重新检测。

### 4.2.1 横向翻页、默认平铺与自定义文件夹（0.3.0）

- **默认平铺 + 迁移**：真实 `~/Library/Application Support/com.unilaunch.desktop/state.json` 启动 0.3.0 后由 `version:1, grouping:'classic'` 自动迁移为 `version:2, grouping:'flat', customFolders:[]`；真实窗口截图（1366×807 缩略）显示系统「实用工具」也与普通应用一起平铺，不再自动折叠。
- **整页横向轨道**：JSX 渲染所有 `.pages-slide`（`flex: 0 0 100%`）在 `.pages-track` 中，内联 `transform: translate3d(-safePage*100%, 0, 0)`；CSS `transition: transform 320ms cubic-bezier(0.22,1,0.36,1)`；非活动页 `inert`/`aria-hidden`，焦点定位限定 `.pages-slide.is-active`。E2E 验证活动页、track 内联位移、0.32s transition、无 `.pages-layer` 且所有 `.tile-slot` 无自身动画。
- **拖拽交互**：`.tile` 的 `dragover` 按 `event.clientX` 与目标宽度计算比例：<30% 为 before（左侧插入竖线 `.is-drop-before::before`），>70% 为 after（右侧 `.is-drop-after::after`），中间 40% 为 combine（`.is-drop-combine` + `drop-combine-hint` 文案「新建文件夹」或「添加到文件夹」）。落点决定排序/创建文件夹/加入已有自定义文件夹。
- **文件夹命名与默认名**：`FolderNameDialog`（`role=dialog`、自动聚焦全选预填名、Enter 提交、Esc/点遮罩取消）展示将加入的两个应用名并明确「不影响系统布局」；`suggestFolderName` 同类别用 `CATEGORY_LABEL`，混合用主导类别+「合集」；演示用例 Notion + Obsidian → 预填「效率办公」。
- **虚拟分组模型**：`Settings.customFolders` 仅持久化 `{ id, name, appIds }`；`buildCatalogView` 将成员从顶层平铺中取出并在首个成员锚点位置生成自定义 FolderItem，搜索仍能命中并显示文件夹徽标；不改应用路径、不调用系统布局 API。删除应用时同时过滤 `customFolders` 成员并丢弃空文件夹。
- **悬停/顶部对齐**：保留 220ms 回弹放大、180ms 离场与顶部对齐；E2E 断言悬停 transform 非 none + duration 0.22s、layer/grid 顶部对齐。
- **设计参考**：整页横向轨道与曲线时长参考 Apple HIG Motion、Material 3 Motion 与 Modern Web Guidance 的 motion/natural-interactions 建议（只动 transform/opacity、尊重 reduced-motion、退出更快、hover 限定精确指针）。
- **0.3.0 真实桌面回归（真全屏 + LaunchOS 弹簧）**：启动 0.3.0 后 CUA 窗口 bounds 为 `x=0,y=0,width=2056,height=1329`（与 `NSScreen.frame` 完全一致），窗口层 `layer=25` 高于菜单栏 24 / Dock 20 / Sidebar 3/4；桌面截图确认启动台覆盖整屏、无顶部菜单栏与底部 Sidebar 露出；TCC=2、系统四指手势接管 0/0。LaunchOS 2.4.1 分析：二进制导入 SwiftUI `withAnimation` / `Animation.spring(response:dampingFraction:blendDuration:)`，`LaunchOS.ContentView` 等含 `pageViews/currentPage/pagedScrollingDelta/pagedAnimationGeneration`；ffmpeg 60fps 录屏逐帧跟踪前后页图标位移，证实两页同速整屏平移（无缩放/透明度/视差），位移曲线拟合临界阻尼弹簧 response≈0.51s、dampingFraction≈1.0，RMSE 0.0039，约 0.68s 停稳；0.3.0 以同一 critical spring 解析式采样 `linear()` 实现，E2E 验证 `0.68s` 与 `linear` 时序。此前 Books 图标缓存由 1,363 字节空白 PNG 自动更新为 22,780 字节真实图标、customFolder 与 3 页切换 73 项 E2E 仍通过。
- **未自动验证**：真实 Tauri 窗口里用鼠标拖拽的手感/落点容错、真实点击文件夹命名弹窗、横向滚轮真实惯性手感与物理触控板手势仍需用户亲手验收；浏览器 E2E 已用真实鼠标事件验证组合提示与文件夹创建/追加/文件夹排序，Rust 39 项与 Vitest 54 项全部通过。

### 4.2.2 文件夹弹窗、拖出回原位与首屏/动画优化（0.3.0 后续构建，未发版）

- **文件夹弹窗**：点击自定义文件夹不再把主舞台切到 `.folder-view`，而是在模糊遮罩上显示居中的 `.folder-modal-card`（宽度随内容收缩，最大 760px；`role=dialog`/`aria-modal`，背景 header/main/footer 设 `inert`）；方向键只在弹窗网格内移动，Esc/点遮罩/关闭按钮退出后焦点回到文件夹图块。Chrome headless 真实建组截图核对弹窗居中、毛玻璃卡片与 3 个成员布局。
- **拖出应用按原顺序位置归位**：文件夹内部网格禁用合并落点、仅保留前后排序；把成员拖出卡片外时卡片收缩变淡并显示「松开即可移出文件夹」提示，松手后从 `customFolders.appIds` 移除、关闭弹窗并提示；移空时同时清理文件夹与 `customOrder` 中的 `custom:...` token。创建、追加、排序文件夹时均沿用 `customOrder` 稳定底稿，不展平丢失成员/其它文件夹的顺序 token；拖出时按默认排序（系统优先 + 名称）在当前顶层网格找到最近的直接应用邻居，把该应用插回默认排序的原本位置，兼容旧版已展平过 `customOrder` 的文件夹。E2E 断言拖出 Notion 后回到 Minecraft → MonitorControl → Notion → OBS Studio 的原始前后顺序、成员数 3→2、文件夹/弹窗状态与持久化正确；同时拦截弹窗卸载后浏览器补发的 click，避免误启动背景图块。
- **首屏卡顿原因与优化**：原因三条——首次扫描完成时一次性挂载全部页面并解码 100+ 图标；所有分页网格同时播放 280ms 入场动画与悬停过渡竞争主线程；旧文件夹视图与整页切换造成大范围重排。现在首屏只挂载当前页，翻页目标页同步挂载，剩余页在浏览器 `requestIdleCallback` 空闲时用 React `startTransition` 低优先级预挂载；分页网格不再播放入场动画，首屏容器仅做 160ms 单层透明度淡入；`.app` 改为 `overflow: clip` 彻底杜绝聚焦/拖拽导致隐藏横向滚动。反射 `folder-modal-card` 的打开只做一层居中缩放/透明度，拖出提示用独立 fixed 浮层。
- **配置行高与上下居中**：`LayoutMetrics` 新增 `gridHeight = rows*(icon+labelH)+(rows-1)*rowGap`；`.pages-slide` 改为 `align-items:center`，`.pages-slide .launcher-grid` 固定 `height: var(--grid-height)` 且 `align-content:start`。设置「每列应用数」即调整整块网格高度，网格自动在顶栏与底栏之间上下居中，块内应用仍顶部向下排列，末页不满或切换分页时高度/首行位置不跳动。E2E 在初始页、手动 5 列、手动 5 行三处断言：实际高度=配置高度且 top/bottom 留白差≤1px。
- **本轮验证**：`npm run typecheck` 0 error；Vitest **73/73**；Rust `cargo test` **42/42**；E2E **109/109**；`npm run build` 通过；`npx tauri build` 成功产出 `UniLaunch.app`（4.17 MiB）与 `UniLaunch_0.3.0_aarch64.dmg`（2.90 MiB，SHA-256 `dfe1d78d7fe8d947742f0a42e682b8f1637b85a60d882e7d3d240cfff6dd57b2`），`hdiutil verify` VALID。
- **待用户真机验收**：真实 Tauri 窗口（非浏览器预览）里从文件夹弹窗用鼠标拖出应用的手感、首屏观感与翻页/弹窗主观流畅度仍需手指与真实窗口确认；自动化已验证 DOM/状态与浏览器端真实鼠标拖拽路径。

### 4.2.3 横向滑动连跳/卡第二页根因与修复

- **根因**：旧 wheel 状态机在触发后用单帧 `abs > lastAbs * 1.8` 判断“重新加速”，惯性衰减抖动（如 6→12）会清锁并累计出第二页，使一次滑动从第 1 页跳到第 3 页；任意反号事件也直接重置状态，容易被触控板尾部噪声利用。反过来，旧逻辑需要距离上次事件静默 180ms 或 1.8 倍跳变才解锁，平滑惯性持续刷新 `lastEventAt` 时第二次连续滑动会被整段吞掉（并非显式延时，而是解锁条件过长）。旧 E2E 在两次滑动间 `delay(220)`，掩盖了该场景；`handleStageWheel` 还读取渲染闭包 `safePage`，同帧多个意图会用到旧页。
- **修复**：`wheelGestureDirection` 改为峰值/衰减武装 + 地量候选：峰值衰减到 55% 且 ≤10px 后才武装，候选需高于地量 1.35×、至少 2 帧同向、不下降并累计 48px，且距上次触发 ≥72ms；真正静默 140ms 才整体重置。单帧噪声/反号不再清锁；连续第二滑无需等长静默。`pageRef` 即时记录已排队目标页；离散滚轮折算后 90ms 防抖。
- **验证**：Vitest 66/66（wheel 8 + nativeWheel 4，新增噪声尾、反向抖动、持续反向新滑动、连续两滑到第三页）；E2E 80/80 使用逐帧真实像素轨迹：一次带噪声惯性尾的滑动只停在第 2 页，紧接着第二次滑动（无 220ms 等待）到达第 3 页。真实 Tauri 0.3.0 重新构建并重启（含只读 NSEvent 相位桥）验证通过（DMG SHA-256 `dfe1d78d7fe8d947742f0a42e682b8f1637b85a60d882e7d3d240cfff6dd57b2`）；LaunchOS 2.5.1 逐项对照见 `LAUNCHOS-COMPARISON.md`。
- **原生相位兜底（后续追加）**：`src-tauri/src/wheel_phase.rs` 用只读本地 `NSEvent` 监听 scrollWheel 的 `phase/momentumPhase`，只转发 `finger-began/finger-ended/momentum-began/momentum-ended` 相位，不消费系统事件；`nativeWheel.ts` 以一次手指按下到抬起为一轮，`fired` 后同一轮无论划多长/如何加速都返回 0，惯性阶段忽略，只有新的 `finger-began` 才开启下一页。手指结束后短暂阻断 fallback 误吃尾事件，鼠标/浏览器继续走波形状态机。Vitest 新增 4 项、Rust 新增 3 项相位转换单测，合计 Vitest 66、Rust 39；后续布局行高居中新增 layout 1 项，合计 Vitest 67。

### 4.2.4 退场速度、窗口动效与类 LaunchOS 拖拽优化

- **点击非应用处即退场**：`.stage` 由 `onClick` 改为 `onPointerDown`；空白处按下立即执行 `dismissLauncher()`（本地先加 `.is-leaving` 启动内容退场，不等 mouseup/click 或 IPC 返回）。实测用合成鼠标对真实 Tauri 窗口 `(20,320)` 点击后窗口在 1s 内隐藏且 PID 存活，再 `reopen` 恢复可见。
- **显示/隐藏动画**：`src-tauri/src/lib.rs` 用 `NSAnimationContext` + `NSWindow.animator` 做整窗 alpha 淡入 0.18s/淡出 0.10s，淡出后经 generation 编号校验在主线程 `orderOut`；期间被重新唤起会取消旧隐藏任务。前端监听 `window-showing/window-hiding` 给顶栏/主体/底栏添加 210ms 入场与 115ms 退场（只动 opacity/transform）；`prefers-reduced-motion` 仍由 CSS 降级。
- **拖拽浮层与取消**：`LauncherGrid` 拖动阈值 5px；开始后渲染独立 `position:fixed` 指针跟随浮层（图标 + 名称，直接改 transform 不触发整页重排），源图块变半透明占位；Esc 在捕获阶段取消拖动、释放 pointer capture、清除计时器且不触发落点/隐藏窗口。
- **合并为文件夹逻辑（参考 LaunchOS `dropActionHoverDelay/pendingDropActionTask/isDraggingMerge`）**：中央 40% 区改为 190ms 停留才吸附为 `combine`；停留期间先按中点显示 before/after 插入线；吸附后在 16%–84% 宽滞回带内保持合并，离开才退回排序，减少拖过中心误建文件夹/线条抖动。合并目标增加脉冲提示；拖动期间所有 Toast 指针穿透（`is-dragging-item`），避免通知按钮挡住落点。
- **拖出与自动解散（参考 LaunchOS `detachedSourceFolder/originalFolderApps/Dissolve Folders`）**：文件夹弹窗拖出增加 24px 外扩滞回，只有离开卡片超过 24px 才弱化卡片/显示移出提示，贴边松手不误移出；拖出后按默认排序回原位，剩余成员 ≤1 时自动解散文件夹并让剩余成员恢复原 token 位置。
- **移动应用**：before/after 插入线随指针连续更新，继承此前默认排序回位、`currentOrderBase` 稳定 token、Esc 取消与 Toast 穿透；多选批量、跨页边缘自动翻页/拖出新页等 LaunchOS 高级拖拽能力本次未实现，列入后续。
- **本轮验证**：`npm run typecheck` 0 error；Vitest **73/73**；Rust `cargo test` **42/42**；E2E **109/109**；`npx tauri build` 成功（`.app` 4.19 MiB，DMG 2.90 MiB，SHA-256 `dfe1d78d7fe8d947742f0a42e682b8f1637b85a60d882e7d3d240cfff6dd57b2`），`hdiutil verify` VALID。E2E 新增拖动浮层、Esc 取消、中央停留前后断言、24px 拖出滞回、pointerdown 即进入退场动画、入退场动画名等断言。

### 4.2.5 边缘自动翻页、多选批量拖动、文件夹源位展开与拖拽偏移修复

- **拖拽图标下移修复**：根因是 `drag-ghost` 渲染在 `.pages-track` 内，而 `.pages-track` 有 `transform: translate3d(...)`，形成 fixed 定位包含块，叠加顶栏 84px 高度；改为 `createPortal(..., document.body)`，并在 pointerdown 记录“指针 − 源图标中心”偏移，浮层图标中心按源图标原位跟随（E2E 断言中心误差 ≤1.5px）。
- **拖拽边缘自动翻页**：`LauncherGrid.onDragPointerMove` 上报指针；App 在无 tile 目标且距左右边缘 ≤72px 时显示 `.drag-edge-indicator`，停留 420ms 后 `goToPage` 翻页，清空旧落点并通过 `dragResetSignal` 重置源网格目标；源页 pointer capture 继续派发，跨页 tile 用 `resolveExternalEntry` 从全局 `dragEntryLookup` 解析，支持跨页 before/after 投放。E2E 验证右边缘自动翻到第 2 页并把源应用拖到新页目标之前。
- **多选批量拖动**：⌘/Ctrl 点击应用或自定义文件夹切换选择态（`aria-pressed`、蓝色描边 + ✓、底栏“已选择 N 项”）；拖动已选项时批量携带并在浮层显示数量徽标 `2`；松开后 `reorderTokens` 按原相对顺序整体插入目标前后，多选全部为应用时可批量新建文件夹或加入已有自定义文件夹（`PendingFolderState.memberIds/appNames`）；Esc 优先清空选择。E2E 验证 ⌘ 多选两个应用、拖动数量徽标、一起移动到目标之后并清空选择。
- **文件夹源位置展开/收回**：打开文件夹记录 `.tile-icon-wrap` 矩形；`useLayoutEffect` 中用 Web Animations FLIP（`transform-origin: 0 0`、translate+scale、opacity）把卡片从源图标矩形放大到居中弹窗；关闭时反向动画 190ms 后卸载并恢复焦点；`prefers-reduced-motion` 跳过动画。E2E 断言打开首帧关键帧、关闭 `.is-closing` 关键帧和最终焦点。
- **验证**：`npm run typecheck` 0 error；Vitest **73/73**；Rust `cargo test` **42/42**；E2E **109/109**；`npx tauri build` 成功（`.app` 4.19 MiB，DMG 2.90 MiB，SHA-256 `dfe1d78d7fe8d947742f0a42e682b8f1637b85a60d882e7d3d240cfff6dd57b2`），`hdiutil verify` VALID。

### 4.2.6 i18n 重构与 9 语言即时切换

- 新增 `src/lib/i18nCore.ts`（9 种语言字典 + 类型安全 `MessageKey` + 插值 `translate` + `categoryLabel`）与 `src/lib/i18n.tsx`（`I18nProvider/useI18n` 上下文）；所有界面文案从组件/App/ContextMenu/Dialogs/SearchBar/Toasts/LauncherGrid 抽离为 key，`document.documentElement.lang` 同步设置。
- 语言列表固定 9 种：简体中文、English、Deutsch、Français、Español、Italiano、한국어、Русский、Português（`pt-BR`），不包含日文；设置→外观中新增“界面语言”下拉框，切换时 `settings.language` 变化驱动 Provider 即时重渲染主界面、设置内容、右键菜单、对话框与 Toast，并写入 `state.json`（旧配置无该字段时默认 `zh-CN`，非法/日文值回退默认）。
- `Settings` 类型新增 `language: LanguageCode`；`mergeSettings` 校验持久化语言；`suggestFolderName` 与自动分类文件夹名按当前语言生成本地化名称（如英文 Developer Tools / 德文 Neuer Ordner）；`platformLabel/revealLabel` 支持 locale 参数；API 浏览器演示错误也随当前语言翻译。
- **验证**：`npm run typecheck` 0 error；Vitest **73/73**（新增 i18n 4 项：9 种语言且无日文、9 语言翻译与插值、持久化/非法回退、文件夹默认名本地化）；E2E **109/109**（新增设置语言下拉 9 项无日文、切英语 Settings/Search apps 即时更新、切德语 Einstellungen/Apps suchen、切回中文并持久化）；Rust **42/42**；`npx tauri build` 成功（DMG SHA-256 `dfe1d78d7fe8d947742f0a42e682b8f1637b85a60d882e7d3d240cfff6dd57b2`），`hdiutil verify` VALID。

### 4.2.7 应用名称 i18n（macOS bundle 本地化）

- 根因：历史 i18n 只覆盖界面/设置文案，应用名称仍直接取 `Info.plist` 根字典的 `CFBundleDisplayName/CFBundleName`（通常英文），未读取 app bundle 内的本地化资源。
- 后端：`AppEntry` 新增 `localizedNames: HashMap<String,String>`（camelCase 序列化）；`apps/macos.rs` 读取 `Contents/Resources/InfoPlist.loctable`（现代系统 app 的 locale→名称字典，如 Calculator 的 zh_CN=计算器/de=Rechner/fr=Calculatrice）以及 `<locale>.lproj/InfoPlist.strings`（部分旧式/第三方 app，如 Safari 的 zh_CN=Safari浏览器；非 binary 旧式 strings 用系统 `plutil -convert xml1` 兜底），按 9 种 UniLaunch 语言代码映射 Apple locale 键（zh_CN/zh-Hans、en*/Base、de、fr、es、it、ko、ru、pt_BR/pt 等）。
- 前端：`AppEntry` 增加可选 `localizedNames`；`displayName(app, settings)` 优先级为“用户自定义重命名 > localizedNames[当前语言] > bundle 原名”；搜索同时匹配本地化名与原始名（中文界面仍可搜英文原名）；设置中隐藏应用列表也使用本地化名称；浏览器演示数据为系统应用补充中文名用于 E2E/预览。
- 修正范围（根据第二轮反馈）：恢复“系统与第三方尽量显示中文/本地化名”，同时在扫描结束后统一做同名消歧：`resolve_localized_name_collisions` 对 9 种语言分别分组，系统应用/默认名称更短者优先保留基名，其余应用从默认名称差异提取后缀并过滤 `Export/App/Copy/Beta` 等通用词（为空时回退 bundle id 尾段或父目录）。本机 `WeChat.app`（默认 WeChat，本地化 zh-Hans=微信）与 `WeChat-SIP.app`（默认 WeChat SIP Export，本地化 zh-Hans=微信）现在显示为 **微信** 与 **微信 SIP**；`wechatwebdevtools.app` 显示 **微信开发者工具**；Activity Monitor/Safari/Calculator 等系统应用继续按语言本地化。
- 验证：Rust 42/42（新增 Calculator `InfoPlist.loctable`、Safari `.lproj/InfoPlist.strings`、真实 WeChat/WeChat-SIP 同名消歧为 微信/微信 SIP 3 项测试）；Vitest 72/72（新增 localizedNames 系统应用显示/第三方保留默认名/重命名优先/中英文搜索）；E2E 102/102（中文断言 Activity Monitor→活动监视器、切英语恢复 Activity Monitor、切回中文恢复中文）；`npx tauri build` 成功（DMG SHA-256 `dfe1d78d7fe8d947742f0a42e682b8f1637b85a60d882e7d3d240cfff6dd57b2`），`hdiutil verify` VALID。

### 4.2.8 移动应用与排序策略优化

- **LaunchOS 对照**：LaunchOS 通过 NSDraggingSession + `LaunchpadDraggingItem/LaunchpadMultiDrag/DragCardView/LaunchpadDragCountBadge/DragOverlayView` 实现拖动预览；字段 `isCommittingDragOrder/lastSortPoint/lastSortPage/usageFrequencyDirection/fillEmptySlots/sortBy/sortOrder/dateAdded/lastOpenedDate` 对应实时预览排序、跨页拖拽、使用频率/最近使用/名称/手动等排序；官方明确“Preview animations update continuously while sorting by drag”“Reduce line jumping/misfires/position jumps”，并提供“Most Used / Least Used / Recent / Date Added / Name”排序。
- **实时预览排序（FLIP）**：`LauncherGrid` 根据当前有效落点（before/after，且非中央合并停留期）立即用预览顺序渲染，拖动未松手时其它应用平滑让位；`useLayoutEffect` 记录每个 `tile-slot` 的 `offsetLeft/offsetTop`，用 WAAPI `translate3d` 180ms 回弹到新格位；松手提交顺序与预览一致，Esc 取消后反向动画恢复原顺序。
- **防漂移/防抖动**：拖动开始时记录所有格子的原始矩形，指针优先按固定原始格位命中（实时预览 DOM 换位不会改变命中结果，解决“目标随 DOM 移动而跳位”）；中央合并停留期间不做排序预览；自动翻页后源页非活动页时跳过旧页格位并用 `elementFromPoint + resolveExternalEntry` 命中新页；窗口捕获阶段监听 pointermove/up/cancel，即使源节点换位导致 WebKit 释放 pointer capture 也不中断拖动。
- **排序策略**：新增 `sortBy: 'frequency'`“最常使用 / Most used”，按使用次数降序 → 最近使用时间 → 名称稳定排序；保留 default/name/recent/custom，9 语言字典新增 `sort.frequency`；拖放落点与当前顺序一致时 `reorderTokens` 直接返回，不写设置、不强制切换 custom；多选批量/实时预览保持相对顺序。
- **验证**：`npm run typecheck` 0 error；Vitest **73/73**（新增 frequency 排序测试）；Rust **42/42**；E2E **109/109**（新增拖动中未松手实时预览 Figma/Firefox 换位、Esc 取消恢复原顺序断言，原有跨页/文件夹/多选拖拽全部回归）；`npx tauri build` 成功（DMG SHA-256 `dfe1d78d7fe8d947742f0a42e682b8f1637b85a60d882e7d3d240cfff6dd57b2`），`hdiutil verify` VALID。

### 4.2.9 磨砂玻璃背景效果

- `App` 在 `.backdrop` 中新增 `.wallpaper-frost` 层并计算 `--wall-frost = clamp(backgroundBlur / 18, 0, 1)`：默认 16px 时强度约 0.89，0px 完全关闭，与“背景磨砂”滑块实时联动。
- CSS 使用四层渐变（冷白顶部雾面高光、冷蓝侧向光、底部暗角、斜向玻璃反光）+ `.wallpaper-frost::before` 低透明度软光 SVG `feTurbulence` 云絮霜纹（`mix-blend-mode: soft-light`）；不使用全屏额外 `backdrop-filter`/`filter`，保持拖拽与弹簧翻页合成性能。
- 验证：E2E **109/109**（新增 `.wallpaper-frost` 不透明度、径向渐变与霜纹 data URI 断言）；Vitest 73/73；Rust 42/42；`npx tauri build` 成功（DMG SHA-256 `dfe1d78d7fe8d947742f0a42e682b8f1637b85a60d882e7d3d240cfff6dd57b2`），`hdiutil verify` VALID。

### 4.2.10 文件夹内部排序保持打开、不重播展开动画

- 根因：`useLayoutEffect` 的文件夹 FLIP 展开动画依赖 `[openFolderId, activeFolder]`；内部拖动排序更新 `customFolders` 后 `activeFolder` 是新对象引用，导致整个弹窗从源图标位置重新播 280ms 展开动画，观感像重新打开。另补强松手前按最终坐标再解析落点，避免实时预览/连续事件下提交旧目标。
- 修复：展开 FLIP effect 仅依赖 `openFolderId`（仅切换文件夹时触发），内部排序只更新文件夹成员顺序与网格 FLIP 让位，弹窗 DOM、滚动位置和打开状态保持；文件夹排序后仍写回 `customFolderIds/appIds` 持久化。
- 验证：E2E **109/109**（新增文件夹内部 Linear 拖到 Obsidian 前：断言弹窗同一 DOM 节点 `dataset.persist=kept`、首项更新为 Linear、`card.animate` 调用次数为 0、持久化顺序生效；连续两次完整 E2E 通过）；Vitest 73/73；Rust 42/42；`npx tauri build` 成功（DMG SHA-256 `dfe1d78d7fe8d947742f0a42e682b8f1637b85a60d882e7d3d240cfff6dd57b2`），`hdiutil verify` VALID。

### 4.2.11 移除石墨壁纸，改为透明磨砂效果

- 壁纸枚举 `graphite` → `frosted`；设置外观壁纸列表第 4 项改为“透明磨砂 / Clear Frost / Klarer Frost / Givre clair / Escarcha clara / Gelo trasparente / 투명 프로스트 / Прозрачный иней / Vidro fosco”（9 语言字典同步）；旧 `state.json` 中 `wallpaper:"graphite"` 自动迁移为 `frosted`。
- macOS 真透明：`tauri.conf.json` 窗口 `transparent: true`、移除不透明 `backgroundColor`、启用 `macOSPrivateApi`，`Cargo.toml` 使用 `macos-private-api` 特性；`lib.rs` 在 WebView 下方安装原生 `NSVisualEffectView`（material `UnderWindowBackground` / BehindWindow / Active），并把 WebView 移入该容器，窗口 `setOpaque:false` + 清空背景色，桌面壁纸经 WindowServer 实时模糊透出。
- CSS：`[data-wp="frosted"]` 变量为透明，`.wallpaper-frost` 冷白雾面/霜纹与 `.wallpaper-shade` 叠加其上；其他三套壁纸继续绘制不透明背景，不影响显示。浏览器预览通过 `.app[data-runtime="web"][data-wp="frosted"] .backdrop` 模拟桌面渐变承载磨砂观感；缩略预览同步换成磨砂玻璃样式。
- **真机实测**：用户当前原壁纸为 `graphite`，重启新构建后 `state.json` 自动变为 `wallpaper:"frosted"`；真实窗口截图显示桌面壁纸经透明毛玻璃模糊透出，系统图标与中文应用名清晰可见。
- 验证：`npm run typecheck` 0 error；Vitest **73/73**（settings 迁移测试新增 graphite→frosted）；Rust **42/42**；E2E **109/109**（新增壁纸 4 项含透明磨砂且无石墨、透明 backdrop 背景透明与浏览器预览承载层断言）；`npx tauri build` 成功（DMG SHA-256 `dfe1d78d7fe8d947742f0a42e682b8f1637b85a60d882e7d3d240cfff6dd57b2`），`hdiutil verify` VALID。

### 4.2.12 透明磨砂参数栏与原生桌面清晰度

- **根因**：原透明磨砂把原生 `NSVisualEffectView` 固定为全强度、前端霜雾遮罩默认约 0.89，背景窗口/文件的轮廓被雾面掩盖；用户需要可选参数并能自动调节。
- **设置模型**：`Settings` 新增 `frostAuto`（默认 `true`）、`frostOpacity`（0–100，默认 30）、`frostClarity`（0–100，默认 55）；`mergeSettings` 校验并钳制持久化值，旧配置缺省时自动补全默认。`src/lib/frost.ts` 的 `autoFrostValues/effectiveFrostValues` 负责自动与手动计算（自动磨砂浓度随“背景磨砂”滑块从 14%→50% 联动，清晰度取平衡值 55%）。
- **参数栏**：设置→外观仅在壁纸选中“透明磨砂”时显示“透明磨砂参数”面板；含“自动调节”开关、磨砂浓度滑杆与桌面清晰度滑杆及 9 语言提示。自动模式下两滑杆禁用并显示自动参数；关闭自动后保留当前自动值可手动调整；重新开启自动立即恢复联动值。
- **前端变量**：透明磨砂下 `--wall-frost = frostOpacity / 100`、`--wall-shade = 0.35 + (1 - frostClarity / 100) * 0.35`，其他壁纸保持原背景磨砂逻辑。
- **原生清晰度**：`lib.rs` 把毛玻璃层与 WebView 放入独立容器（子视图顺序 `[NSVisualEffectView, WebView]`），新增 Tauri 命令 `set_frosted_clarity(clarity)` 按 `alpha = 1 - clarity / 100 * 0.8` 调整 `NSVisualEffectView.alphaValue`，在不影响前端文字/图标透明度的前提下让背后的窗口与文件轮廓可调；`api.ts` 暴露 `setFrostedClarity`，`App` 在透明磨砂模式下随有效清晰度同步。
- **真机实测**：运行新打包 `UniLaunch.app` 后，透明磨砂截图中可清晰看到背后窗口/文字轮廓；参数面板显示“自动参数：磨砂浓度 30% · 清晰度 55%”，滑杆与开关在自动/手动间正常切换。
- **验证**：`npm run typecheck` 0 error；Vitest **76/76**（新增 `frost.test.ts` 3 项：自动联动、手动钳制、持久化合并）；Rust **42/42**；E2E **112/112**（新增透明磨砂面板默认自动/禁用态、关闭自动调 68%/82% 即时反映到 CSS 变量并持久化、重开自动恢复 30% 断言）；`npx tauri build` 成功（DMG SHA-256 `944b34f788466199ff00eb8355a8581bc25f6b980d63ab4dc1608100b9c28710`），`hdiutil verify` VALID。

### 4.2.13 首次显示界面卡顿修复

- **复现与测量**：临时性能探针（验证后已全部移除）显示首次呼出时 `window-focus` 立刻触发 `scanApps({force:true})`，耗时约 1.2s 并回传 154 个应用的 4.55 MB 图标数据；首屏 reveal 的 rAF 帧间隔出现 155ms/144ms 长帧。Rust 扫描基准 1.09s，其中 435ms 重复解码全部已缓存 PNG，约 284ms 来自 96 次启动 `/usr/bin/plutil` 解析旧式 `.strings`。
- **焦点刷新**：`lastAutoRefreshRef` 改为扫描完成时记录；焦点刷新冷却 30s，且延迟 1100ms 到整窗入场结束后才在后台静默执行，结果用 `startTransition` 应用；隐藏窗口时取消待执行定时器。首次呼出不再重扫。
- **首屏渲染**：`requestIdleCallback` 不可用时不再 320ms 一次性挂载全部页面，改为首屏 1100ms 后每 320ms 用 `startTransition` 逐页预挂载；首次显示动画移除整页 `.stage` 的 transform/opacity 动画（整窗原生 alpha 淡入仍保留），只让顶栏/底栏做轻量入场；`playWindowAnimation` 仅在连续动画切换时强制 reflow，首次显示不强制整页重排。
- **原生窗口**：`apply_launcher_window` 先比较当前 `NSWindow.frame` 与 `NSScreen.frame`，已重合时跳过重复 `setFrame:display:`，避免每次唤出触发 WebView 重排。
- **扫描优化**：图标缓存增加 `_cache_revision=v3`：首次升级审计一次 PNG 非空白，之后新鲜缓存不再逐张解码；旧式 `.strings` 直接解析 UTF-8/UTF-16 与转义，仅罕见语法回退 plutil。基准扫描 1086ms → 431–496ms；释放构建真实首次扫描日志 310–360ms，首次呼出后焦点不再触发扫描；reveal 帧间隔恢复平滑（仅唤醒首帧约 52ms，之后无 >20ms 长帧）。
- **验证**：`npm run typecheck` 0 error；Vitest 76/76；Rust 42/42；E2E 112/112；`npx tauri build` 成功（DMG SHA-256 `3c88faabeb7ca1112287c03d757a0f47ae6b18dde81cb7cf3d6672c3de037ceb`），`hdiutil verify` VALID。

### 4.2.14 LaunchOS 磨砂思路对照与真实模糊/颗粒参数

- **LaunchOS 2.5.1 二进制/资源证据**（只读分析）：应用要求 macOS 26，使用 `NSGlassEffectView`（`OpenedFolderBlurView` 继承它，主界面有 `glassView`/`openedFolderGlassContentView`）提供 Liquid Glass 材质、提亮与折射；偏好键含 `GlassMaterial`、`BackgroundType`、`IsBlurWallpaper`、`WallpaperBlurRadius`；导入 `CIImage`/`CIContext` 并调用 `imageByApplyingGaussianBlurWithSigma:`，配合 `wallpaperLayer`/`standbyWallpaperLayer` 对系统壁纸做独立的高斯模糊。
- **结论**：LaunchOS 把“背景真实模糊半径 / 玻璃材质与着色 / 纹理高光”分层处理；旧 UniLaunch 的“磨砂浓度”只改白色遮罩 opacity、“清晰度”只改原生视图 alpha，观感必然接近亮度调节。
- **本次修正**：`lib.rs` 新增 `set_frosted_blur(blur)`，遍历 `NSVisualEffectView` 内部 `CABackdropLayer` 的 `filters`，定位 `gaussianBlur` CAFilter 并把 `inputRadius` 设为 0–60px（真机探针读到默认 `gaussianBlur 30 / colorSaturate 2.2`，KVC 修改生效）；`set_frosted_clarity` 保留控制原生 alpha/桌面透出。
- **纹理与亮度解耦**：新增 `frostBlur`（0–60px，默认自动 22）与 `frostTexture`（0–100，默认自动 43）；`frostOpacity` 改名“雾面亮度”（仅白雾明暗）、`frostClarity` 改名“桌面透出”。CSS 在透明磨砂下把 `.wallpaper-frost` 父透明度固定为 1，雾面渐变移到 `::after`（opacity=--wall-frost），霜纹 `::before` 与 `.wallpaper-grain` 由 `--wall-texture` 单独驱动，避免颗粒随亮度一起缩放。自动模式按“背景磨砂”滑块计算 blur/texture/opacity；手动模式四项独立可调，9 语言文案同步。
- **真机实测**：真实构建中 `frostBlur=0` 时背后窗口文字清晰可辨；自动模式（22px + 43% 颗粒 + 25% 亮度）呈柔和霜面；设置面板四项滑杆/自动开关正常。浏览器 E2E 断言四项独立变量、父层 opacity=1 与颗粒层 opacity=0.15（纹理 75% 时）。
- **验证**：`npm run typecheck` 0 error；Vitest **76/76**（frost 3 项：自动独立推导、手动四参数钳制、持久化合并）；Rust **42/42**；E2E **112/112**；`npx tauri build` 成功（DMG SHA-256 `3c88faabeb7ca1112287c03d757a0f47ae6b18dde81cb7cf3d6672c3de037ceb`），`hdiutil verify` VALID。

### 4.2.15 默认参数、全壁纸质感面板与首次点击修复

- **需求 1（当前参数为默认）**：以反馈时实际 `state.json` 的透明磨砂参数作为新默认：`frostAuto=false`、`frostBlur=30`、`frostTexture=20`、`frostOpacity=60`、`frostClarity=20`（同时 `backgroundBlur=15` 保留作自动模式内部基准），并默认 `wallpaper='frosted'`；`DEFAULT_SETTINGS`、`frost.test.ts` 同步。
- **需求 2（透明磨砂第一、所有壁纸同项可调）**：`WALLPAPER_OPTIONS/WALLPAPERS` 将透明磨砂置于首位；`SettingsDrawer` 的质感参数面板不再限定 `wallpaper==='frosted'`，四套壁纸均显示“背景模糊 / 磨砂颗粒 / 雾面亮度 / 桌面透出”与“自动调节”开关；移除旧的单一“背景磨砂”滑块避免重复。`App` 对所有壁纸应用同一组 `--wall-blur/--wall-frost/--wall-shade/--wall-texture/--wall-show` 并把真实模糊/透出同步到原生层；CSS 将雾面渐变放入 `::after`、霜纹与细颗粒跟随 `--wall-texture`，`--wall-show` 让非透明磨砂壁纸也支持桌面透出，`.wallpaper` 偏移扩大到 `-80px` 以避免 60px 模糊出现边缘漏色。
- **需求 3（首次点击应用未启动）**：根因是 Tauri/Wry 的 macOS WebView `acceptFirstMouse` 默认 `false`，当启动台窗口可见但未激活（如热键/手势后激活切换间隙或从其他应用切回）时，第一次点击只激活窗口而不进入 WebView。`src-tauri/tauri.conf.json` 主窗口设置 `"acceptFirstMouse": true`；Wry 的 `accept_first_mouse` 传入 `wry_web_view.rs` 的 `acceptsFirstMouse:` 返回 true。
- **真机验证**：启动新构建后，激活 OpenChamber 让 UniLaunch 保持可见但处于非激活态，向计算器图块中心 (1838,187) 发送原生 CoreGraphics `CGEvent` 鼠标按下/抬起；`Calculator` 未运行 → 2.5s 内进程 92209 启动并成为前台，证明第一次真实点击即可启动（测试后已退出 Calculator/App Store）。此前 `System Events` 点击 App Store 也已成功。
- **验证**：`npm run typecheck` 0 error；Vitest **76/76**；Rust **42/42**；E2E **113/113**（新增默认顺序/默认值/自动模式/非磨砂壁纸同面板与 `--wall-show`、CSS 模糊及独立纹理断言）；`npx tauri build` 成功（DMG SHA-256 `e9817dc79c5ef4bb529ff4d873661671f08c93d467851c9e714762bf028bbd23`，`hdiutil verify` VALID；DMG 内 `UniLaunch.app`、`Applications -> /Applications`、bundle id `com.unilaunch.desktop`、版本 0.3.0 均已回读；ad-hoc 签名，未公证）。

### 4.2.16 默认质感参数校正为确认截图值（0.3.1）

- **需求**：把默认值设为截图确认值：背景模糊 20px、磨砂颗粒 30%、雾面亮度 51%、桌面透出 20%。
- **变更**：`DEFAULT_SETTINGS` 更新为 `frostAuto=false`、`frostBlur=20`、`frostTexture=30`、`frostOpacity=51`、`frostClarity=20`（`backgroundBlur=15` 保留作自动模式内部基准，默认壁纸仍为 `frosted`）；`frost.test.ts` 默认值与持久化默认回退断言、E2E 默认滑块值/文案断言同步更新；版本号升级 **0.3.1**（`package.json`、`package-lock.json`、`Cargo.toml`、`Cargo.lock`、`tauri.conf.json`、浏览器 `api.ts` 回退版本、README、发布说明）。
- **验证**：`npm run typecheck` 0 error；Vitest **76/76**；Rust **42/42**；E2E **113/113**；`npx tauri build` 成功；DMG `UniLaunch_0.3.1_aarch64.dmg`（3,104,119 bytes，SHA-256 `7c4a5b7a2d557b34e348cd8acefc330a9fca26c780d991560c83a995d3edd377`），`hdiutil verify` VALID。

### 4.2.17 刘海屏/菜单栏安全区适配（0.3.2）

- **问题**：本机屏幕 2056×1329，`NSScreen.safeAreaInsets.top=38pt`，`auxiliaryTopLeftArea=(0,1291,918,38)`、`auxiliaryTopRightArea=(1138,1291,918,38)`（中间 220pt 为刘海区）。旧顶栏总高 84px、内容约从 y=22 开始，居中搜索框顶部落在刘海区域内，导致搜索栏上半截被遮住/无法完整显示。
- **后端**：`RuntimeInfo` 新增 `safeTop`；macOS `screen_safe_top` 读取当前窗口所在 `NSScreen.safeAreaInsets`（旧系统不支持选择器时回退 0，并钳制 0–120）；`runtime_info` 返回实际安全区高度，前端启动/焦点刷新时同步。
- **前端**：`App` 写入 `--safe-top` 并传给 `computeLayout`；`layout.ts` 新增 `safeTop` 并在可用高度中扣除（120px 下限保护），自动/手动行列会同步适配。CSS `.topbar` 高度改为 `calc(84px + var(--safe-top))`、顶部 padding 改为 `calc(20px + var(--safe-top))`，窄屏断点同样叠加；搜索框整体下移 `safeTop`，无刘海屏（safeTop=0）行为不变。
- **验证**：`npm run typecheck` 0 error；Vitest **77/77**（新增 1440×500 + 38px 刘海安全区自动行数 3→2、预算包含 safeTop 断言）；Rust **42/42**；E2E **114/114**（新增注入 `--safe-top:38px` 后顶栏 84→122px、搜索框 top≥38 / bottom≤122 且完整在刘海下方断言）；`npx tauri build` 成功，DMG `UniLaunch_0.3.2_aarch64.dmg`（3,103,644 bytes，SHA-256 `58a64eb34a7ad5115fe48f553acecca7faf82e73cabf980de57c8b9c3240864f`），`hdiutil verify` VALID；真机新构建截图确认搜索栏完整显示在刘海下方。版本同步升至 **0.3.2**。

### 4.2.18 自动调节默认效果对齐用户确认值（0.3.3）

- **根因**：`Settings` 的 `frostAuto=true` 会走 `autoFrostValues(backgroundBlur)`，旧公式在 `backgroundBlur=15` 得到 21px / 43% / 24% / 55%，导致已开启自动调节的配置显示效果偏离截图确认的手动默认值 20px / 30% / 51% / 20%。
- **修复**：`autoFrostValues` 固定返回截图确认预设 `{ blur:20, texture:30, opacity:51, clarity:20 }`，不再受旧隐藏字段 `backgroundBlur` 影响；自动与手动默认效果完全一致，手动关闭自动后仍可逐项独立调整。E2E 自动模式检查滑块值/自动文案/`--wall-frost=0.510`/`--wall-texture=0.300`；暮色壁纸默认透出断言 `--wall-show=0.890`。
- **验证**：`npm run typecheck` 0 error；Vitest **77/77**；Rust **42/42**；E2E **114/114**；`npx tauri build` 成功；DMG `UniLaunch_0.3.3_aarch64.dmg`（3,104,583 bytes，SHA-256 `706ca0e246ac0af2dcb9ebaf83c6d35f866e6cbfcbd24c5d56240dcb45476c3a`），`hdiutil verify` VALID。版本同步升至 **0.3.3**。

### 4.2.19 默认雾面亮度修正为 50%（0.3.4）

- **校正**：用户最终确认默认值为背景模糊 20px、磨砂颗粒 30%、**雾面亮度 50%**、桌面透出 20%；`DEFAULT_SETTINGS.frostOpacity` 与 `autoFrostValues` 固定预设的 opacity 同步由 51 改为 50，E2E 默认值/自动文案/`--wall-frost=0.500` 及文档同步。
- **验证**：`npm run typecheck` 0 error；Vitest **77/77**；Rust **42/42**；E2E **114/114**；`npx tauri build` 成功；DMG `UniLaunch_0.3.4_aarch64.dmg`（3,104,414 bytes，SHA-256 `af64e0d8f293a025ca3e03f07aee5bcfadcd9fe3bb6f8ff2b734509d5a50b7bd`），`hdiutil verify` VALID；版本升至 **0.3.4**。

### 4.2.20 默认磨砂质感优化为“似显非显”（0.3.5）

- **分析**：0.3.4 的默认 20px / 30% / 50% / 20% 在深色桌面/深色主题下仍可辨认背景窗口文字，原因是 20px 模糊半径偏小且 `桌面透出 20%` 对应原生毛玻璃 alpha=0.84（约 16% 原始桌面高对比透过）。用户目标是“桌面应用朦胧显示、似显非显”。
- **优化值**：真实模糊半径由 20→**30px**，磨砂颗粒 30→**34%**，雾面亮度 50→**55%**，桌面透出 20→**14%**（原生 alpha 0.888，原始清晰桌面透过约 11%，暗角略增强）。同时 `DEFAULT_SETTINGS` 与固定自动预设 `autoFrostValues` 同步为 `30 / 34 / 55 / 14`，自动/手动默认一致。
- **验证**：`npm run typecheck` 0 error；Vitest **77/77**；Rust **42/42**；E2E **114/114**（默认滑块、自动预设、`--wall-frost=0.550`、`--wall-texture=0.340`、暮色 `--wall-show=0.923` 断言）；`npx tauri build` 成功；DMG `UniLaunch_0.3.5_aarch64.dmg`（3,104,149 bytes，SHA-256 `1b95f2f50aee4006ca8d672164927e8e73f9d82245819cb171167bab35ca0c3d`），`hdiutil verify` VALID；版本升至 **0.3.5**。

### 4.2.21 应用悬停动画与拖动光标（0.3.6）

- **参考 LaunchOS**：LaunchOS 使用原生 tracking area 的 hover 状态，悬停仅做短促图标缩放，光标 hover 时保持普通箭头，真正拖拽时使用抓取手型；结合本地实现定位到旧版 `.tile.is-draggable { cursor: grab }` 导致悬停即出现手型，且 220ms 回弹过渡使连续划过图标时切换不够及时。
- **修复**：`.tile` 默认 `cursor: default`，移除 `is-draggable` 的手型光标；根节点 `is-dragging-item`（拖动超过 5px 后）下 `.app`、所有 `.tile` 统一 `cursor: grabbing`，松手/Esc 恢复普通箭头。悬停热区改为 `.tile-slot:hover`（整格），排除拖动中的悬停动画；进入 `130ms ease-out`、离开 `110ms ease-out`（原 220ms 回弹），`--motion-hover=130ms`、`--motion-hover-out=110ms`。编辑模式与 reduced-motion 选择器同步更新。
- **验证**：`npm run typecheck` 0 error；Vitest **77/77**；Rust **42/42**；E2E **117/117**（新增悬停 130ms/普通箭头、跨应用即时切换、拖动才 grabbing、取消恢复 default 断言）；`npx tauri build` 成功；DMG `UniLaunch_0.3.6_aarch64.dmg`（3,104,615 bytes，SHA-256 `b8a04a3edda6861e152e331ace15f2445705b1ee566f3f2b5357ba9c587e0d8d`），`hdiutil verify` VALID；版本升至 **0.3.6**。

### 4.2.22 图标统一、点击可靠性与启动反馈（0.3.7）

- **图标大小不一（常年电话/密码）**：实测 `Phone.app` 图标 alpha 可见包围盒为 192×192（100%），`Passwords.app` 为约 160×159（83.3%），并排显示电话明显比密码大。Rust 图标缓存新增 `normalize_icon_file`：解码 PNG 为 RGBA，按 alpha>16 求包围盒，按最长边缩放到 160px（192 画布 83.3%）并居中，alpha 预乘双线性采样后写回 PNG；`_icon_normalize_revision=v1` 标记保证旧缓存首次升级归一化一次、之后只处理新生成/过期图标。Rust 新增单测验证全画布与带内边距图标归一化后最长边同为 160、中心 95.5；真机缓存回读：Phone bbox=(16,16)-(175,175) 0.833、Passwords bbox=(16,16)-(174,175) 0.833，中心一致。
- **点击应用偶发失效**：`LauncherGrid` 的 `beginPointerDrag` 不再在 pointerdown 立即读全部格位布局或 `setPointerCapture`，仅记录起点；移动超过 5px 确认拖动后才采集原始格位、计算布局静态抓取偏移并捕获指针。window 捕获阶段 pointerup 对同一图块上的普通左键（含搜索/不可拖动图块）直接 `onActivate` 并拦截补发 click 防重复；Cmd/Ctrl 多选仍走 click 避免与 Mac Ctrl+点击右键菜单冲突；右键/拖动/Esc 保持原逻辑；`acceptFirstMouse` 与 `launchBusyRef` 继续生效。E2E 新增“仅派发 pointerdown→pointerup、无 click”启动断言。
- **启动反馈与顺序**：用户建议“有反馈后再关闭并打开程序”方向合理，但若串行等待动画会额外增加打开延迟。实现改为并行：点击即播放 `launch-feedback` 170ms 一次性下压→弹起+扩散光晕，同时调用 `launchApp`；等待达到最短反馈时长后更新使用统计并 `dismissLauncher()` 隐藏淡出；启动失败不隐藏并提示；`prefers-reduced-motion` 跳过等待。E2E 断言启动时 `.tile-slot.is-launching .tile-icon-wrap` 动画名为 `launch-feedback` 且时长≤0.2s。
- **验证**：`npm run typecheck` 0 error；Vitest **77/77**；Rust **43/43**；E2E **119/119**；`npx tauri build` 成功；DMG `UniLaunch_0.3.7_aarch64.dmg`（3,112,506 bytes，SHA-256 `508650da73766606934e61fb5a98cdad5e3b33233f42241b861210629462c748`），`hdiutil verify` VALID；版本升至 **0.3.7**。

### 4.2.23 系统权限弹窗层级与安装包签名修复（0.3.8）

- **弹窗显示层级**：启动台窗口原为 level25 全屏，点击“授权辅助功能 / 打开系统设置 / 打开触控板设置”后系统授权弹窗与 System Settings 被压在启动台后面。新增 `yield_launcher_for_system_ui`：调用前把 NSWindow 设为 level0 并 `orderBack`；`restore_launcher_window` 在窗口重新获得焦点时恢复全屏层级/位置/alpha（不重复 show/set_focus 防递归）；相关前端按钮增加 1300ms 防重入锁，避免重复打开。
- **旧控制/添加控制找不到图标**：检查发现 Tauri 原包仅二进制 linker-signed：`codesign -dv` 显示 `flags=adhoc,linker-signed`、`Info.plist=not bound`、`Sealed Resources=none`，`codesign --verify --strict` 返回错误“code has no resources but signature indicates they must be present”；且 LaunchServices 数据库积累大量已卸载 DMG 卷的旧 UniLaunch 注册。修复：`tauri.conf.json` 的 `bundle.macOS` 设置 `signingIdentity: "-"`、`hardenedRuntime: false`，Tauri 对整个 .app 执行 ad-hoc 签名并生成 `_CodeSignature/CodeResources`；构建回读 `codesign --verify --deep --strict` 退出 0，`Identifier=com.unilaunch.desktop`、`Info.plist entries=16`、`Sealed Resources version=2 files=1`；DMG 内 .app 同样验证通过。应用启动时调用 LaunchServices `lsregister -f` 刷新当前安装路径注册。旧版 ad-hoc 控制项需用户在系统设置手动删除后点击“+”选择 Applications 内的新版 UniLaunch.app（跨版本稳定授权仍需 Developer ID 签名）。
- **验证**：`npm run typecheck` 0 error；Vitest **77/77**；Rust **43/43**；E2E **119/119**；`npx tauri build` 成功；DMG `UniLaunch_0.3.8_aarch64.dmg`（3,093,115 bytes，SHA-256 `be333b4ea413fc2bfd359925a2bad15a368371348609ec8b7573e17aab5e2793`），`hdiutil verify` VALID；版本升至 **0.3.8**。

### 4.2.24 移除残留的系统 AX 授权弹窗（0.3.9）

- **现象与根因**：用户点击系统弹窗「打开系统设置」后，`universalAccessAuthWarn`（窗口标题“设备控制和数据访问”）仍留在屏幕；该辅助进程自 12/21 起持续存在。macOS 27 的 `AXIsProcessTrustedWithOptions(kAXTrustedCheckOptionPrompt=true)` 提示框在点击打开设置后可能不消失；且启动时 App 会自动调用一次 request，导致残留提示反复出现。
- **修复**：`gesture/macos.rs::request_permission` 改为只查询 `ul_gesture_permission_status()`，不再调用 `AXIsProcessTrustedWithOptions`（移除 bridge 的 `ul_gesture_request_permission`）；启动 effect 不再自动触发 request。设置中「授权辅助功能」按钮检查状态后如未授权，直接调用已降层/后置的 `openGestureSettings()` 打开系统设置面板；Toast 改为“已打开系统设置…”；系统设置/触控板/授权入口统一 1300ms 防重入锁。验证后已终止残留的旧 `universalAccessAuthWarn` 提示进程（保留 System Settings 面板）。
- **真机辅助验证**：检查窗口列表确认 `universalAccessAuthWarn` 窗口已消失，System Settings 的“设备控制和数据访问”面板保持打开；安装版 .app 完整签名校验通过、LaunchServices 图标 1024px 可读。验证：typecheck 0、Vitest 77、Rust 43、E2E 119、`npx tauri build` 成功；DMG `UniLaunch_0.3.9_aarch64.dmg`（3,093,011 bytes，SHA-256 `c2ad8f1a01cc7fc0405cd52af9679e843494c776801b5992a28c9e0756fdbad0`），`hdiutil verify` VALID；版本 **0.3.9**。

### 4.2.25 修复搜索框聚焦时首次点击应用只聚焦（0.3.10）

- **根因**：搜索框默认自动聚焦；应用图块是 `tabIndex=0` 焦点元素，鼠标左键 mousedown 会把焦点从搜索框迁到图块。部分 WebKit 路径下首次点击的焦点迁移吞掉 click/激活，用户看到第一次只把焦点移到应用、第二次才启动。
- **修复**：`LauncherGrid` 图块 `onMouseDown` 对左键 `preventDefault()`，鼠标按下不再抢走搜索框焦点；启动继续由 window 捕获 pointerup 直接 `onActivate`（不依赖 click 合成或焦点变化）；保留搜索框默认聚焦与键盘箭头/Enter/Tab/⌘K 焦点行为。
- **验证**：新增 E2E：聚焦搜索框后单击日历，一次点击 usage=1 且 activeElement 仍为 `.search-input`；总 E2E **120/120**；typecheck 0；Vitest 77；Rust 43；`npx tauri build` 成功；`.app` 与 DMG 内 .app 均通过 codesign；DMG `UniLaunch_0.3.10_aarch64.dmg`（3,092,713 bytes，SHA-256 `77ed83222d7d4b38402a40e48d17f3d2241febde449519ca695f881c3c32ae27`），`hdiutil verify` VALID；版本 **0.3.10**。

### 4.2.26 修复文件夹拖出后剩余成员消失（0.3.11）

- **根因**：自定义文件夹移出成员后，若设置残留 1 成员文件夹，`buildCustomFolders` 仍把最后成员 claim 并折叠，顶层网格就看不到该应用；另外自动解散分支只依赖旧 `customOrder` 中剩余成员 token，旧配置缺 token 时会落到末尾或不可见。
- **修复**：`buildCustomFolders` 将可见成员 <2 的自定义文件夹视为已解散，不 claim 最后成员，让其按原 token 回到顶层网格（支持隐藏成员/旧残留状态）；`handleFolderDropOutside` 自动解散时将缺失的剩余成员 token 补插到文件夹 token 原位置；新增 Vitest 1 成员文件夹自动解散用例、E2E 2 成员文件夹拖出 1 个后移出项与剩余项均在主网格且文件夹消失。
- **验证**：typecheck 0；Vitest **78/78**；Rust **43/43**；E2E **122/122**；`npx tauri build` 成功；完整 `.app` 通过 codesign；DMG `UniLaunch_0.3.11_aarch64.dmg`（3,093,598 bytes，SHA-256 `a73e625e424da0f8ce73ff45d7132dc5deaf346f1c54512ba91ba06ba3fca01d`），`hdiutil verify` VALID；版本 **0.3.11**。

### 4.2.27 焦点环跟随鼠标悬停（0.3.12）

- **根因**：`.tile:focus-visible .tile-icon-wrap` 对鼠标/程序化 focus 也显示白环；点击文件夹后弹窗关闭会把 DOM 焦点还原到文件夹图标，鼠标移开后白环仍残留。
- **修复**：`App` 监听 pointerdown/pointermove/wheel 切换到指针模式（移除 `.is-keyboard-nav`），监听 keydown 切换到键盘模式（添加 `.is-keyboard-nav`）。白色焦点环改为 `.app:not(.is-keyboard-nav):not(.is-dragging-item) .tile-slot:hover .tile-icon-wrap`（鼠标悬停哪个图块就显示在哪个，移开即消失）；DOM 焦点环仅 `.app.is-keyboard-nav .tile:focus-visible .tile-icon-wrap` 显示，避免鼠标操作后残留和键盘模式双高亮；悬停放大与键盘导航原行为不变。
- **验证**：typecheck 0；Vitest 78；Rust 43；E2E **124/124**（新增悬停焦点环 2px、鼠标移开焦点环消失、键盘方向键焦点环显示断言）；`npx tauri build` 成功；.app 通过 codesign；DMG `UniLaunch_0.3.12_aarch64.dmg`（3,092,809 bytes，SHA-256 `9777240881aa8861687f4b6afce6a271a28be8e8eb6317d9e65807fbbd606953`），`hdiutil verify` VALID；版本 **0.3.12**。

### 4.2.28 四指收缩灵敏度调优（本地构建，未发布）

- **排查**：手势 C 桥接 / 状态机自 0.2.4 后未改动；TCC 中 `kTCCServiceAccessibility|com.unilaunch.desktop` 为已允许且 csreq cdhash 与已安装 0.3.11 匹配，不是权限被重置或桥接停收帧。当前判定要求相对跟踪期最大指间距收缩 20%（`pinch_in_ratio=0.80`）才触发，且 1.2s 窗口到点会把已完成的收缩进度清零；自然轻捏（尤其落指较宽或较慢捏合）容易感觉卡阈值/不如系统 Launchpad 灵敏。
- **修复**：`pinch_in_ratio` 0.80 → 0.86（约 14% 收缩即触发；10% 内抖动仍不触发）；超过 1.2s 时若已明显收缩（`spread < max_spread * 0.94`）保留基准与进度，仅轻微漂移才重设基准；单帧手指数抖动容忍 60ms → 80ms；张开阈值保持 1.25 且仍不执行隐藏。
- **验证**：Rust 44/44（新增 14% 轻捏触发、10% 抖动不触发、慢速有意识捏合跨 1.2s 窗口保留进度等用例）；Vitest 78/78；E2E 124/124；typecheck 0；本地 `npx tauri build` 成功，`.app` 通过 codesign，DMG `UniLaunch_0.3.12_aarch64.dmg`（3,092,785 bytes，SHA-256 `33e3d8dee86a766b2838ee9c5dc10825c05bb58c2bd5341948d8665b35988a4e`）。物理四指手感仍需用户实测。

### 4.2.29 应用焦点框按可见图标尺寸内缩（本地构建，未替换安装）

- **问题**：文件夹图标铺满 `--icon-size` 方块，而应用图标缓存把可见主体归一化为 160/192（每边透明留白 1/12），视觉上应用比文件夹小一圈；此前白色焦点环都画在 `.tile-icon-wrap` 整块边界外 5px，因此应用焦点环与文件夹同尺寸、包住透明留白，看起来偏大。
- **修复**：`styles.css` 为 `.tile-icon-wrap` 定义 `--tile-focus-offset` / `--tile-focus-shadow`；`.tile[data-kind="app"] .tile-icon-wrap` 按 `var(--icon-size) * 0.0833333` 内缩焦点环偏移与柔光范围，并用 `inset` 柔光补齐透明留白区域；文件夹保持 5px / 7px 原尺寸。悬停焦点环与键盘焦点环共用同一套变量；悬停放大仍整体缩放。
- **验证**：typecheck 0；Vitest 78/78；Rust 44/44；E2E **126/126**（新增应用焦点环偏移 = 5 − iconSize/12、含 inset 柔光，以及文件夹 5px / 应用更小约 iconSize/6 的对比断言；E2E 中 Chrome 会把 `outline-offset` 取整到 CSS 像素，按整数像素断言）；本地 `npx tauri build` 成功，`.app` 通过 codesign，DMG `UniLaunch_0.3.12_aarch64.dmg`（3,092,823 bytes，SHA-256 `0dba9072f0aab337105030ef41903219dd9bd66e1b963e43b54df2cf7d1b05b5`），`hdiutil verify` VALID。按用户要求未替换 `/Applications/UniLaunch.app`、未提交/推送/发布，等待确认后再替换。

### 4.2.30 DMG 无法拖拽替换的原因与修复（本地构建，已本地替换安装）

- **现象与复现**：DMG 内 `Applications -> /Applications` 软链和图标布局正常（AppleScript 读到窗口 `{10, 60, 670, 460}`、应用 x=180、Applications x=480）；用 CUA 实际拖动时 Finder 弹「此位置已经存在名为 UniLaunch.app 的较新项目 / 替换」，点「替换」后报 **「无法完成此操作，因为项目“UniLaunch.app”正在使用中。」**，图标弹回。根因是 UniLaunch 为了托盘与四指手势常驻后台（窗口隐藏但进程仍占用 bundle），Finder 不能覆盖正在运行的 .app；并非 Applications 链接失效或 DMG 权限问题。
- **修复 1（自动退出）**：新增仅 macOS 的 `installer_watch.rs`，setup 后每 300ms 扫描 `/Volumes` 中新增的含 `UniLaunch.app/Contents/MacOS/unilaunch` 的挂载镜像；发现运行期间新挂载的安装镜像即通过 `app.exit(0)` 正常退出（触发 `RunEvent::Exit` 恢复系统手势），让 Finder 可替换。启动时已挂载的镜像记入初始集合、不触发退出（避免拖入 Applications 后未推出 DMG 就启动被误退）；从 `/Volumes` 内直接启动时也不启用。2 项单测覆盖新挂载检测与初始镜像忽略。
- **修复 2（安装指引）**：`tauri.conf.json` 的 `bundle.macOS.dmg` 增加自定义背景 `assets/dmg-background.png`（660×400，含「安装 UniLaunch / 将应用图标拖到右侧 Applications 文件夹」及「更新时如提示正在使用中请先从菜单栏退出旧版；新版挂载本镜像会自动退出」提示）并显式固定窗口 660×400、应用位置 180/170、Applications 位置 480/170。旧版本升级首次仍可照背景提示手动退出。
- **验证**：Rust **46/46**（新增 2 项 installer_watch 单测）；typecheck 0；Vitest 78/78；E2E 126/126；本地 `npx tauri build` 成功，`.app` 通过 codesign；DMG 内 `.background/dmg-background.png` 660×400、`Applications -> /Applications`、`UniLaunch.app` 完整；实机挂载截图确认背景文字与图标完整可见。端到端实测：启动已安装新版（PID 60401）→ `open` 最终 DMG → 约 1 秒内应用自动退出（PID 消失）→ CUA 拖动 UniLaunch.app 到 Applications → 点替换后拷贝窗口完成关闭、无「正在使用中」错误；随后重新启动 `/Applications/UniLaunch.app` 成功。最终本地 DMG `UniLaunch_0.3.12_aarch64.dmg`（3,142,828 bytes，SHA-256 `a4db0cd789d360d133284e565cb37acc9424be89f7cb7105740225ff5e7ad999`），`hdiutil verify` VALID。未提交/推送/发布。

### 4.2.31 0.3.13 发版验证

- **范围**：0.3.13 汇总 0.3.12 悬停焦点环修复 + 0.3.13 应用焦点框内缩、四指灵敏度调优、DMG 拖拽替换修复（安装镜像监听自动退出、自定义背景与固定布局）。
- **最终验证**：`npm run typecheck` 0 error；Vitest 78/78；Rust 46/46；E2E 126/126；`npx tauri build` 成功；`.app` 通过 `codesign --verify --deep --strict`；DMG `UniLaunch_0.3.13_aarch64.dmg`（3,143,107 bytes，SHA-256 `26cfb03952fe18eacfde1506acfce8d903582a907cd276bfbc2f5351d7b77cbe`）通过 `hdiutil verify`；挂载确认 `UniLaunch.app` 版本 0.3.13、`Applications -> /Applications` 与 660×400 `.background/dmg-background.png` 存在。实机端到端已验：0.3.12 运行中挂载 DMG 自动退出、恢复四指手势后拖入 Applications 替换成功并重启。发布目标：GitHub `restyhap/UniLaunch`、Gitee `restyhap/UniLaunch`，tag `v0.3.13`。

### 4.2.32 四指手势无法激活：ad-hoc 签名导致辅助功能授权失效（0.3.14，本地未发布）

- **取证**：`/Library/Application Support/com.apple.TCC/TCC.db` 中 `kTCCServiceAccessibility|com.unilaunch.desktop` 的 `auth_value=2`，但 `csreq` 内嵌旧 ad-hoc cdhash `c90cd213f1ca3e05a565c47a8953638e2e562c57`；已安装 0.3.13 实际 designated cdhash 为 `26f15d8f9d2438b742a2f3a1f284e08b2e837da6`，macOS 因此不再把当前构建视为已授权（`AXIsProcessTrusted=false`），四指监听无法激活界面。
- **根因**：每次 `tauri build` 使用 `signingIdentity: "-"`（ad-hoc）都会改变 cdhash，而 TCC 记录绑定旧 cdhash；用户必须删除旧条目再重新添加当前 `.app`，每次升级都会复发。
- **修复 1（稳定签名）**：本机存在有效 `Apple Development: restyhap@hotmail.com (R5WRT42QS6)` 证书；`src-tauri/tauri.conf.json` 的 `bundle.macOS.signingIdentity` 改为证书 SHA-1 `430E8DA2738A81033B6404B275B7F61F95E4BC93`。`npx tauri build` 日志确认 `.app` 与 `.dmg` 均按该身份签名；`codesign -d -r-` 指定要求为 `identifier "com.unilaunch.desktop" and anchor apple generic and certificate leaf[subject.CN] = "Apple Development: ..." ...`（TeamIdentifier `VM77YK28CD`），不再绑定 cdhash，后续同证书构建可复用同一条 TCC 授权。未使用 Developer ID、未公证；从旧 ad-hoc 版本切到新签名需用户手动在辅助功能里移除旧条目并加入当前 `/Applications/UniLaunch.app` 一次（无法由程序代替系统授权）。
- **修复 2（授权后自动重挂监听）**：`gesture/macos.rs` 的 `RuntimeState` 记录 `last_trusted`；`status()` 调用 `sync_listener_with_permission()`，未授权时启动的监听器在授权变为 granted 后自动 `stop_listener()/start_listener()` 重新注册设备，撤销时只标记；新增 `permission_sync_action` 2 项单测。`App.tsx` 在未授权且设置抽屉关闭时每 2 秒轻量轮询状态，授权后无需重启或重新打开设置。
- **验证**：typecheck 0；Vitest 78/78；Rust **48/48**；E2E 126/126；`npx tauri build` 成功；`.app` 与 DMG 均通过 `codesign --verify --deep --strict`，签名身份读回 Apple Development；DMG `UniLaunch_0.3.14_aarch64.dmg`（3,165,403 bytes，SHA-256 `c05d126267a60f7cf5296b1b916506d415d0fcc1146cdc39b1ef4bf21e424a5f`）`hdiutil verify` VALID；挂载确认版本 0.3.14、`Applications -> /Applications`、660×400 背景与 DMG 内 `.app` 签名通过；运行中挂载 DMG 会自动退出并被重启成功。**物理四指手势在用户重新授权当前应用后仍需真人验收**；本地构建未发布（已发布最新版仍为 0.3.13）。

### 4.2.33 首次启动权限弹窗与「去设置」隐藏启动台（0.3.15，本地未发布）

- **需求**：初次启动检测辅助功能权限；未授权显示独立弹窗；点击「去设置」先隐藏 UniLaunch 界面，再打开对应的系统辅助功能设置页；授权后提示自动隐藏。
- **实现**：`PermissionDialog.tsx`（`role=alertdialog`，默认聚焦「去设置」，Tab 在两按钮间循环，Esc/遮罩/「稍后」关闭；9 种语言新增 `permission.*` 文案）；`App.tsx` 启动读取权限后由 `shouldPromptGesturePermission` 判定是否弹窗，`shouldDismissGesturePermissionPrompt` 在权限 granted 或关闭手势时自动收起；移除原启动权限 Toast。Rust `open_gesture_settings` 改为先 `hide_main_window(&app)`（保留正常退场动画与托盘/手势常驻）再 `gesture::open_privacy_settings()` 打开系统设置；`request_gesture_permission` 不再降层窗口；窗口重新显示/focus 时同步权限状态。
- **验证**：typecheck 0；Vitest **80/80**（新增 `gesturePermission.test.ts` 2 项弹窗判定用例）；Rust 48/48；E2E 126/126；`npx tauri build` 成功；`.app` 与 DMG 通过 codesign；DMG `UniLaunch_0.3.15_aarch64.dmg`（3,167,692 bytes，SHA-256 `f9a781a964dff3e92bda6874f100e5e40a4843ad218bc13a16d9abc2fd0d9200`）`hdiutil verify` VALID。实机无权限启动：截图确认权限弹窗正确显示在启动台上方；AppleScript 触发「去设置」后，UniLaunch 窗口隐藏（on-screen 无 UniLaunch 窗口、进程仍在），前台切换到系统设置并直接定位到「设备控制与数据访问」权限列表（UniLaunch 开关待用户开启）。授权后自动隐藏/重挂逻辑由单测与状态同步实现覆盖；本轮未代替用户开启系统权限。

### 4.2.34 文件夹弹窗随成员数自适应的方阵宽度（0.3.16）

- **实现**：`layout.ts` 新增 `folderColumnCount`（`ceil(sqrt(count))`，上限 12 列）与 `computeFolderLayout`；`App.tsx` 文件夹弹窗布局改为按 `activeFolder.apps.length` 调用它（不再用固定 760px 宽度的 `computeLayout`）。9→3×3、16→4×4、25→5×5、10→4×3、17→5×4、26→6×5；每个格子仍使用 `cellW = icon + 44` 与原有列/行间距。宽度随列数自然增长，默认 `md` 图标下 3×3/4×4/5×5 网格约 398/540/682px；卡片 `max-width` 760px → `min(1400px, 100vw-64px)`，`max-height` 640px → `min(84vh, 860px)`；窄窗口或超大文件夹先缩小图标，仍超出再夹紧列数，多余高度在弹窗内滚动。
- **验证**：typecheck 0；Vitest **83/83**（新增 3 项 `computeFolderLayout` 用例：9/16/25 方阵行列、宽度递增、窄窗口夹紧）；Rust 48/48；E2E **127/127**（新增 3 成员文件夹打开后 `--cols=2`、实际 2 行且卡片宽度 <760px 断言）；`npx tauri build` 成功；`.app` 通过 codesign；DMG `UniLaunch_0.3.16_aarch64.dmg`（3,167,073 bytes，SHA-256 `9512b50a2f43a8e6849a0b99d109f2f7cd75773c50008b45a85f6c492128aa90`）`hdiutil verify` VALID。已本地替换安装 `/Applications/UniLaunch.app` 0.3.16 并启动。

### 4.2.35 Dock 图标点击展开与开机自动启动（0.3.17）

- **Dock 点击**：`RunEvent::Reopen` 改为始终 `show_main_window`；新增 `dock_activate.rs` 监听 `NSApplicationDidBecomeActiveNotification`（主队列），窗口隐藏时点击 Dock/激活应用即显示并聚焦；`--autostart` 登录后台启动后 2 秒内忽略激活，避免开机自启弹出全屏界面。实机：隐藏 UniLaunch 后用 Dock UI 元素点击，窗口恢复 on-screen（2056×1329、layer 25）并截图确认界面展开。
- **开机自动启动**：接入 `tauri-plugin-autostart`（LaunchAgent 模式，`--autostart` 参数；macOS 生成 `~/Library/LaunchAgents/UniLaunch.plist`），后端新增 `autostart_enabled` / `set_autostart_enabled` 命令；设置 →「启动」新增开关与 9 种语言文案；登录启动仅后台托盘/手势常驻，不主动弹窗。实机 LaunchAgent plist 已生成（ProgramArguments `/Applications/UniLaunch.app/Contents/MacOS/unilaunch --autostart`、RunAtLoad true），E2E 新增 2 项开关开启/关闭断言。
- **验证**：typecheck 0；Vitest 83/83；Rust 48/48；E2E **129/129**；`npx tauri build` 成功；`.app` 通过 codesign；DMG `UniLaunch_0.3.17_aarch64.dmg`（3,213,998 bytes，SHA-256 `8d0434bb08f9be7666036089a9ed42e505d637d476087f4e1c2e2dfa75c4c839`）`hdiutil verify` VALID；已本地安装 `/Applications/UniLaunch.app` 0.3.17 并运行。未提交/推送/发布。

### 4.2.36 点击搜索栏/顶栏空白处隐藏界面（0.3.18）

- **根因**：空白点击隐藏只绑定在 `<main className="stage">` 的 `onPointerDown`，顶部 `<header className="topbar">` 是 stage 的兄弟节点；点击搜索栏周围顶栏空白处不会命中隐藏逻辑。
- **修复**：顶栏新增 `onPointerDown={handleStagePointerDown}`；空白判定排除交互/内容元素 `.search-field`（输入框、清除按钮、放大镜/快捷键提示）、`.brand-chip` 与设置按钮等，点击顶栏空白立即清空状态并调用 `dismissLauncher()`；点击搜索栏内部控件不会误隐藏。
- **验证**：typecheck 0；Vitest 83/83；Rust 48/48；E2E **131/131**（新增顶栏空白点击隐藏 + 点击搜索栏控件不隐藏断言）；`npx tauri build` 成功；`.app` 与 DMG 通过 codesign；DMG `UniLaunch_0.3.18_aarch64.dmg`（3,215,281 bytes，SHA-256 `a68228a3faec9e2402f0c9dafd37f69dedd7dfce3a5b8bc82d2deeffd56cf26d`）`hdiutil verify` VALID；已本地安装 `/Applications/UniLaunch.app` 0.3.18 并启动。

### 4.2.37 首次通过界面启动 Only Switch 卡死（0.3.19）

- **取证**：已安装 UniLaunch 0.3.18；Only Switch 3.9.2 位于 `/Applications/Only Switch.app`，universal binary、Apple notarized Developer ID（Bo Liu B22726TNGH），但带 `com.apple.quarantine`（Homebrew Cask 安装）。点击后 OnlySwitch 进程已启动（PID 57253），但 UniLaunch 的 `usage` 中无 Only Switch 记录、应用进程在用户强制退出后消失，说明 `launchApp` IPC 未返回。
- **根因**：`launch_app` 是同步 Tauri 命令（非 `async`，按 Tauri 规则在主线程执行并阻塞）；macOS `apps::launch` 用 `Command::new("open").arg(path).output()` 等待子进程退出。新下载带 quarantine 的应用首次打开需 LaunchServices/Gatekeeper 校验，`open` 可能阻塞数秒，主线程被占满，WebView 交互/动画/隐藏逻辑全部冻结，表现即“点击后直接卡死”。
- **修复**：`apps/macos.rs::launch` 改为非阻塞 `spawn()` 启动 `open`，后台线程 `child.wait()` 回收，不再等待首次校验；`lib.rs` 的 `launch_app`、`reveal_app`、`trash_app` 改为 `async` 命令并用 `spawn_blocking` 执行阻塞工作，避免冻结主线程。
- **验证**：typecheck 0；Vitest 83/83；Rust 48/48；E2E 131/131；`npx tauri build` 成功；`.app` 通过 codesign；DMG `UniLaunch_0.3.19_aarch64.dmg`（3,211,310 bytes，SHA-256 `dcf8c4e1c0851b85fcb6e5c8d979c2ae1b75b6d44dcd0581af05281f662a36c2`）`hdiutil verify` VALID；已本地安装 `/Applications/UniLaunch.app` 0.3.19 并启动。

### 4.2.38 底栏/Dock 高度区域空白点击隐藏（0.3.20，本地未发布）

- **根因**：底栏 `.footer` 设置 `pointer-events: none` 且未绑定 `handleStagePointerDown`；点击底栏/Dock 高度空白区域穿透到 `.app` 根节点，不触发隐藏。
- **修复**：`.footer` 改为 `pointer-events: auto` 并绑定 `onPointerDown={handleStagePointerDown}`；排除列表加入 `.pager`（分页圆点按钮仍由 button 排除），点击底栏空白立即隐藏；点击分页圆点/按钮保持原行为。
- **验证**：typecheck 0；Vitest 83/83；Rust 48/48；E2E **132/132**（新增底栏/Dock 高度空白点击隐藏断言）；`npx tauri build` 成功；`.app` 与 DMG 通过 codesign；DMG `UniLaunch_0.3.20_aarch64.dmg`（3,211,943 bytes，SHA-256 `05fa218f0e343d685a1d65955176cefc2f361d5eab55e0e80bdead354ded81c8`）`hdiutil verify` VALID；已本地安装 `/Applications/UniLaunch.app` 0.3.20 并启动。Sidebar Dock 中 UniLaunch 固定于访达后第 2 位（`manualSortOrder=1`）。

### 4.2.39 深色模式磨砂效果优化：明暗两套参数与单一设置界面（0.3.21，本地未发布）

- **策略**：浅色与深色各保存一组磨砂参数（雾面亮度 / 桌面透出 / 背景模糊 / 磨砂颗粒），自动模式按当前生效主题使用预设；手动模式只显示并编辑当前主题那一组，切换主题即读写对应字段，互不覆盖。
- **参数**：浅色预设保持 `55 / 14 / 30 / 34`（亮度 / 透出 / 模糊 / 颗粒）；深色预设 `38 / 20 / 32 / 22`（降低雾面发白与颗粒，略增桌面透出与冷色暗角）。`Settings` 新增 `frostDarkOpacity / frostDarkClarity / frostDarkBlur / frostDarkTexture`，`mergeSettings` 单独校验并钳制，旧配置浅色字段原样保留，深色缺失字段回退独立默认值。
- **实现**：`frost.ts` 新增 `FrostTheme`、`LIGHT_AUTO_FROST / DARK_AUTO_FROST`、`autoFrostValues(theme)` 与按主题读写的 `effectiveFrostValues(settings, theme)`；`App` 按 `effectiveTheme` 计算参数并在强制深浅色时调用新命令 `set_window_appearance` 同步原生 `NSAppearance`（`NSVisualEffectView` 材质一致）；`SettingsDrawer` 显示「主题：浅色/深色」并只写当前主题字段；`styles.css` 为深色单独降低 `.wallpaper-frost::after` 白色高光并加深 `.wallpaper-shade` 暗角；9 种语言补 `frostThemeScope`。
- **验证**：typecheck 0；Vitest **84/84**（含明暗预设、两套手动参数独立读写、非法值钳制、旧配置迁移）；Rust **48/48**；E2E **133/133**（新增浅/深主题分别读取两套滑杆值与 `--wall-frost` / `--wall-texture` 图层同步断言，连续 2 次通过）；`npx tauri build` 成功；`.app` codesign 通过，已本地安装 `/Applications/UniLaunch.app` 0.3.21 并启动；DMG `UniLaunch_0.3.21_aarch64.dmg`（3,212,377 bytes，SHA-256 `11377a7214a1fcac02ec287f9ae1ee7d7f7b80840ffc2602af5fb80e1ca6587c`）`hdiutil verify` VALID。深色系统下实机截屏确认透明磨砂质感。
- **附带**：E2E 修复拖放持久化等待竞态（改为等待自定义顺序实际写入）与删除弹窗 rAF 聚焦时序等待，非产品回归。

### 4.2.40 修复「跟随系统」主题被原生外观强制锁定（0.3.22）

- **根因**：0.3.21 的 `set_window_appearance` 只接受 `light/dark`，`App.tsx` 在 `settings.theme = "system"` 时仍把解析后的 `effectiveTheme` 传给后端并强制设置 `NSAppearanceNameDarkAqua/Aqua`。应用在深色系统启动后窗口被钉死在深色，系统切换到浅色时 `prefers-color-scheme` 不再变化，界面一直停留旧外观。
- **修复**：`set_window_appearance` 改接收 `system/light/dark`；仅显式浅/深色强制 `NSAppearanceNameAqua/DarkAqua`，`system` 时调用 `setAppearance(nil)` 清除窗口覆盖，交还系统决定；前端改传 `settings.theme` 并在切回跟随系统后重读 `prefers-color-scheme`。
- **验证**：typecheck 0；Vitest 84/84；Rust **49/49**（新增 `maps_explicit_themes_and_clears_override_for_system`）；E2E **133/133**；`npx tauri build` 成功；`.app` codesign 通过；DMG `UniLaunch_0.3.22_aarch64.dmg`（3,207,929 bytes，SHA-256 `9e3f08f14a501bdb7d734e73e909ad100611cc79504f577543534c9a2576cdd7`）`hdiutil verify` VALID；已本地替换安装 `/Applications/UniLaunch.app` 0.3.22 并启动，浅色系统下实机截屏确认为白天模式。

### 4.3 点击应用 / 空白隐藏（0.2.2 延续）

- `open -a Calculator` → `open -a TextEdit` → `open Calculator.app` 实测前台依次切换。
- E2E：点击 `.stage` 空白触发 `unilaunch:preview-hide`（+1），点击图块不触发。

### 4.4 布局（0.2.2 延续）

- 自动 8 列；1440×900 下 8×6；手动 10/12 列、8 行及 2056×1215 下 12×8 均通过单测/E2E；图标自动缩小（≥36px）。

## 5. 未验证项与已知限制

- **仍需用户亲手验收**：① 真实 Tauri 窗口的整页横向滑动观感、鼠标拖拽到图标左/右/中央的落点手感、命名弹窗与文件夹持久化；② 在真实 Tauri 窗口右键删除一个非系统应用后，确认它出现在废纸篓且可从废纸篓恢复（自动化已验证底层 NSFileManager 与浏览器预览流程，但未在真实窗口点删用户应用）；③ 四指收缩的命中率/响应速度与是否只唤出 UniLaunch；④ 四指张开应无动作（系统显示桌面已屏蔽）；⑤ 若仍出现第二个启动台，请确认是否由 LaunchOS 或其他手势应用触发；⑥ 真实 Tauri 窗口空白点击手感；⑦ 应用内「恢复系统默认」按钮；⑧ 8 列 / 8 行以上真实大窗口观感。
- **应用必须保持运行**：退出后四指手势不响应；本版本无登录自启动，重启电脑后需重新打开。
- **退出路径限制**：正常退出（⌘Q、菜单、托盘、quit_app）会自动恢复；强制结束进程（`kill -9`）或崩溃无法执行退出钩子，此时备份保留、系统手势维持接管状态，下次正常启动并退出或手动恢复可还原。若卸载前未正常退出，请在「系统设置 → 触控板 → 更多手势」手动重新打开系统手势。
- **自动接管副作用**：启用/退出会写偏好并重启 Dock（短暂闪烁）；若备份被删除且应用不再运行，系统默认手势可能保持关闭，可手动在系统设置开启。
- **私有框架 / TCC**：依赖私有 `MultitouchSupport.framework` 与 `NXOpenEventStatus`，不可上架 Mac App Store；ad-hoc 重建后辅助功能授权可能需重新授予（本次最终构建后实测 TCC 仍为 2）；macOS 27.3+「设备控制与数据访问」面板未实测。
- **其他平台**：手势为 macOS 专属；Windows/Linux 未真机验证；托盘/菜单逐项点击、外接 Magic Trackpad、睡眠唤醒重启、全屏/多桌面空间、DMG 挂载坐标、Developer ID 签名与公证未逐项实测。
