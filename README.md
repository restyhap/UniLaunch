# UniLaunch

> 跨平台 Launchpad 风格启动台 —— 以 LaunchOS 为体验原型，用 Tauri 2 + React 19 + Rust 实现。
> 点一下热键或四指一捏，整块屏幕变成你的应用控制台；搜索、分页、文件夹、整理、启动，一气呵成。

| | |
|---|---|
| **当前版本** | 0.3.18 |
| **已实测平台** | macOS 27.2 · arm64（构建、扫描、图标、启动、热键、单实例、安装包、触控板原始帧监听、运行期间自动屏蔽系统默认手势、退出自动恢复） |
| **代码支持平台** | macOS / Windows / Linux（后两者已实现扫描/启动逻辑，尚未在真机编译验证，见「跨平台支持与限制」） |
| **分发产物** | `src-tauri/target/release/bundle/macos/UniLaunch.app`、`src-tauri/target/release/bundle/dmg/UniLaunch_0.3.18_aarch64.dmg` |
| **运行时依赖** | WebView（macOS 用系统 WKWebView，Windows 用 WebView2，Linux 用 WebKitGTK）；不依赖任何在线服务 |

> LaunchOS 原生体验对照、逐项优缺点与改进路线见 [`LAUNCHOS-COMPARISON.md`](./LAUNCHOS-COMPARISON.md)。

---

## 1. 产品设计

### 1.1 原型与定位

LaunchOS 把 macOS 26+ 失去的 Launchpad 体验带了回来：全屏毛玻璃壁纸、居中的大图标网格、顶部胶囊搜索、分页圆点、文件夹、拖拽整理、右键管理。UniLaunch 保留这套经过验证的交互骨架，同时做三件 LaunchOS 不做的事：

1. **全平台**：同一套 Tauri 2 工程面向 macOS、Windows、Linux。
2. **现代桌面质感**：四套可切换壁纸（透明磨砂 / 极光 / 晨雾 / 暮色，透明磨砂为第 1 个选项且为默认）+ 磨砂玻璃面板 + 深浅主题；四套壁纸共用“背景模糊 / 磨砂颗粒 / 雾面亮度 / 桌面透出”参数并可独立调节；默认质感参数为 30px / 34% / 55% / 14%，全部用原生 CSS 变量实现，可离线运行。
3. **防御式架构**：借用了从 LaunchOS 保护机制研究中得到的经验——**敏感动作只认后端发放的 id，私钥/凭据永不进入客户端逻辑，数据不出本机**（详见 §4）。本版本不包含付费墙、破解或任何绕过第三方授权的内容。

### 1.2 与 LaunchOS 的能力对照

| 能力 | LaunchOS（原型） | UniLaunch 0.3.18 |
|---|---|---|
| 全屏应用网格 + 毛玻璃壁纸 | 有 | 有（4 套壁纸含透明磨砂 / 磨砂强度可调 / 深浅主题） |
| 顶部搜索 | 有 | 有；支持重命名、去重音、结果按前缀 > 词首 > 包含排序，命中文件夹内应用并显示来源角标 |
| 分页圆点 / 页面切换 | 有 | 有；支持点击、滚轮横滑、方向键跨页、PageUp/PageDown、Home/End |
| 文件夹 | 系统文件夹（Utilities/Other/Games 等） | 有；「经典」只折叠系统实用工具，「按类别分组」同类 ≥2 折叠，「全部平铺」不折叠；文件夹内可独立启动/搜索/管理 |
| 应用图标 | 原生高清图标 | 自动提取真实图标（macOS：`sips` 解析 `.icns` + JXA/NSWorkspace 处理仅 Assets.car 的现代应用），缓存 192×192 透明 PNG，并统一按可见主体 160px 居中归一化（忽略低透明阴影、带 alpha 预乘双线性缩放），避免电话/密码等图标大小不一；失败回退渐变色字母块 |
| 右键快捷菜单 | 有 | 有（打开、在访达/资源管理器/文件管理器中显示、重命名、隐藏、整理布局；菜单可键盘操作） |
| 拖拽整理 | Pro 功能 | 有；「整理」模式下拖动重排并持久化为自定义顺序、点 × 隐藏（可撤销） |
| 隐藏 / 重命名 / 批量恢复 | Pro 功能 | 有；设置 → 应用管理可恢复隐藏应用、一键还原全部自定义名称 |
| 布局自定义 | Pro 功能（行列/网格） | 更全面：每行应用数（自动 / 4–16）与每列应用数（自动 / 3–12）可分别调节；默认自动 8 列；超过默认密度时图标自动缩小适配，仍放不下才夹紧到可容纳范围 |
| 最近使用 / 使用频率 | 部分 | 有；记录启动次数与最近使用时间，可按「最近使用」排序 |
| 全局热键唤起 | 有（F4 / 触控板等） | 有；默认 `Option + Space`（其他平台 `Alt + Space`），可在设置中切换 4 个预设；失败自动回退并提示 |
| 触控板四指捏合唤起 | 有（Pro：Launch with Trackpad Gesture） | 有（macOS）；所有界面与桌面生效：四指收缩显示启动台；开启时自动备份并屏蔽系统默认的「App / 显示桌面」四指手势，避免同时触发（张开隐藏暂未启用，后续可恢复）；读取原始触控板触点（私有 `MultitouchSupport.framework`），需辅助功能授权 |
| 系统 Dock 集成 | 有 | 不做（跨平台不可移植）；改为托盘常驻 + 自身分页/整理 |
| 导入原生 Launchpad 布局 | 有 | 未实现（数据格式不可跨平台移植，且涉及读取系统私有数据库） |
| 付费 / 试用授权 | 有 | 本版本不含商业化授权；仅在本机保存设置与统计 |

### 1.3 视觉与交互规范

- **层次**：整个窗口就是一块启动台。壁纸全屏、顶栏只放品牌胶囊 + 搜索框 + 三个圆形玻璃按钮（整理 / 重新扫描 / 设置）；主体大网格居中；底栏只留分页圆点与一行极淡的操作提示。
- **网格**：`8×6 = 48` 格（1440×900 逻辑视口）/ `7×5 = 35`（1102×717）/ `6×4`（最小窗口 960×640 之上）；尺寸变化后行列数和分页容量自动重算，页面空位自动补齐。
- **反馈**：图标悬停以整格为热区，约 130ms 快速上浮 4px 放大 1.06 倍，离开约 110ms 收回；指针在悬停时保持普通箭头，只有拖动应用超过阈值后才变为抓取手型（参考 LaunchOS 的 hover 状态与 cursor 处理）；按压缩小；应用启动中脉冲；启动失败/隐藏/重命名均有玻璃 Toast；隐藏支持一键撤销。
- **动效**：翻页为 680ms 临界阻尼弹簧的整页横向轨道；文件夹以居中玻璃弹窗弹出（遮罩淡入 160ms + 卡片缩放淡入 220ms）；图标悬停 220ms 柔和回弹放大；全部优先只动 `transform` / `opacity`，系统启用「减少动态效果」时自动停用。
- **无障碍**：语义化 `role`（dialog / switch / menu / menuitem / group）、可见焦点环、设置抽屉与右键菜单焦点管理、模态焦点恢复、Toast 使用 `aria-live`、键盘完整可操作。
- **配色**：文字/玻璃面板的对比度令牌经 `palette-axi contrast` 验证（如深色主题分段按钮 `#101a35` / `#ececec` = 14.56:1、浅色 `#f8faff` / `#1b2949` = 13.77:1）；图标标签使用白色 + 双层深色投影，壁纸另叠加全局暗角与渐变遮罩提升可读性。

### 1.4 快捷键

| 按键 | 行为 |
|---|---|
| 直接输入任意字符 / `/` | 聚焦搜索框并开始搜索（在网格上直接输入也能搜） |
| `⌘K` / `Ctrl+K` | 聚焦并全选搜索内容 |
| `↑ ↓ ← →` | 在网格中移动；搜索框内按 `↓` 进入结果网格；跨页时自动翻页 |
| `Enter` | 打开当前聚焦的应用 / 文件夹；搜索框内直接启动第一个命中结果 |
| `Space` | 打开聚焦的文件夹（或应用） |
| `PageUp` / `PageDown`、`Home` / `End` | 翻页 / 跳到首页或末页 |
| `Esc` | 依次：清空搜索 → 退出文件夹 → 退出整理 → 收起窗口 |
| `Backspace` | 在网格上按退格：回到搜索框并删除最后一个字符 |
| `⌘,` / `Ctrl+,` | 打开设置 |
| `⌘Q` / `Ctrl+Q` | 保存设置后退出 UniLaunch |
| 右键 / 菜单键 | 打开应用 / 文件夹的上下文菜单 |
| **四指收缩（触控板，全局）** | **显示并聚焦 UniLaunch**；在任意应用、桌面或文件管理器上均生效（macOS，需辅助功能授权）。开启手势时会自动屏蔽系统默认的「App / 显示桌面」四指手势；**四指张开隐藏暂未启用** |
| **点击应用图块** | 打开应用；若应用已在运行则切换到它（macOS `open <App>` 会激活已有实例）；macOS 启用 `acceptFirstMouse`，窗口未激活时的第一次点击也会直接触发启动 |
| **点击启动台空白处** | 隐藏界面（图块、按钮、输入框、文件夹标题与空状态内容不触发） |

> 全局唤醒热键与上表独立：窗口隐藏时按 `Option+Space`（macOS）或设置的组合即可唤出；再次按下隐藏。托盘图标左键（Windows/Linux 视桌面环境）或菜单项「打开 UniLaunch」也能唤出。触控板手势目前只实现方向性的「收缩显示」；`PinchOut` 状态机仍保留但暂不执行隐藏，便于后续按需开启。

---

## 2. 功能清单

- **本机应用发现**：扫描 `/Applications`、`/System/Applications`、`~/Applications`（含两层子目录），排除 `.app` 内部与隐藏文件；解析 `Info.plist` 的名称、Bundle ID、类别。
- **图标流水线**：`.icns → sips → 192px PNG`；只有 `CFBundleIconName`（Assets.car）的应用通过系统自带 `osascript` JXA 调 `NSWorkspace.iconForFile` 获取真实图标；全部图标按应用稳定 id 缓存在 `app_cache_dir/icons`，应用更新后（以 `Info.plist` mtime 判断）自动重建；并发上限 6；最终以 data URL 随应用列表一次性返回。
- **启动**：仅后端维护的 `app id → 可执行目标` 表可被启动；前端不能传任意路径/命令。macOS 使用 `open <App>`；Windows 使用 `cmd /C start "" <lnk>`；Linux 解析 `.desktop` 的 `Exec` 后直接 spawn，失败时降级 `gtk-launch`。
- **搜索**：对显示名做去重音、大小写不敏感匹配；前缀 > 词首 > 包含；同分按使用次数、名称排序；文件夹内应用也能被命中并看到所属文件夹角标。
- **文件夹与布局**：经典 / 按类别 / 全平铺三种模式；每行应用数（自动或手动 4–16）与每列应用数（自动或手动 3–12）独立可调。自动模式保持最多 8 列 / 8 行（1440×900 下为 8×6，默认每行 8 个）；「每列应用数」决定的网格高度固定为对应行数（含行距），整块在顶栏/底栏之间自动上下居中，应用在块内仍从顶部向下排列，末页不满也不会改变高度或上下留白；手动提高密度时优先缩小图标与间距（最小 36px）以塞进窗口，仍放不下才夹紧到可容纳行列数；设置页实时显示当前网格与缩放后的图标尺寸。
- **整理模式**：拖动应用调整顺序（HTML5 DnD，带拖拽态、目标高亮、落点插入），自动切换为自定义排序；右上角 × 隐藏并弹出可撤销 Toast；完成后退出并保留顺序。
- **右键菜单**：打开、在访达/资源管理器中显示、重命名、隐藏、整理布局；支持方向键 / Home / End 导航；自动夹紧到视口内。
- **重命名**：只影响 UniLaunch 内的显示名；修改后立即参与排序与搜索；可由设置中的「全部还原」清空。
- **设置抽屉**：
  - 外观：主题（跟随系统 / 浅色 / 深色）、壁纸（透明磨砂 / 极光 / 晨雾 / 暮色，带缩略预览；旧石墨配置自动迁移为透明磨砂）、统一的壁纸质感参数（背景模糊 0–60px、磨砂颗粒 0–100%、雾面亮度 0–100%、桌面透出 0–100%，支持自动调节；默认 30px / 34% / 55% / 14%）、图标大小（小 / 中 / 大）、显示应用名称；自动读取 `NSScreen.safeAreaInsets.top`（刘海/菜单栏安全区），整体下移顶栏并同步扣减网格可用高度，搜索框始终完整可见。透明磨砂在 macOS 上使用真正透明窗口 + 原生 `NSVisualEffectView` 实时模糊桌面壁纸，真实高斯模糊半径直接调整内部 `gaussianBlur.inputRadius`；其他壁纸通过 CSS 模糊与 backdrop 透明度联动同一组参数。
  - 布局：每行应用数（自动或 4–16 步进器）与每列应用数（自动或 3–12 步进器），实时显示「当前 N 列 × M 行，每页 K 格」；手动增加超过默认 8 个时自动缩小图标并标注实际尺寸；另含文件夹分组、排序方式。
  - 唤醒与启动：全局唤醒快捷键（4 个预设 + 当前生效展示 + 占用/失败提示）、启动后是否隐藏启动台。
  - 触控板手势（仅 macOS）：四指捏合开关（默认开启）、监听与权限状态展示、授权辅助功能、打开系统设置、重新检测；显示「已自动接管系统默认四指手势」或冲突警告卡片（重新接管 / 打开触控板设置 / 恢复系统默认）；设置抽屉打开期间每 1.5 秒自动刷新状态。
  - 应用管理：已发现 / 已隐藏 / 已重命名统计、重新扫描、打开配置目录、隐藏列表逐项恢复、重命名全部还原。
  - 关于：版本、运行平台、配置目录、快捷键速查、退出按钮、隐私声明。
- **全局四指手势（macOS）**：
  - Rust/C 桥接层（`src-tauri/src/gesture/`）通过 `dlopen` 使用私有 `MultitouchSupport.framework`，在应用后台/窗口隐藏时也持续接收触控板原始触点；仅统计落下的手指（`making` / `touching`），不拦截、不修改系统手势。
  - 纯 Rust 状态机识别（0.3.13 灵敏度调优）：恰好 4 指，平均两两距离（6 对）以跟踪期间动态极值为基准，收缩到 ≤ 86%（约 14% 收缩）→ `PinchIn`、张开到 ≥ 125% → `PinchOut`；最短 12ms / 窗口 1.2s / 触发后 100ms 冷却 / 80ms 内单帧手指数抖动容忍 / 每次触发后只接受反向手势；明确抬指立即复位；超过 1.2s 时若已明显收缩（低于基准 6% 以上）保留进度，仅轻微漂移才重设基准。平移、旋转、10% 轻微抖动、慢速漂移、2/3/5 指均不会触发；延迟捏合、较慢捏合与回弹后再次捏合更易命中。
  - 动画（0.3.0）：分页改为整页横向轨道 `.pages-track`（宽度 100%，`translate3d(-page*100%, 0, 0)`，320ms `cubic-bezier(0.22,1,0.36,1)`），翻页时所有页面随轨道整体横滑，页内应用不再单独播入场动画；初始挂载与文件夹网格整体 `grid-enter` 280ms 同步入场；悬停图标 220ms 柔和回弹放大 `translateY(-5px) scale(1.075)`，离场 180ms ease-out，按压 110ms；仅在 `(hover: hover) and (pointer: fine)` 启用，`prefers-reduced-motion` 下自动降级。滚轮切页阈值 36、节流 240ms。
  - 布局、拖拽分组与删除（0.3.0）：应用不足一页时网格顶部对齐（不再垂直居中），按行从上到下排列；初始默认所有应用平铺（`grouping: flat`，v1 旧默认 classic 自动迁移为 flat）。直接拖动应用图标：拖到另一个应用左/右 30% 显示竖线并调整排序；拖到应用中央显示「新建文件夹」吸附提示，松手弹出命名弹窗（按类别预填默认名称，如「效率办公」/「开发工具」/「开发工具合集」）；拖到已有自定义文件夹显示「添加到文件夹」并把应用加入。自定义文件夹保存在 `settings.customFolders`，仅影响 UniLaunch 内显示，不移动应用、不修改系统布局；删除应用时同步从文件夹成员移除并清理空文件夹。 点击文件夹改为居中玻璃弹窗（不再切换整页视图）；弹窗内应用可拖动调整顺序，拖出卡片外松手即移出文件夹，并按默认排序（系统优先 + 名称）插回原本位置（同时保留其它成员/文件夹的顺序 token，兼容旧版已展平顺序）；移空后自动清理文件夹。右键删除应用仍调用原生 `NSFileManager.trashItemAtURL` 移到废纸篓（Windows/Linux 用回收站/XDG trash），系统应用禁用并拒绝删除。
  - 0.3.0 优化：首行应用/文件夹悬停上浮不再被裁切（分页容器仅水平裁剪，顶部放宽 32px）；首屏只挂载当前页，其余页面在 `requestIdleCallback` 空闲时以 `startTransition` 低优先级预挂载（翻页目标页同步挂载），同时移除分页网格入场动画与逐图标常驻 `will-change`，`.app` 用 `overflow: clip` 防止聚焦/拖拽触发隐藏横向滚动；顶栏移除“整理布局/笔”和手动刷新按钮，界面不再有 × 隐藏（隐藏统一走右键），应用列表在启动时强制刷新并在窗口每次获得焦点时静默即时刷新；横向触控板翻页接入只读 `NSEvent` 相位桥：以手指按下/抬起作为一轮手势边界，一轮最多翻一页，长划动/持续加速也不会跳到第三页，第二次按下才开始下一轮（惯性期间也可立即响应），鼠标/浏览器继续走波形 fallback；Dock/Sidebar 点击图标可切换显示/隐藏（`RunEvent::Reopen`），macOS 窗口层级 25 铺满整屏到 Sidebar 底栏上沿，菜单栏不再露出；三页翻页支持点击分页点、PageUp/PageDown 与连续横向滑动（滚动惯性衰减后可识别下一次加速手势）。空白点击改为 pointerdown 立即触发退场，后端用 NSAnimationContext + NSWindow.animator 做 0.10s 整窗淡出、0.18s 淡入，前端顶栏/网格/底栏同步轻微位移缩放；拖拽增加跟随指针的独立浮层、Esc 取消、中央合并 190ms 停留 + 84% 滞回带、拖动期间 Toast 穿透、文件夹拖出 24px 边缘滞回与只剩 ≤1 成员自动解散（恢复剩余成员为普通应用）；拖拽浮层改为 Portal 到 body 并按源图标抓取偏移定位，修复因落在我方 .pages-track 变换包含块内而整体下移 84px 的问题；新增完整 i18n 上下文（9 种语言：简体中文、English、Deutsch、Français、Español、Italiano、한국어、Русский、Português，无日文），设置中可切换且主界面/设置/对话框/Toast/文件夹默认名即时重渲染并持久化；应用名称也接入 i18n（系统与第三方尽量中文/本地化名）：macOS 扫描 app bundle 的 `InfoPlist.loctable` 与 `.lproj/InfoPlist.strings` 返回 9 语言本地化名称（如 Activity Monitor→活动监视器、Calculator→计算器/Rechner），多个应用本地化后同名时自动消歧（WeChat→微信，WeChat SIP Export→微信 SIP，wechatwebdevtools→微信开发者工具），保留自定义重命名优先，搜索同时匹配本地化名与原名；新增 ⌘/Ctrl 点击多选、数量徽标批量拖动/批量合并应用；拖拽靠近左右边缘 420ms 自动翻页并支持跨页落点；文件夹弹窗用 Web Animations FLIP 从源图标矩形放大展开、关闭收回源位置。
  - 0.3.0 全屏与翻页弹簧：窗口直接铺满 `NSScreen.frame`（本机 `(0,0,2056,1329)`、层级 25），完整遮盖顶部菜单栏、系统 Dock 与 Sidebar 底栏；参考 LaunchOS 的 SwiftUI 临界阻尼 spring（实测 response≈0.5s、dampingFraction≈1.0、约 0.68s 停稳，前后页整屏等速滑动、无缩放/淡入淡出），`.pages-track` 改为 680ms 采样 `linear()` 弹簧曲线（不支持时回退 cubic-bezier）。
  - 0.3.0 修复：横向滚轮/触控板事件按「一次连续手势只翻一页」归并，惯性尾事件不会让第 1 页直接跳到第 3 页；`sips` 转出全透明 PNG（如 Books 的占位 AppIcon.icns）会被 `png_is_blank` 判定失败并回退到 NSWorkspace 真实图标，旧的空白缓存会重建；拖拽改为 Pointer Events 自定义实现（pointer capture + `elementFromPoint`，不依赖 WKWebView HTML5 drag 落点），应用与自定义文件夹都能稳定拖动排序；顺序表显式文件夹 token 拥有最高优先级，即使成员 app token 排在前面也不会抢先把文件夹画回旧位置。
  - `PinchIn` → 主线程 `show + set_focus`；**`PinchOut` 暂不执行隐藏**（`ENABLE_PINCH_OUT_HIDE=false`，状态机仍识别以便后续按需启用）。监听器新启动时枚举所有可用触控板（`MTDeviceCreateList`，回退 `MTDeviceCreateDefault`），并在后台每 5 秒检查 `MTDeviceIsRunning`，睡眠唤醒/句柄失效时自动重启监听。
  - 权限：启动时若检测到未授权会自动触发一次系统辅助功能授权提示（并弹出可一键打开设置的 Toast）；设置里可再次请求授权、打开「系统设置 → 隐私与安全性」对应面板、重新检测（重新注册设备回调）。
  - **系统默认手势自动屏蔽与退出恢复（0.3.0）**：macOS 默认把四指捏拢绑定为系统「App」、四指张开绑定为「显示桌面」。原始监听是只读的，无法消费系统手势，因此开启四指手势时（启动或重新打开开关）会检测这两个系统手势：若仍开启，则自动把原始 `defaults` 备份到 `<app_config_dir>/gesture_system_backup.json` → 关闭内置/蓝牙触控板域的 `TrackpadFourFingerPinchGesture` / `TrackpadFiveFingerPinchGesture` 与 Dock 门控键 → 发送触控板域变更通知 → 通过私有 `NXOpenEventStatus`/`IOConnectSetCFProperties` 写入内核手势属性 `com.apple.trackpad.fourFingerPinchSwipeGesture` / `com.apple.trackpad.fiveFingerPinchSwipeGesture = 0` → 重启 Dock。通常无需额外点击；设置页显示「已接管四指手势」。**正常退出时（`RunEvent::Exit`，含 ⌘Q/菜单/托盘退出）自动按快照还原**；也可随时点「恢复系统默认」或关闭本应用手势开关还原；若自动接管失败，冲突卡片会保留「重新接管 / 打开触控板设置」手动兜底。
- **托盘 & 单实例**：托盘菜单（打开 / 重新扫描应用 / 退出）；重复启动只保留一个实例并把已有窗口唤到前台。
- **持久化**：设置写入 `<app_config_dir>/state.json`（原子写临时文件 + rename；2 MiB 上限；读取时逐字段容错合并）；畸形/越界字段自动回退默认值；写失败有提示且不刷屏。

---

## 3. 架构

```
desktop-08-Launch/
├── index.html                  Vite 入口（lang=zh-CN）
├── src/                        React 19 + TypeScript 前端
│   ├── App.tsx                 应用状态机：视图模式、键盘、拖放、启动、快捷键、Toast 协调
│   ├── styles.css              全部视觉令牌 / 壁纸 / 玻璃面板 / 动效 / 响应式 / 减少动效
│   ├── components/             BrandMark、AppGlyph、FolderGlyph、LauncherGrid、SearchBar、
│   │                           ContextMenu、RenameDialog、SettingsDrawer、Toasts、BootScreen
│   ├── hooks/useToasts.ts      Toast 队列（最多 4 条，自动清理定时器）
│   ├── lib/
│   │   ├── types.ts            领域类型（AppEntry / Settings / RuntimeInfo …）
│   │   ├── defaults.ts         默认设置与选项表
│   │   ├── settings.ts         mergeSettings / serializeState（坏字段容错）
│   │   ├── catalog.ts          纯函数：视图构建、排序、文件夹、搜索排序
│   │   ├── layout.ts           纯函数：视口 + 设置 → 行列 / 页面容量
│   │   ├── pagination.ts       纯函数：分页与页码夹紧
│   │   ├── format.ts           快捷键格式化、平台名、版本解析
│   │   ├── api.ts              Tauri invoke 封装 + 浏览器演示模式降级
│   │   ├── demo.ts             仅浏览器预览使用的示例应用
│   │   └── *.test.ts           Vitest 单测（50 个）
│   └── main.tsx                StrictMode 挂载
├── src-tauri/                  Rust 后端（Tauri 2.13）
│   ├── tauri.conf.json         窗口、CSP、打包配置
│   ├── Info.plist              合并进 App 的 NSAccessibilityUsageDescription
│   ├── capabilities/default.json  仅授予 core:default
│   ├── icons/                  Tauri 生成的全平台图标（含 icns / ico）
│   ├── build.rs                macOS 目标编译 C 手势桥接并链接 ApplicationServices / CoreFoundation
│   └── src/
│       ├── lib.rs              命令注册、托盘、全局快捷键、单实例、应用菜单
│       ├── state.rs            state.json 读写校验（含单测）
│       ├── gesture/            触控板四指手势子系统
│       │   ├── mod.rs          GestureStatus 与平台分发
│       │   ├── pinch.rs        纯 Rust 四指捏合状态机（收缩/张开、流体反向、冷却；含单测）
│       │   ├── system_gestures.rs 系统默认手势冲突检测、备份、接管与恢复（含单测）
│       │   ├── macos.rs        FFI、帧回调、主线程显示/隐藏、权限、健康重启
│       │   ├── macos/bridge.c  dlopen MultitouchSupport、设备枚举、原始触点过滤、内核手势状态
│       │   └── unsupported.rs  非 macOS 空实现
│       └── apps/
│           ├── mod.rs          平台分发
│           ├── model.rs        AppEntry / Category / Catalog / ScanResult
│           ├── category.rs     Apple / Linux / Windows 类别映射（含单测）
│           ├── desktop_entry.rs freedesktop .desktop 解析器（含单测）
│           ├── macos.rs        目录扫描、Info.plist、图标缓存、open / open -R
│           ├── linux.rs        .desktop 扫描、图标查找、Exec 启动 / gtk-launch 回退
│           ├── windows.rs      PowerShell 枚举开始菜单 .lnk、cmd 启动
│           └── unsupported.rs  其他目标平台空实现
├── assets/icon.svg             品牌图标源文件（rsvg → 1024px → tauri icon）
├── public/icon.svg             favicon
├── scripts/e2e-smoke.mjs       Playwright-core 浏览器端到端冒烟测试
├── README.md                   本文件
├── THIRD_PARTY_NOTICES.md      MIT 参考项目（Glide / OpenMultitouchSupport）许可声明
├── VERIFICATION.md             验证记录
├── package.json / vite.config.ts / tsconfig.json
```

### 3.1 数据流

```text
启动 → 并行：load_state.json（合并默认值） + runtime_info（平台/热键/目录）
     → list_apps(force=false) [async 命令 → spawn_blocking]
          ├─ 首次：扫描本机 → 生成/读取图标缓存 → 返回 ScanResult（含 data URL）
          └─ 后续：直接回内存中的 Catalog
     → settings 变化（防抖 240ms）→ save_state（原子写）
     → 操作：
          launch_app(id) / reveal_app(id)  → 只查 Catalog.registry，不认识任意路径
          set_global_hotkey(accel)         → 先注册新热键，成功再注销旧热键
          hide_window / show_window / quit_app / open_config_dir
托盘菜单「重新扫描应用」→ 后端 emit `unilaunch://rescan` → 前端强制重扫并 Toast

四指手势（macOS，全局，不依赖 WebView）：
  MultitouchSupport 原始帧 [state==3/4 的触点坐标]
    → C 回调过滤 → Rust frame_callback（按设备维护 PinchDetector）
    → PinchIn：run_on_main_thread { show_main_window + set_focus }
    → PinchOut：目前仅识别，不执行隐藏（ENABLE_PINCH_OUT_HIDE=false）
  设置开关 → set_gesture_enabled（停/启监听）→ gesture_status 状态轮询（抽屉打开时 1.5s）
  健康线程（5s）→ MTDeviceIsRunning 失效时自动 stop + start（睡眠唤醒恢复）
  系统默认手势（开启手势时自动执行）：
    initialize / set_gesture_enabled(true) → active_conflicts? → takeover
      → 备份快照 gesture_system_backup.json → 两套触控板域写 0 + Dock 门控关闭
      → 通知触控板域变更 + NXOpenEventStatus 写入内核手势属性
        （com.apple.trackpad.fourFingerPinchSwipeGesture / fiveFingerPinchSwipeGesture = 0）→ killall Dock
    正常退出（⌘Q / 托盘退出 / quit_app，RunEvent::Exit）/ 关闭手势开关 / restore_system_gestures：
      → 按快照还原（原本不存在的键删除）+ 内核手势属性恢复原值 + 通知 + 重启 Dock
  点击应用图块 → launch_app(id) → macOS `open <path>` 打开或激活已有实例 → 启动后隐藏
  点击启动台空白处 → 前端 handleStageClick → hide_window（图块/按钮/输入控件不触发）
```

### 3.2 关键设计决定

| 问题 | 取舍 | 理由 |
|---|---|---|
| 布局与分页 | 用 `computeLayout` 同一份纯函数同时算 CSS 网格、实际图标尺寸与 `pageSize` | 杜绝「显示了 35 格却按 48 分页」这类视觉/逻辑漂移；手动更多行列时自动缩小图标仍保证内容完整落在视口内；可单测 |
| 手动行列密度 | 自动模式保持不变（最多 8×8）；手动模式允许每行 4–16、每列 3–12；先缩小图标与间距（≥36px），再夹紧到可容纳范围 | 「默认 8 个、可设置更多个」与启动台观感兼得；不会因为设置过大把图标挤出屏幕 |
| 目录/搜索/文件夹 | 纯函数 `buildCatalogView` + `searchCatalog`，React 层只做 memo | 业务规则与视图解耦，易测、易复核 |
| 图标缓存 | Rust 侧磁盘缓存 192px PNG，data URL 回传 | WKWebView 不适合直接显示 `.icns`；data URL 不需要放开文件系统作用域或 asset 协议 |
| 已注册应用启动 | 前端只传 id；目标表在后端 | 把「启动任意程序」的能力收窄为「启动扫描结果中的程序」 |
| 配置读写 | 前端定义结构，后端只校验 JSON 对象、大小、原子落盘；读取时前端逐字段合并 | 后续加设置字段不需要迁移后端；损坏配置不拖垮启动 |
| 全局热键切换 | 先注册新组合，成功后再注销旧组合 | 新组合被占用时不会把用户唯一可用的热键弄丢 |
| 触控板手势 | 原生 Rust/C 层读原始触点，纯 Rust 状态机判定方向；当前只执行 `PinchIn` 显示，`PinchOut` 保留识别但暂不隐藏 | WebView 收不到全局手势；先按需求只做「收缩显示」，后续打开 `ENABLE_PINCH_OUT_HIDE` 即可启用张开隐藏；不依赖 WebView 是否存活/可见 |
| 系统默认手势冲突 | 开启四指手势时自动接管：先快照，再关闭系统「App / 显示桌面」四指手势并写入正确命名的内核手势属性；正常退出、关闭手势开关或手动恢复时按快照还原 | 原始监听无法消费系统手势；macOS 27 运行中的手势识别读内核事件状态属性，因此 defaults + 正确内核属性缺一不可；退出自动恢复避免用户卸载/不再运行时系统手势残留关闭 |
| 手势连续反向 | 触发后进入「只接受反向手势」相位，基准固定在本次触发时的指间距 | 为后续「张开隐藏」保留连续开合能力；同方向继续移动不会重复触发；抬手立即复位 |
| 手势权限 | 启动时未授权会自动触发一次系统授权提示，并在状态中如实上报未授权 | 用户明确同意该权限；自动提示减少找不到授权入口的问题，授权前热键/托盘照常可用 |
| 浏览器预览 | `api.ts` 在非 Tauri 环境回退到示例数据 + localStorage | `npm run dev`、E2E 可独立于 Rust 运行；真实环境全部走 Tauri 命令 |

### 3.3 安全与防滥用（从 LaunchOS 保护机制研究得到的落地经验）

- **客户端只持有「可公开」的能力**：不内嵌任何密钥，不访问授权服务器；本版本没有可被绕过的付费校验逻辑。
- **最小权限面**：Tauri capability 只开放 `core:default`，未启用 fs / shell / dialog 插件；所有系统动作（打开应用、打开配置目录、退出、隐藏窗口）都是后端具名命令且参数受限。
- **启动目标白名单即扫描结果**：`launch_app` 不接受路径或 shell 字符串，只接受后端生成的 id。
- **CSP**：`default-src 'self'`；只允许 `data:`/`blob:` 图片（图标/壁纸噪点）与 Tauri IPC；禁止远程脚本。
- **不落敏感数据**：日志不记录应用路径、邮箱、许可证；`state.json` 只存显示偏好与本地使用计数。应用列表与图标缓存只写本机缓存目录，不做任何上传。手势回调只在内存中瞬时处理触点坐标，不落盘、不外发；可选调试日志 `UNILAUNCH_GESTURE_DEBUG=1` 也只输出帧数/触点数/方向，不打印坐标。
- **进程与环境边界**：macOS 启动用 `Command::new("open").arg(path)`，参数逐个传递、不经过 shell；Linux 字段码先清洗再 spawn；Windows 路径拒绝双引号。
- **触控板手势的边界**：手势监听只读原始触点（`making`/`touching`），不调用任何注入或拦截接口；需要用户授予辅助功能权限；使用私有 `MultitouchSupport.framework`，因此**不适用于 Mac App Store**，且未来 macOS 版本若变更该框架，会由 `gesture_status` 报告不可用并回退到热键/托盘，不影响应用其余功能。开启四指手势时应用会自动关闭冲突的系统默认四指手势：写入前先保存完整快照（`gesture_system_backup.json`），恢复时精确写回或删除原本不存在的键并恢复内核手势属性；正常退出、关闭本应用手势开关或点击「恢复系统默认」即还原。
- **已知固有局限**：设置文件是明文 JSON，本机用户可自行修改（这类本地偏好本就不构成安全边界）；若要商业化授权，正确方向是服务端签发短期令牌 + 设备绑定 + 功能分级降级——不要在客户端放共享密钥。

---

## 4. 快速开始

### 4.1 前置

- Node.js ≥ 20.19（开发用 v24.24）、npm / pnpm
- Rust 稳定版 ≥ 1.77
- macOS：Xcode Command Line Tools（`sips`、`osascript` 为系统自带）；Windows：WebView2 + MSVC 构建工具；Linux：`libwebkit2gtk-4.1-dev`、`libgtk-3-dev` 等 Tauri 2 官方依赖

### 4.2 开发与构建

```bash
npm install                 # 安装前端依赖
npm run tauri dev           # 启动真实桌面应用（Vite + Tauri debug）
npm run dev                 # 仅浏览器预览：使用示例应用与 localStorage，不扫描本机
npm run tauri build         # 生成 release 可执行文件 + 平台安装包
```

macOS 产物：

```text
src-tauri/target/release/bundle/macos/UniLaunch.app
src-tauri/target/release/bundle/dmg/UniLaunch_0.3.18_aarch64.dmg
```

> 安装包是**本机 arm64 构建 + Apple Development 本地签名**（`signingIdentity` 为证书 SHA-1，稳定 TCC 指定要求），未使用 Apple Developer ID，也未经过 Apple 公证。拷贝到其他 Mac 时 Gatekeeper 可能提示「未验证的开发者」，需在「系统设置 → 隐私与安全性」中放行，或右键 → 打开。如需对外正式分发，请配置 Developer ID 证书、Hardened Runtime 与 notarization 后重新 `tauri build`。

### 4.2.1 启用四指手势（macOS）

> **前提：UniLaunch 必须保持运行**（关闭窗口只会隐藏到托盘/菜单栏，`⌘Q` 或托盘菜单「退出」才会退出）。应用未运行时四指手势不会触发 UniLaunch。

1. 打开 UniLaunch；若检测到尚未授权辅助功能，启动时会弹出权限弹窗。点击「去设置」后启动台会自动隐藏并打开系统设置对应页面（「隐私与安全性 → 辅助功能」，macOS 27.3+ 为「设备控制与数据访问」）；打开 **UniLaunch** 的开关后弹窗会自动消失，监听器自动重挂。也可在设置 →「触控板手势」中点击「授权辅助功能」。
2. 回到 UniLaunch 设置点击「重新检测」，状态应变为「运行中 · N 个触控板设备」。
3. **系统默认手势会被自动屏蔽（仅 UniLaunch 运行期间）**：四指手势开启期间（启动应用或重新打开开关），UniLaunch 会自动备份并关闭系统「App（四指捏拢）」与「显示桌面（四指张开）」，同时更新内核手势属性并短暂重启 Dock，设置页显示「已接管四指手势……默认手势已关闭」。退出 UniLaunch 时会按快照自动恢复系统默认四指手势；若自动接管失败，黄色警告卡片提供「重新接管四指手势 / 打开触控板设置」手动兜底。
4. 在任意界面或桌面：**四指收缩（捏合）显示并聚焦 UniLaunch**。**张开隐藏目前暂未启用**（张开不会触发任何动作，系统默认的显示桌面也已被屏蔽）。隐藏界面可点击启动台空白处、按 `Esc`、使用 `Option+Space`/托盘。
5. 点击应用图块：打开应用；若应用已在运行则切换到它，随后 UniLaunch 按「启动后隐藏启动台」设置收起。
6. 若想恢复系统默认四指手势：退出 UniLaunch（⌘Q / 托盘退出，会自动按快照恢复接管前的系统设置），或点击设置中的「恢复系统默认」，或把 UniLaunch 的「四指捏合手势」开关关掉。
7. 若手势无反应：确认 UniLaunch 正在运行、开关开启、辅助功能已授权、系统默认手势已被接管（设置页显示「已接管」）。0.3.14 起使用 Apple Development 稳定签名；从旧 ad-hoc 版本首次升级时仍需在「辅助功能」中移除旧 UniLaunch 条目并重新加入当前 `/Applications/UniLaunch.app`，之后同证书版本升级可复用授权，授权变化后监听器会自动重挂。

> 说明：本功能读取 `MultitouchSupport.framework` 的原始触点，属于 macOS 私有接口；无法上架 Mac App Store，未来系统升级可能改变该接口。监听失败时只影响手势，热键、托盘与启动台主体功能不受影响。运行 `UNILAUNCH_GESTURE_DEBUG=1 ./UniLaunch.app/Contents/MacOS/unilaunch` 可在终端看到「帧数 / 触点数 / 方向」调试日志（不包含触点坐标）。

### 4.3 数据位置（macOS）

| 内容 | 路径 |
|---|---|
| 设置与使用统计 | `~/Library/Application Support/com.unilaunch.desktop/state.json` |
| 接管系统手势时的原始值快照 | `~/Library/Application Support/com.unilaunch.desktop/gesture_system_backup.json`（存在期间表示系统默认四指手势已被接管；可经设置恢复后自动删除） |
| 图标缓存 | `~/Library/Caches/com.unilaunch.desktop/icons/` |

Windows 对应 `%APPDATA%` / `%LOCALAPPDATA%` 下的 `com.unilaunch.desktop`，Linux 对应 `~/.config` / `~/.cache` 下同名目录。

---

## 5. 测试与验证

> 可复现命令与逐项检查单另见 [`VERIFICATION.md`](./VERIFICATION.md)。

### 5.1 自动化测试

| 命令 | 覆盖 | 本次实测结果 |
|---|---|---|
| `npm run typecheck` | TypeScript 严格模式（`strict` + `noUnusedLocals`） | 通过，0 error |
| `npm test` | 8 个测试文件：catalog（20）、layout（17）、pagination（5）、settings（10）、format（3）、wheel（8）、nativeWheel（4）、i18n（5）、catalog 新增使用频率排序 1 项，共 73 个测试用例 | 73/73 通过 |
| `npm run test:e2e` | 浏览器演示模式真实点击/键盘/拖放/右键/抽屉/持久化/行列步进器/点击空白隐藏/默认平铺/整页横滑轨道/拖拽建文件夹与添加成员/文件夹拖动排序/应用排序/悬停放大/三页切换/顶栏按钮精简/删除确认/单次噪声惯性只翻一页且紧接着第二次滑动到第三页，固定配置行高上下居中/5 列与 5 行几何校验/拖动浮层偏移/Portal 修正/Esc 取消/中央停留合并/拖出 24px 滞回/多选批量拖动/拖拽边缘自动翻页与跨页落点/文件夹 FLIP 展开收起/空白 pointerdown 即退场与入退场动画类/i18n 9 语言选择无日文与即时切换/拖动中实时预览与 Esc 恢复/磨砂背景渐层与霜纹/文件夹内部排序不重播展开动画/壁纸移除石墨并支持透明磨砂，共 109 项断言（需要本机 Chrome；可用 `PLAYWRIGHT_CHROME_PATH` 指定） | 109/109 通过（Google Chrome headless） |
| `cd src-tauri && cargo test` | 41 个 Rust 单测：既有 14 项（类别映射、`.desktop` 解析、id、state）、四指手势状态机 16 项、系统默认手势冲突/备份/恢复 3 项、删除安全校验 2 项、空白图标检测 1 项、NSEvent 滚动相位桥 3 项、macOS 应用本地化名称与第三方默认名保护 3 项 | 42/42 通过 |
| `npm run build` | `tsc --noEmit && vite build` | 通过（dist JS 约 295 KB / gzip 91 KB；CSS 约 38 KB） |
| `npx tauri build` | release 编译 + `.app` + `.dmg` 打包 | 通过：`UniLaunch.app` 4.31 MiB，`UniLaunch_0.3.18_aarch64.dmg` 3.07 MiB |
| `hdiutil verify` | DMG 校验和 | `VALID`；SHA-256 `a68228a3faec9e2402f0c9dafd37f69dedd7dfce3a5b8bc82d2deeffd56cf26d` |
| `codesign -dv` | 签名状态 | Apple Development（稳定 TCC 要求）；`CFBundleIdentifier=com.unilaunch.desktop`，arm64；DMG 也已签名 |
| `plutil -p .../Info.plist` | 权限用途说明合并 | 包含 `NSAccessibilityUsageDescription`（四指收缩显示启动台） |

E2E 覆盖的具体路径：首屏 8×6 / 2 页 → 搜索 "fig" 并 Enter 启动 Figma → 使用计数持久化 → Esc 清空 → 第 2 页 → 打开「实用工具」文件夹（7 项）→ 焦点自动落在首项 → 方向键移动 → Esc 返回并还原焦点 → ⌘K/方向键/Enter 启动 → PageDown/PageUp 翻页并还原焦点 → 右键菜单 → 重命名并全选 → 刷新后保留 → 搜索新名称 → 隐藏与撤销 → 整理模式拖放排序（Figma 拖到 Firefox 后）→ 整理模式 × 隐藏/撤销 → 设置开关/壁纸/主题/图标大小 → 每行应用数步进器（自动 8 → 5 → 恢复自动 → 10 且图标自动缩放）→ 每列应用数步进器（8 行）→ 排序方式 → Esc 关闭焦点还原 → 刷新后持久化检查 → 点击空白处触发隐藏（预览事件）且点击应用图块不触发空白隐藏。

### 5.2 本机真实 Tauri 运行实测

- Debug 与 release 构建均成功启动；release 二进制重复 `open -na` 两次只保留 **1 个进程**（单实例生效）。
- 真实扫描得到 **155 个应用**，生成 **155 个 192×192 图标缓存**（≈3.5 MB）；真实系统/第三方图标在界面中正常显示，网格 8×8、共 2 页（第 1 页 64 个应用；第 2 页 62 个应用 + 含 29 个应用的「实用工具」文件夹）。
- 通过辅助功能点击 Calculator：Calculator 进程被拉起、UniLaunch 窗口自动隐藏（`is_on_screen: false`）、`state.json` 中该应用使用计数变为 1。
- 退出 Calculator 后，通过桌面级 `Option+Space` 全局快捷键成功重新唤起 UniLaunch。
- 设置抽屉打开/关闭、切换深色主题即时生效；设置页显示「当前生效：⌥ Space」，证明启动时全局热键注册成功。
- release 应用在深色主题 + 真实图标下截图核验正常；全程应用日志无报错。
- **触控板手势（0.3.0 自动屏蔽 + 退出自动恢复）**：
  - 0.2.0 链路：`dlopen` 私有框架成功，`MTDeviceCreateList` 枚举 1 个触控板设备；调试构建带 `UNILAUNCH_GESTURE_DEBUG=1` 持续收到真实原始帧 12,000+ 帧（只输出帧数/触点数/方向，不含坐标）；四指状态机 13 项单测通过。
  - 0.2.1 诊断：用户已授权（TCC `auth_value=2`）且应用运行中，但当时未点击接管，系统 `TrackpadFourFingerPinchGesture` / `TrackpadFiveFingerPinchGesture` 仍为 2，导致系统「App / 显示桌面」与 UniLaunch 同时触发。
  - 0.2.2 自动接管后偏好与 System Settings 显示已关闭，但内核事件状态调用误用了 defaults 键名，用户实测仍出现两套界面。
  - **0.3.0 自动接管实测**：启动 release 后两套触控板域自动变为 `0 / 0`，`com.apple.dock` 的 `showDesktopGestureEnabled=0`、`showLaunchpadGestureEnabled=0`，生成 `gesture_system_backup.json`；内核属性改用 `com.apple.trackpad.fourFingerPinchSwipeGesture` / `com.apple.trackpad.fiveFingerPinchSwipeGesture`（探测 `IOConnectSetCFProperties` 返回 `kr=0x0`），TCC 保持 `auth_value=2`，窗口在屏。
  - **0.3.0 退出自动恢复实测**：运行 0.3.0（PID 95306）后通过 AppleScript `quit` 正常退出 → 进程归零，两套触控板域从 `0 / 0` 恢复为 `2 / 2`，原本不存在的 Dock 两个门控键被删除，备份文件自动删除；再次启动 → 再次自动变为 `0 / 0` 并重建备份（PID 95864 常驻，窗口在屏）。
  - **张开隐藏已按需求停用**：`PinchOut` 仍由状态机识别，但 `ENABLE_PINCH_OUT_HIDE=false`，不执行隐藏。
  - **打开/切换应用**：实测 `open Calculator → open TextEdit → open /System/Applications/Calculator.app`，前台应用依次为 Calculator、TextEdit、Calculator；与 `launch_app` 使用的 `open <path>` 行为一致。
  - **点击空白隐藏**：E2E 通过浏览器预览事件验证点击 `.stage` 空白区会调用 `hideWindow`（隐藏计数 +1），点击应用图块不会误触发（计数不变）；`hide_window` 命令路径已在 0.1.0 启动应用后自动隐藏的实测中使用过。真实 Tauri 窗口上的空白点击手感仍建议用户顺手确认。
  - **仍需用户亲手验收**：物理四指收缩手势是否只唤出 UniLaunch（系统默认动作已被实测关闭，但原始触点无法脚本合成）；以及 8 列以上、8 行以上的实际窗口观感。
- **布局设置（0.2.2）**：
  - `computeLayout` 新增独立 `rows` 选项；自动模式保持原有行为（1440×900 自动为 8×6、默认每行 8 个、最多 8×8）；手动每行 4–16、每列 3–12，超过默认密度时按 1px 步进寻找能同时容纳行列的最大图标（下限 36px），仍放不下则夹紧到可容纳行列数。
  - Vitest 共 46 项（新增 5 项布局与设置用例：12 列自动缩图标、最小窗口 8 列、手动 8 行、2056×1215 下 12×8 密集网格、极端请求夹紧、行 3–12 与列 4–16 校验）；E2E 实测步进器自动 8 → 5 → 自动 → 10（图标自动缩小）→ 自动 → 8 行 → 自动。

### 5.3 未验证 / 已知限制

- **Windows、Linux 未真机编译/运行**：代码路径已实现（开始菜单 `.lnk` 扫描与 `cmd /C start` 启动；`.desktop` 解析、图标查找、`Exec` spawn 与 `gtk-launch` 回退），但本次环境只有 macOS，跨平台构建与运行仍属未验证项。
- **Windows 没有真实应用图标**：当前回退为渐变色字母块（后续可接入 Shell/ICO 提取）。
- **托盘菜单动作、macOS 应用菜单**：托盘与菜单代码已通过编译并随应用启动注册，但菜单项的点击（打开、重新扫描、退出）未做逐项自动化验证；重新扫描事件链路由前端监听函数保证，未有实测证据。
- **DMG 安装与拖拽**：DMG 内含 `Applications -> /Applications` 链接与自定义安装背景，坐标 180/480、窗口 660×400；已实测挂载后图标/Applications 位置正常。Finder 无法覆盖正在运行的 `.app`（会提示「项目正在使用中」）；macOS 版新增安装镜像监听：运行中挂载新的 UniLaunch 安装镜像会自动退出（并恢复系统手势），再次拖入 Applications 可正常替换。应用启动前已挂载的镜像、或直接从镜像内启动时不会自动退出；旧版本升级首次仍需先从菜单栏退出 UniLaunch。
- **应用图标提取依赖 macOS 自带命令**（`sips` / `osascript` JXA）；若系统策略禁用 JXA 或缓存目录不可写，对应应用回退为字母块，不影响启动。
- **无 Launchpad 系统数据库导入、无系统 Dock 集成、无自动更新、无签名公证**；发布到其他 Mac 需处理 Gatekeeper。
- 全局热键 `Option+Space` 在部分输入法/键盘布局下可能被占用，此时设置中会提示未注册并可切换预设；macOS 上未使用 F4 等需要额外系统权限的能力。
- **触控板手势的未验证项**：物理四指收缩手势是否只唤起 UniLaunch、不再出现第二个启动台，仍需用户亲手验收（原始 `MultitouchSupport` 触点无法用脚本合成）；0.3.0 已实测偏好 0/0、Dock 门控 0、内核映射属性写入成功与退出自动恢复 2/2。若仍看到第二个启动台，请排查 LaunchOS 或其他手势工具（本机 LaunchOS 在运行，其 `TrackpadGesture=0` 为关闭）。**四指张开隐藏按要求暂未启用**。仅使用内置触控板（1 个设备）验证原始帧链路，外接 Magic Trackpad、睡眠唤醒自动重启、全屏/多桌面空间切换未实测；当前阈值为收缩 ≤86%（约 14% 收缩即触发）、最短 12ms、窗口 1.2s（已开始收缩时保留进度）、触发后 100ms 冷却、80ms 内单帧手指数抖动容忍；仍需按真实手感微调。
- **系统默认手势自动接管**：四指手势开启期间应用会自动写入两个触控板偏好域与 Dock 偏好、调用私有 `NXOpenEventStatus` 写入内核手势属性并重启 Dock（`killall Dock`），生成快照 `gesture_system_backup.json`；正常退出（`RunEvent::Exit`）、关闭手势开关或点击「恢复系统默认」会按快照还原。强制结束进程（`kill -9`）或崩溃不会触发退出钩子，备份保留、系统手势维持关闭；下次正常启动并退出或手动恢复可还原。若接管期间卸载应用并删除备份/配置，系统默认四指手势会保持关闭，需要到「系统设置 → 触控板 → 更多手势」手动重新开启。
- **空白点击隐藏**：已在 E2E 验证点击空白会调用隐藏窗口、点击图块不会；真实 Tauri 窗口中的点击空白隐藏未由人工再次验收（`hide_window` 路径此前已用于启动应用后自动隐藏）。点击顶栏空白或底栏空白不触发隐藏，仅主体内容区空白与滚动区域空白触发。
- **应用必须保持运行**：四指手势依赖 UniLaunch 常驻（窗口隐藏到托盘仍有效）；退出应用或重启电脑后需重新打开 UniLaunch 才能响应手势。本版本未包含登录时自动启动。正常退出时会自动恢复系统默认四指手势（0.3.0 已实测）；强制结束进程不会触发恢复。
- **触控板手势的系统风险**：依赖私有 `MultitouchSupport.framework`，不可上架 Mac App Store；macOS 未来版本（例如 27.3 beta 已有社区报告第三方 App 读取内置触控板异常）若变更框架或 TCC 策略，手势可能失效。失效时热键/托盘仍可用，设置页会显示不支持或未运行。
- **辅助功能授权**：0.3.14 起使用 Apple Development 稳定签名，同一证书构建升级可复用授权；从 ad-hoc 版本首次切换签名需重新添加一次 `/Applications/UniLaunch.app`。未验证 macOS 27.3+「设备控制与数据访问」新面板的实际行为。

---

## 6. 开发备注

- **品牌资产**：`assets/icon.svg` 为手写矢量；生成 `assets/icon-1024.png` 后执行 `npx tauri icon assets/icon-1024.png -o src-tauri/icons` 可重生成全平台图标。
- **改设置结构**：在 `src/lib/types.ts` / `defaults.ts` 加字段，并在 `settings.ts` 的 `mergeSettings` 中做类型校验与上限保护；后端 `state.rs` 无需改动。
- **改布局规则**：只改 `src/lib/layout.ts`，`layout.test.ts` 用 1102×717、1440×900、960×640、2560×1440、2056×1215 等视口锁定自动布局与手动行列密度（每行 4–16、每列 3–12，图标缩放下限 36px）；CSS 变量 `--cols / --icon-size / --cell-w / --col-gap / --row-gap` 与返回的 `LayoutMetrics` 保持一致。设置抽屉使用步进器（`aria-label` 为「增加/减少每行应用数」「增加/减少每列应用数」）。
- **配色门禁**：`~/.config/opencode/skills/frontend-design-kit/scripts/color-check.sh src/styles.css` 给出令牌报告。注意其中 `--segment-active-bg/--segment-active-text` 的跨主题配对告警是工具按同名令牌配对的假阳性——两种主题的真实组合已用 `palette-axi contrast` 单独验算（14.56:1 与 13.77:1）。
- **浏览器端 E2E 需要网络隔离时**：`npm run test:e2e` 只访问 `127.0.0.1:1420` 的 Vite dev server，Chrome 以 `--headless` 启动，测试结束自动停止服务。
- **调触控板手势**：
  - 纯算法在 `src-tauri/src/gesture/pinch.rs`，改阈值/时间窗只需改 `PinchConfig::default()` 并补/改单测，不需要碰 C 桥接。
  - 原生桥接在 `src-tauri/src/gesture/macos/bridge.c` 与 `macos.rs`；`MTTouch` 兼容布局参考了 MIT 项目 Glide / OpenMultitouchSupport（见 `THIRD_PARTY_NOTICES.md`），升级 macOS 后如手势失效先看 `gesture_status` 的 `supported / lastError`。
  - 系统默认手势冲突处理在 `src-tauri/src/gesture/system_gestures.rs`：开启四指手势时自动接管（默认开启或重新打开开关时），写入偏好并重启 Dock，原始值保存在 `<app_config_dir>/gesture_system_backup.json`；恢复时按快照写回或删除原本不存在的键。若需临时让系统默认手势与 UniLaunch 并存，可在设置里点「恢复系统默认」（下次重新打开手势开关或重启应用仍会自动接管）。
  - 张开隐藏开关在 `macos.rs` 的 `ENABLE_PINCH_OUT_HIDE`（当前 `false`）；改为 `true` 即可启用 `PinchOut → hide_main_window`，状态机无需改动。
  - 调参时运行 `UNILAUNCH_GESTURE_DEBUG=1 ./src-tauri/target/debug/unilaunch`（或 release 可执行文件）可看帧计数与方向事件；调试输出不含触点坐标。
- **核心代码纪律**：无 `as any` / `@ts-ignore` / `@ts-expect-error` / `eslint-disable` / 空 catch；错误均带上下文提示；所有用户可见文案为中文。
