# UniLaunch

> 跨平台 Launchpad 风格启动台 —— 以 LaunchOS 为体验原型，用 Tauri 2 + React 19 + Rust 实现。
> 点一下热键或四指一捏，整块屏幕变成你的应用控制台；搜索、分页、文件夹、整理、启动，一气呵成。

| | |
|---|---|
| **当前版本** | 0.2.1 |
| **已实测平台** | macOS 27.2 · arm64（构建、扫描、图标、启动、热键、单实例、安装包、触控板原始帧监听） |
| **代码支持平台** | macOS / Windows / Linux（后两者已实现扫描/启动逻辑，尚未在真机编译验证，见「跨平台支持与限制」） |
| **分发产物** | `src-tauri/target/release/bundle/macos/UniLaunch.app`、`src-tauri/target/release/bundle/dmg/UniLaunch_0.2.1_aarch64.dmg` |
| **运行时依赖** | WebView（macOS 用系统 WKWebView，Windows 用 WebView2，Linux 用 WebKitGTK）；不依赖任何在线服务 |

---

## 1. 产品设计

### 1.1 原型与定位

LaunchOS 把 macOS 26+ 失去的 Launchpad 体验带了回来：全屏毛玻璃壁纸、居中的大图标网格、顶部胶囊搜索、分页圆点、文件夹、拖拽整理、右键管理。UniLaunch 保留这套经过验证的交互骨架，同时做三件 LaunchOS 不做的事：

1. **全平台**：同一套 Tauri 2 工程面向 macOS、Windows、Linux。
2. **现代桌面质感**：四套可切换的 Aurora 壁纸 + 磨砂玻璃面板 + 深浅主题，全部用原生 CSS 变量实现，可离线运行。
3. **防御式架构**：借用了从 LaunchOS 保护机制研究中得到的经验——**敏感动作只认后端发放的 id，私钥/凭据永不进入客户端逻辑，数据不出本机**（详见 §4）。本版本不包含付费墙、破解或任何绕过第三方授权的内容。

### 1.2 与 LaunchOS 的能力对照

| 能力 | LaunchOS（原型） | UniLaunch 0.2.1 |
|---|---|---|
| 全屏应用网格 + 毛玻璃壁纸 | 有 | 有（4 套壁纸 / 磨砂强度可调 / 深浅主题） |
| 顶部搜索 | 有 | 有；支持重命名、去重音、结果按前缀 > 词首 > 包含排序，命中文件夹内应用并显示来源角标 |
| 分页圆点 / 页面切换 | 有 | 有；支持点击、滚轮横滑、方向键跨页、PageUp/PageDown、Home/End |
| 文件夹 | 系统文件夹（Utilities/Other/Games 等） | 有；「经典」只折叠系统实用工具，「按类别分组」同类 ≥2 折叠，「全部平铺」不折叠；文件夹内可独立启动/搜索/管理 |
| 应用图标 | 原生高清图标 | 自动提取真实图标（macOS：`sips` 解析 `.icns` + JXA/NSWorkspace 处理仅 Assets.car 的现代应用），缓存 192px PNG，失败回退渐变色字母块 |
| 右键快捷菜单 | 有 | 有（打开、在访达/资源管理器/文件管理器中显示、重命名、隐藏、整理布局；菜单可键盘操作） |
| 拖拽整理 | Pro 功能 | 有；「整理」模式下拖动重排并持久化为自定义顺序、点 × 隐藏（可撤销） |
| 隐藏 / 重命名 / 批量恢复 | Pro 功能 | 有；设置 → 应用管理可恢复隐藏应用、一键还原全部自定义名称 |
| 布局自定义 | Pro 功能（行列/网格） | 有；自动列数或固定 5–8 列、图标大中小、显示/隐藏名称；网格容量与分页共用同一份计算 |
| 最近使用 / 使用频率 | 部分 | 有；记录启动次数与最近使用时间，可按「最近使用」排序 |
| 全局热键唤起 | 有（F4 / 触控板等） | 有；默认 `Option + Space`（其他平台 `Alt + Space`），可在设置中切换 4 个预设；失败自动回退并提示 |
| 触控板四指捏合唤起 | 有（Pro：Launch with Trackpad Gesture） | 有（macOS）；所有界面与桌面生效：四指收缩显示、张开隐藏；支持不抬手的连续开合；读取原始触控板触点（私有 `MultitouchSupport.framework`），需辅助功能授权；检测并可一键接管/恢复系统默认的「App / 显示桌面」四指手势 |
| 系统 Dock 集成 | 有 | 不做（跨平台不可移植）；改为托盘常驻 + 自身分页/整理 |
| 导入原生 Launchpad 布局 | 有 | 未实现（数据格式不可跨平台移植，且涉及读取系统私有数据库） |
| 付费 / 试用授权 | 有 | 本版本不含商业化授权；仅在本机保存设置与统计 |

### 1.3 视觉与交互规范

- **层次**：整个窗口就是一块启动台。壁纸全屏、顶栏只放品牌胶囊 + 搜索框 + 三个圆形玻璃按钮（整理 / 重新扫描 / 设置）；主体大网格居中；底栏只留分页圆点与一行极淡的操作提示。
- **网格**：`8×6 = 48` 格（1440×900 逻辑视口）/ `7×5 = 35`（1102×717）/ `6×4`（最小窗口 960×640 之上）；尺寸变化后行列数和分页容量自动重算，页面空位自动补齐。
- **反馈**：图标悬停上浮 4px、按压缩小；应用启动中脉冲；启动失败/隐藏/重命名均有玻璃 Toast；隐藏支持一键撤销。
- **动效**：页面切换水平滑入（按前进/后退方向）、文件夹展开淡入、整理模式图标轻微摆动、抽屉从右滑入；全部使用 `transform` / `opacity`，时长 160–480ms，统一 `cubic-bezier(0.16, 1, 0.3, 1)` 缓动。系统启用「减少动态效果」时全部停用。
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
| **四指收缩 / 四指张开（触控板，全局）** | **显示 / 隐藏 UniLaunch**；在任意应用、桌面或文件管理器上均生效（macOS，需辅助功能授权） |

> 全局唤醒热键与上表独立：窗口隐藏时按 `Option+Space`（macOS）或设置的组合即可唤出；再次按下隐藏。托盘图标左键（Windows/Linux 视桌面环境）或菜单项「打开 UniLaunch」也能唤出。触控板手势是**方向性**的：收缩永远显示并聚焦，张开永远隐藏（不随热键的 toggle 状态变化）；不抬手时「收缩 → 张开 → 收缩」可连续开合。

---

## 2. 功能清单

- **本机应用发现**：扫描 `/Applications`、`/System/Applications`、`~/Applications`（含两层子目录），排除 `.app` 内部与隐藏文件；解析 `Info.plist` 的名称、Bundle ID、类别。
- **图标流水线**：`.icns → sips → 192px PNG`；只有 `CFBundleIconName`（Assets.car）的应用通过系统自带 `osascript` JXA 调 `NSWorkspace.iconForFile` 获取真实图标；全部图标按应用稳定 id 缓存在 `app_cache_dir/icons`，应用更新后（以 `Info.plist` mtime 判断）自动重建；并发上限 6；最终以 data URL 随应用列表一次性返回。
- **启动**：仅后端维护的 `app id → 可执行目标` 表可被启动；前端不能传任意路径/命令。macOS 使用 `open <App>`；Windows 使用 `cmd /C start "" <lnk>`；Linux 解析 `.desktop` 的 `Exec` 后直接 spawn，失败时降级 `gtk-launch`。
- **搜索**：对显示名做去重音、大小写不敏感匹配；前缀 > 词首 > 包含；同分按使用次数、名称排序；文件夹内应用也能被命中并看到所属文件夹角标。
- **文件夹与布局**：经典 / 按类别 / 全平铺三种模式；固定列数会在窗口过窄时收窄到可容纳列数。
- **整理模式**：拖动应用调整顺序（HTML5 DnD，带拖拽态、目标高亮、落点插入），自动切换为自定义排序；右上角 × 隐藏并弹出可撤销 Toast；完成后退出并保留顺序。
- **右键菜单**：打开、在访达/资源管理器中显示、重命名、隐藏、整理布局；支持方向键 / Home / End 导航；自动夹紧到视口内。
- **重命名**：只影响 UniLaunch 内的显示名；修改后立即参与排序与搜索；可由设置中的「全部还原」清空。
- **设置抽屉**：
  - 外观：主题（跟随系统 / 浅色 / 深色）、壁纸（极光 / 晨雾 / 暮色 / 石墨，带缩略预览）、背景磨砂 0–36px、图标大小（小 / 中 / 大）、显示应用名称。
  - 布局：每行列数（自动 / 5 / 6 / 7 / 8）并实时显示「当前 N 列 × M 行，每页 K 格」、文件夹分组、排序方式。
  - 唤醒与启动：全局唤醒快捷键（4 个预设 + 当前生效展示 + 占用/失败提示）、启动后是否隐藏启动台。
  - 触控板手势（仅 macOS）：四指捏合开关（默认开启）、监听与权限状态展示、授权辅助功能、打开系统设置、重新检测；设置抽屉打开期间每 1.5 秒自动刷新状态。
  - 应用管理：已发现 / 已隐藏 / 已重命名统计、重新扫描、打开配置目录、隐藏列表逐项恢复、重命名全部还原。
  - 关于：版本、运行平台、配置目录、快捷键速查、退出按钮、隐私声明。
- **全局四指手势（macOS）**：
  - Rust/C 桥接层（`src-tauri/src/gesture/`）通过 `dlopen` 使用私有 `MultitouchSupport.framework`，在应用后台/窗口隐藏时也持续接收触控板原始触点；仅统计落下的手指（`making` / `touching`），不拦截、不修改系统手势。
  - 纯 Rust 状态机识别：恰好 4 指、平均两两距离（6 对）相对基准收缩到 ≤ 72% → `PinchIn`；在已触发的基准上张开到 ≥ 138% → `PinchOut`；最短 20ms / 窗口 700ms / 触发后 120ms 冷却 / 每次触发后只接受反向手势；抬手即复位。平移、旋转、轻微抖动、慢速停留、2/3/5 指均不会触发。
  - `PinchIn` → 主线程 `show + set_focus`；`PinchOut` → 主线程 `hide`。监听器新启动时枚举所有可用触控板（`MTDeviceCreateList`，回退 `MTDeviceCreateDefault`），并在后台每 5 秒检查 `MTDeviceIsRunning`，睡眠唤醒/句柄失效时自动重启监听。
  - 权限：启动时若检测到未授权会自动触发一次系统辅助功能授权提示（并弹出可一键打开设置的 Toast）；设置里可再次请求授权、打开「系统设置 → 隐私与安全性」对应面板、重新检测（重新注册设备回调）。
  - 系统默认手势冲突：macOS 默认把四指捏拢绑定为系统「App」、四指张开绑定为「显示桌面」。UniLaunch 的原始监听是只读的，无法阻止系统动作抢占；因此启动时会检测这两个系统默认手势，设置页给出醒目警告，用户点击「关闭系统默认并接管四指手势」后：备份原 `defaults` 到 `<app_config_dir>/gesture_system_backup.json` → 关闭两个系统手势（内置/蓝牙触控板域 + Dock 门控键）→ 通过私有 `NXOpenEventStatus`/`IOConnectSetCFProperties` 立即生效 → 重启 Dock。可随时点击「恢复系统默认」按快照精确还原；关闭 UniLaunch 的四指手势开关时也会自动恢复系统手势。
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
│   │   └── *.test.ts           Vitest 单测（41 个）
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
    → PinchOut：run_on_main_thread { hide_main_window }
  设置开关 → set_gesture_enabled（停/启监听）→ gesture_status 状态轮询（抽屉打开时 1.5s）
  健康线程（5s）→ MTDeviceIsRunning 失效时自动 stop + start（睡眠唤醒恢复）
  系统默认手势冲突 → gesture_status 检测 Trackpad*PinchGesture（两套触控板域）
    → takeover_system_gestures：备份快照 → 写 0 / Dock 门控关闭 → NXOpenEventStatus 立即生效 → killall Dock
    → restore_system_gestures / 关闭手势开关：按快照还原（原本不存在的键删除）
```

### 3.2 关键设计决定

| 问题 | 取舍 | 理由 |
|---|---|---|
| 布局与分页 | 用 `computeLayout` 同一份纯函数同时算 CSS 网格与 `pageSize` | 杜绝「显示了 35 格却按 48 分页」这类视觉/逻辑漂移；可单测 |
| 目录/搜索/文件夹 | 纯函数 `buildCatalogView` + `searchCatalog`，React 层只做 memo | 业务规则与视图解耦，易测、易复核 |
| 图标缓存 | Rust 侧磁盘缓存 192px PNG，data URL 回传 | WKWebView 不适合直接显示 `.icns`；data URL 不需要放开文件系统作用域或 asset 协议 |
| 已注册应用启动 | 前端只传 id；目标表在后端 | 把「启动任意程序」的能力收窄为「启动扫描结果中的程序」 |
| 配置读写 | 前端定义结构，后端只校验 JSON 对象、大小、原子落盘；读取时前端逐字段合并 | 后续加设置字段不需要迁移后端；损坏配置不拖垮启动 |
| 全局热键切换 | 先注册新组合，成功后再注销旧组合 | 新组合被占用时不会把用户唯一可用的热键弄丢 |
| 触控板手势 | 原生 Rust/C 层读原始触点，纯 Rust 状态机判定方向；`PinchIn` 只显示、`PinchOut` 只隐藏 | WebView 收不到全局手势；方向性语义比 toggle 更符合「收缩显示、张开隐藏」；不依赖 WebView 是否存活/可见 |
| 手势连续反向 | 触发后进入「只接受反向手势」相位，基准固定在本次触发时的指间距 | 支持不抬手连续开合；同方向继续移动不会重复触发；抬手立即复位 |
| 手势权限 | 不阻塞监听启动，状态如实上报未授权并给出授权/检测入口；启动不自动弹系统授权框 | 不打扰首次启动；授权后曲线可用且用户能看懂失败原因 |
| 浏览器预览 | `api.ts` 在非 Tauri 环境回退到示例数据 + localStorage | `npm run dev`、E2E 可独立于 Rust 运行；真实环境全部走 Tauri 命令 |

### 3.3 安全与防滥用（从 LaunchOS 保护机制研究得到的落地经验）

- **客户端只持有「可公开」的能力**：不内嵌任何密钥，不访问授权服务器；本版本没有可被绕过的付费校验逻辑。
- **最小权限面**：Tauri capability 只开放 `core:default`，未启用 fs / shell / dialog 插件；所有系统动作（打开应用、打开配置目录、退出、隐藏窗口）都是后端具名命令且参数受限。
- **启动目标白名单即扫描结果**：`launch_app` 不接受路径或 shell 字符串，只接受后端生成的 id。
- **CSP**：`default-src 'self'`；只允许 `data:`/`blob:` 图片（图标/壁纸噪点）与 Tauri IPC；禁止远程脚本。
- **不落敏感数据**：日志不记录应用路径、邮箱、许可证；`state.json` 只存显示偏好与本地使用计数。应用列表与图标缓存只写本机缓存目录，不做任何上传。手势回调只在内存中瞬时处理触点坐标，不落盘、不外发；可选调试日志 `UNILAUNCH_GESTURE_DEBUG=1` 也只输出帧数/触点数/方向，不打印坐标。
- **进程与环境边界**：macOS 启动用 `Command::new("open").arg(path)`，参数逐个传递、不经过 shell；Linux 字段码先清洗再 spawn；Windows 路径拒绝双引号。
- **触控板手势的边界**：手势监听只读原始触点（`making`/`touching`），不调用任何注入或拦截接口；需要用户授予辅助功能权限；使用私有 `MultitouchSupport.framework`，因此**不适用于 Mac App Store**，且未来 macOS 版本若变更该框架，会由 `gesture_status` 报告不可用并回退到热键/托盘，不影响应用其余功能。系统默认手势的关闭/恢复只在用户点击设置中的按钮（或关闭本应用手势开关）时执行，写入前先保存完整快照，恢复时精确写回或删除原本不存在的键。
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
src-tauri/target/release/bundle/dmg/UniLaunch_0.2.1_aarch64.dmg
```

> 安装包是**本机 arm64 构建 + ad-hoc 签名**，未使用 Apple Developer ID，也未经过 Apple 公证。拷贝到其他 Mac 时 Gatekeeper 可能提示「未验证的开发者」，需在「系统设置 → 隐私与安全性」中放行，或右键 → 打开。如需对外正式分发，请配置 Developer ID 证书、Hardened Runtime 与 notarization 后重新 `tauri build`。

### 4.2.1 启用四指手势（macOS）

> **前提：UniLaunch 必须保持运行**（关闭窗口只会隐藏到托盘/菜单栏，`⌘Q` 或托盘菜单「退出」才会退出）。应用未运行时四指手势不会触发 UniLaunch；如果之前关闭过系统默认手势，则会表现为手势无反应。

1. 打开 UniLaunch，打开右上角「设置 → 触控板手势」。若检测到尚未授权，启动时会自动弹出一次系统辅助功能授权提示；也可在设置中点击「授权辅助功能」。
2. 在系统授权提示中点击打开系统设置，然后在「系统设置 → 隐私与安全性 → 辅助功能」中打开 **UniLaunch** 的开关（macOS 27.3 及以后版本显示为「设备控制与数据访问」）。回到 UniLaunch 设置点击「重新检测」，状态应变为「运行中 · N 个触控板设备」且不再提示未授权。
3. **处理系统默认手势冲突（关键）**：macOS 默认的「App」（四指捏拢）与「显示桌面」（四指张开）会与 UniLaunch 同时触发并抢占画面。设置页检测到冲突时会显示黄色警告卡片；点击「**关闭系统默认并接管四指手势**」即可由 UniLaunch 备份并关闭这两个系统手势（短暂重启 Dock 生效）。也可以在「系统设置 → 触控板 → 更多手势」中手动把「App（捏拢拇指和其他三指）」与「显示桌面（张开拇指和其他三指）」设为关闭。
4. 在任意界面或桌面：**四指收缩（捏合）显示 UniLaunch，四指张开隐藏**。不抬手时连续开合也可以。可用 `Esc`、托盘或 `Option+Space` 作为替代入口。
5. 若想恢复系统默认四指手势：点击设置中的「恢复系统默认」，或把 UniLaunch 的「四指捏合手势」开关关掉（会自动恢复接管前的系统设置）。
6. 若手势无反应：确认 UniLaunch 正在运行、开关开启、辅助功能已授权、系统默认手势已关闭（冲突卡片消失），然后点击「重新检测」。当前安装包是 ad-hoc 签名，重新编译/替换 `.app` 后系统可能把它当成新的应用，需要先移除旧授权条目再加入新包。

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
| `npm test` | 5 个测试文件：catalog（15）、layout（10）、pagination（5）、settings（8）、format（3），共 41 个测试用例 | 41/41 通过 |
| `npm run test:e2e` | 浏览器演示模式真实点击/键盘/拖放/右键/抽屉/持久化，共 49 项断言（需要本机 Chrome；可用 `PLAYWRIGHT_CHROME_PATH` 指定） | 49/49 通过（Google Chrome headless） |
| `cd src-tauri && cargo test` | 30 个 Rust 单测：既有 14 项（类别映射、`.desktop` 解析、id、state）、四指手势状态机 13 项、系统默认手势冲突/备份/恢复 3 项 | 30/30 通过 |
| `npm run build` | `tsc --noEmit && vite build` | 通过（dist JS 约 291 KB / gzip 90 KB；CSS 约 37 KB） |
| `npx tauri build` | release 编译 + `.app` + `.dmg` 打包 | 通过：`UniLaunch.app` 4.16 MiB，`UniLaunch_0.2.1_aarch64.dmg` 2.88 MiB |
| `hdiutil verify` | DMG 校验和 | `VALID`；SHA-256 `b98c311b1acf5246ae0425f28722693375f90e555ee2641e5e68d7f3924ebb5b` |
| `codesign -dv` | 签名状态 | ad-hoc（预期，见 §4.2）；`CFBundleIdentifier=com.unilaunch.desktop`，版本 `0.2.1`，arm64 |
| `plutil -p .../Info.plist` | 权限用途说明合并 | 包含 `NSAccessibilityUsageDescription` |

E2E 覆盖的具体路径：首屏 8×6 / 2 页 → 搜索 "fig" 并 Enter 启动 Figma → 使用计数持久化 → Esc 清空 → 第 2 页 → 打开「实用工具」文件夹（7 项）→ 焦点自动落在首项 → 方向键移动 → Esc 返回并还原焦点 → ⌘K/方向键/Enter 启动 → PageDown/PageUp 翻页并还原焦点 → 右键菜单 → 重命名并全选 → 刷新后保留 → 搜索新名称 → 隐藏与撤销 → 整理模式拖放排序（Figma 拖到 Firefox 后）→ 整理模式 × 隐藏/撤销 → 设置开关/壁纸/主题/图标大小/列数/排序 → Esc 关闭焦点还原 → 刷新后持久化检查。

### 5.2 本机真实 Tauri 运行实测

- Debug 与 release 构建均成功启动；release 二进制重复 `open -na` 两次只保留 **1 个进程**（单实例生效）。
- 真实扫描得到 **155 个应用**，生成 **155 个 192×192 图标缓存**（≈3.5 MB）；真实系统/第三方图标在界面中正常显示，网格 8×8、共 2 页（第 1 页 64 个应用；第 2 页 62 个应用 + 含 29 个应用的「实用工具」文件夹）。
- 通过辅助功能点击 Calculator：Calculator 进程被拉起、UniLaunch 窗口自动隐藏（`is_on_screen: false`）、`state.json` 中该应用使用计数变为 1。
- 退出 Calculator 后，通过桌面级 `Option+Space` 全局快捷键成功重新唤起 UniLaunch。
- 设置抽屉打开/关闭、切换深色主题即时生效；设置页显示「当前生效：⌥ Space」，证明启动时全局热键注册成功。
- release 应用在深色主题 + 真实图标下截图核验正常；全程应用日志无报错。
- **触控板手势（0.2.0 新增，0.2.1 修复默认手势抢占）**：
  - `bridge.c` 在 macOS 27.2.1 上 `dlopen` 私有框架成功，`MTDeviceCreateList` 枚举到 1 个触控板设备并启动监听；调试构建带 `UNILAUNCH_GESTURE_DEBUG=1` 实测持续收到真实原始触点帧（连续 12,000+ 帧，覆盖 1/2 指等状态），说明原始触控板数据链路真实可用。
  - 纯 Rust 检测器 13 项单测全部通过：四指流体收缩→张开→再收缩、同方向不重复、2/3/5 指不触发、小幅抖动/平移/旋转不触发、慢速停留不触发、抬起后可重新触发、冷却与时钟回退处理等。
  - release 构建的 `Info.plist` 已合并 `NSAccessibilityUsageDescription`；release 应用设置页正确显示「尚未授予辅助功能权限」并给出「授权辅助功能 / 打开系统设置 / 重新检测」；调试构建（从带辅助功能权限的开发环境启动，`AXIsProcessTrusted()=true`）设置页显示「运行中 · 1 个触控板设备」。
  - **0.2.1 对“四指收缩和打开都有默认动作、看不到 UniLaunch”的诊断**：当时 `pgrep` 无 UniLaunch 进程（`state.json` 最后修改为 12-22 20:29，之后未启动过应用）；TCC 数据库 `kTCCServiceAccessibility|com.unilaunch.desktop|0`（未授权）；系统默认 `TrackpadFourFingerPinchGesture=2`、`TrackpadFiveFingerPinchGesture=2`，TrackpadExtension 本地化字符串确认「捏拢拇指和其他三指 → App」「张开拇指和其他三指 → 显示桌面」。三项叠加导致默认动作照常执行、UniLaunch 既不运行也未被授权。
  - 0.2.1 修复：① 启动时未授权自动触发一次系统辅助功能授权提示；② 启动时检测系统默认四指手势冲突并 Toast/设置页警告；③ 设置页提供「关闭系统默认并接管四指手势」与「恢复系统默认」（快照备份 + trackpad/Dock defaults + `NXOpenEventStatus` 内核即时生效 + 重启 Dock）；④ 关闭 UniLaunch 手势开关时自动恢复系统默认。`NXOpenEventStatus` 句柄在本机探测可用（非零 `handle`）；系统手势管理新增 3 项单测（30/30 通过）。
  - **仍未由自动化验证**：物理四指手势的真人验收、以及诊断时因屏幕锁定未能用 CUA 实际点击「接管 / 恢复」按钮（接管逻辑的 defaults 读写路径与恢复实现已通过编译与单测；备份解析/冲突判断/`NXOpenEventStatus` 可用性已单独验证）。用户解锁后按 §4.2.1 点击并验收。

### 5.3 未验证 / 已知限制

- **Windows、Linux 未真机编译/运行**：代码路径已实现（开始菜单 `.lnk` 扫描与 `cmd /C start` 启动；`.desktop` 解析、图标查找、`Exec` spawn 与 `gtk-launch` 回退），但本次环境只有 macOS，跨平台构建与运行仍属未验证项。
- **Windows 没有真实应用图标**：当前回退为渐变色字母块（后续可接入 Shell/ICO 提取）。
- **托盘菜单动作、macOS 应用菜单**：托盘与菜单代码已通过编译并随应用启动注册，但菜单项的点击（打开、重新扫描、退出）未做逐项自动化验证；重新扫描事件链路由前端监听函数保证，未有实测证据。
- **DMG 挂载后的拖拽布局**：`hdiutil verify` 通过，但本次未挂载 DMG 逐项检查 `Applications` 快捷方式与坐标（尝试挂载时被工具权限拦截，未绕过）。Tauri 默认 DMG 模板包含 `Applications` 链接。
- **应用图标提取依赖 macOS 自带命令**（`sips` / `osascript` JXA）；若系统策略禁用 JXA 或缓存目录不可写，对应应用回退为字母块，不影响启动。
- **无 Launchpad 系统数据库导入、无系统 Dock 集成、无自动更新、无签名公证**；发布到其他 Mac 需处理 Gatekeeper。
- 全局热键 `Option+Space` 在部分输入法/键盘布局下可能被占用，此时设置中会提示未注册并可切换预设；macOS 上未使用 F4 等需要额外系统权限的能力。
- **触控板手势的未验证项**：四指收缩/张开的**真人手势**尚未在自动化中验收（无法脚本合成 MultitouchSupport 原始触点）；仅使用内置触控板（1 个设备）验证了原始帧链路，外接 Magic Trackpad、睡眠唤醒后的自动重启、全屏应用/多桌面空间切换未逐项实测。手势识别阈值（收缩 ≤ 72% / 张开 ≥ 138% / 窗口 700ms）为首版参数，可能需要按实机手感微调。
- **系统默认手势接管**：会写入两个触控板偏好域与 Dock 偏好并重启 Dock，属于系统级改动，只在用户点击按钮或关闭本应用手势开关时执行；备份文件 `gesture_system_backup.json` 用于精确恢复。接管期间如果卸载应用或删除备份文件，系统默认手势将保持关闭，需要先在应用内点击「恢复系统默认」或在「系统设置 → 触控板 → 更多手势」重新打开。系统若在后续版本更改手势偏好键名，冲突检测/接管可能失效，此时按设置卡片中的「打开触控板设置」手动关闭即可。
- **应用必须保持运行**：四指手势依赖 UniLaunch 常驻（窗口隐藏到托盘仍有效）；退出应用或重启电脑后需重新打开 UniLaunch 才能响应手势。本版本未包含登录时自动启动。
- **触控板手势的系统风险**：依赖私有 `MultitouchSupport.framework`，不可上架 Mac App Store；macOS 未来版本（例如 27.3 beta 已有社区报告第三方 App 读取内置触控板异常）若变更框架或 TCC 策略，手势可能失效。失效时热键/托盘仍可用，设置页会显示不支持或未运行。
- **辅助功能授权**：ad-hoc 签名重新构建/替换 `.app` 后需要重新授权；当前未验证 macOS 27.3+ 的「设备控制与数据访问」新授权面板的实际行为（说明文案已按 LaunchOS 官方 FAQ 提示）。

---

## 6. 开发备注

- **品牌资产**：`assets/icon.svg` 为手写矢量；生成 `assets/icon-1024.png` 后执行 `npx tauri icon assets/icon-1024.png -o src-tauri/icons` 可重生成全平台图标。
- **改设置结构**：在 `src/lib/types.ts` / `defaults.ts` 加字段，并在 `settings.ts` 的 `mergeSettings` 中做类型校验与上限保护；后端 `state.rs` 无需改动。
- **改布局规则**：只改 `src/lib/layout.ts`，`layout.test.ts` 用 1102×717、1440×900、960×640、2560×1440 等视口锁定行为，并与 CSS 变量 `--cols / --icon-size / --cell-w / --col-gap / --row-gap` 同步。
- **配色门禁**：`~/.config/opencode/skills/frontend-design-kit/scripts/color-check.sh src/styles.css` 给出令牌报告。注意其中 `--segment-active-bg/--segment-active-text` 的跨主题配对告警是工具按同名令牌配对的假阳性——两种主题的真实组合已用 `palette-axi contrast` 单独验算（14.56:1 与 13.77:1）。
- **浏览器端 E2E 需要网络隔离时**：`npm run test:e2e` 只访问 `127.0.0.1:1420` 的 Vite dev server，Chrome 以 `--headless` 启动，测试结束自动停止服务。
- **调触控板手势**：
  - 纯算法在 `src-tauri/src/gesture/pinch.rs`，改阈值/时间窗只需改 `PinchConfig::default()` 并补/改单测，不需要碰 C 桥接。
  - 原生桥接在 `src-tauri/src/gesture/macos/bridge.c` 与 `macos.rs`；`MTTouch` 兼容布局参考了 MIT 项目 Glide / OpenMultitouchSupport（见 `THIRD_PARTY_NOTICES.md`），升级 macOS 后如手势失效先看 `gesture_status` 的 `supported / lastError`。
  - 系统默认手势冲突处理在 `src-tauri/src/gesture/system_gestures.rs`：只在用户点击接管时写入偏好并重启 Dock，原始值保存在 `<app_config_dir>/gesture_system_backup.json`；恢复时按快照写回或删除原本不存在的键。
  - 调参时运行 `UNILAUNCH_GESTURE_DEBUG=1 ./src-tauri/target/debug/unilaunch`（或 release 可执行文件）可看帧计数与方向事件；调试输出不含触点坐标。
- **核心代码纪律**：无 `as any` / `@ts-ignore` / `@ts-expect-error` / `eslint-disable` / 空 catch；错误均带上下文提示；所有用户可见文案为中文。
