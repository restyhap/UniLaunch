# UniLaunch × LaunchOS 功能对照与差异分析

> 对照对象：本机 `/Applications/LaunchOS.app` **2.5.1**（`app.remixdesign.LaunchOS`）与 UniLaunch 当前 `0.3.0`（`569ac3c` 起后续修复）。
> 证据：LaunchOS 官方 Features 页面、`en.lproj/Localizable.strings`、二进制字段/消息名、`~/Library/Application Support/LaunchOS/LaunchOS.sqlite` 表结构；未修改 LaunchOS 数据或配置。

## 1. 实现方式与功能矩阵

| 领域 | LaunchOS 2.5.1 | UniLaunch | 评价 / 差距与改进方向 |
|---|---|---|---|
| 技术栈与数据 | 原生 AppKit/SwiftUI；Core Data SQLite（`ZAPPENTITY` / `ZGROUPENTITY` / `ZSOURCEENTITY`），含分组 `ZORDER/ZPAGE`、隐藏、来源启用状态 | Tauri 2 + React 19 + Rust；`state.json` 原子写（≤2 MiB、逐字段容错），`customOrder` token + `customFolders` 虚拟文件夹 | **优点**：轻量、跨平台、状态可读可测、不写系统 Launchpad 数据库。**缺点**：启动依赖 WebView；没有原生数据库迁移/导入导出。可加分版本 schema 与备份导入导出 |
| 应用发现与图标 | 系统/用户 Applications + 自定义目录（外置盘/虚拟机）、alias、真实路径去重、排除嵌套 `.app`；图标缓存与样式自动刷新 | `/Applications`、`/System/Applications`、`~/Applications`（两层子目录），排除 `.app` 内部/隐藏项；`Info.plist` 解析名称/Bundle/类别；`.icns→sips 192px PNG`，`CFBundleIconName` 走 JXA `NSWorkspace`，`png_is_blank` 拒绝空白占位；并发 6 + 缓存 | **优点**：无第三方依赖、空白图标防护与缓存自愈实测。**缺点**：不支持自定义目录、alias、多来源优先级/真实路径去重。可增加来源管理与 alias 解析 |
| 原生启动体验 | 全屏常驻 + 隐藏 Dock；点击/空白、Esc、Dock/菜单栏入口、Dock 右键最近/全部应用；全局快捷键、F4、热角；原生多显示器（主屏/当前屏/指针屏） | 无边框窗口 `NSScreen.frame` + 层级 25，铺满菜单栏/Dock/Sidebar；托盘菜单、全局热键（4 预设）、点击空白/Esc/重复热键关闭；固定主屏 | **优点**：真实全屏覆盖更彻底，屏幕四角/底栏完全属于启动台；托盘与热键行为可配置。**缺点**：无 F4/热角/多屏策略、无 Dock 右键菜单；覆盖 Dock 后不能点 Dock 图标切换。可先加多屏目标选择与热角/F4 |
| 触控板手势 | 原生手势回调 + 事件监听；3/4/5 指可配 `TrackpadGesture`，`TrackpadGestureState` 含 `maxProgressStep/movementVector/lockThreshold`；慢捏时图标透明度/缩放跟随进度，未达阈值取消；保留系统 Show Desktop 的兼容设计 | `MultitouchSupport.framework` 私有回调 + Rust `PinchDetector`：4 指，20% 收缩 `PinchIn`，动态极值基准/时间窗/抖动容忍；触发即显示，无连续进度；`PinchOut` 识别但禁用 | **优点**：状态机 16 项单测、慢速/抖动/反向场景可测；启动接管系统手势并快照备份，正常退出/关闭自动恢复。**缺点**：尺度阈值触发，缺少“手指进度连续跟手/取消”的原生观感；仅四指收缩；依赖辅助功能与私有框架。下一步可把识别进度以事件流发给前端，驱动透明度/缩放并在抬指未达阈值时回弹 |
| 屏蔽系统冲突手势 | 对系统手势有专门检测/冲突处理（`showDesktopGestureEnabled`、`systemGesture/desktopGesture`）；官方强调可选 3/4/5 指避免冲突 | 启动/开启时写触控板域 + Dock 门控 + 内核映射属性 `fourFingerPinchSwipeGesture/fiveFingerPinchSwipeGesture=0`、通知、重启 Dock；退出恢复 | **优点**：本机实测系统默认四指不抢占，退出恢复可重复；有手动恢复与失败提示。**缺点**：写系统偏好副作用较大（Dock 闪烁），强制退出/崩溃不恢复；可选指法少。可改用不接管系统的可选指法或崩溃恢复引导 |
| 翻页与滚动 | **原生 NSEvent 相位**：`pagedScrollAxis/pagedScrollingDelta/lastScrollTime/isPagedScrollAnimating/pagingDestination`；横向分页 + 纵向滚动两种模式；触控板跟手位移、鼠标拖页、自动跟手；鼠标滚轮支持精准/平滑鼠标并兼容 Logitech Options+；支持侧键、自然滚动、停留页记忆 | **原生 NSEvent 相位桥**（`wheel_phase.rs` 只读本地监听：finger-began/ended + momentum-began/ended，不消费事件）+ 前端 `nativeWheel` 一轮手指手势最多翻一页；鼠标/浏览器走 `wheelGestureDirection` 波形状态机（峰值/衰减武装、多帧递增累计、72ms 防连触、140ms 真静默）；`pageRef` 防同帧旧状态；离散滚轮折算 + 90ms 防抖；整条 `.pages-track` 680ms 临界阻尼弹簧 | **优点**：macOS 真实触控板以硬件相位锁定“一轮手指手势最多一页”，长划动/持续加速/惯性尾不会跳第三页，新手势替代旧惯性可立刻翻下一页；浏览器/鼠标有可单测的波形 fallback；弹簧曲线按 LaunchOS 实测拟合；首屏懒挂载 + `startTransition` 空闲预载。**缺点**：仍没有跟手连续位移、纵向滚动模式、拖页/自动翻页、侧键、停留页记忆；Windows/Linux 只能走波形 fallback；极端情况下相位事件与 DOM wheel 跨 IPC 到达顺序仍依赖 AppKit/WebView 调度（手指首帧通常为零位移）。改进：做跟手偏移与纵向模式，并给非 macOS 设计可选原生相位监听 |
| 搜索 | 当前名/原名/别名；英文首字母、缩写、驼峰、子串；中文全拼/首字母；按匹配质量排序；可搜索隐藏应用 | 去重音/大小写/全角半角归一；前缀 > 词首 > 包含；同分使用次数 + 名称；文件夹内应用命中带文件夹徽标 | **优点**：纯函数 20 项单测、结果显示所属文件夹。**缺点**：无拼音、英文首字母/驼峰/缩写，隐藏应用不可搜。可优先加拼音与首字母索引，成本低收益高 |
| 键盘/焦点 | 方向键、分页高亮跨页、`⌘←/→`、Enter 开应用/文件夹、Esc 层级关闭、`⌘,`、`⌘Q`、输入即搜 | 方向键、PageUp/Down/Home/End、Enter/Space、Esc 逐级关闭、`⌘K`、`⌘,`、`⌘Q`；文件夹弹窗内方向键限定弹窗并恢复焦点；背景 `inert` | **优点**：文件夹弹窗键盘隔离/焦点恢复比旧版更严谨，跨页键盘焦点稳定。**缺点**：缺 `⌘←/→` 翻页快捷键；高亮不能连续跨页。可补键位映射 |
| 排序/布局 | 手动、名称、添加日期、最近打开、自动使用频率；重排规则（名称/安装/打开时间/颜色）及整页重排；任意网格留空；`Fill Empty Slots`；文件夹置顶/置底；Ungroup All | 排序 default/name/recent/custom；行列 4–16 / 3–12 步进、自动最多 8×8、密集自动缩图标≥36px；顶部对齐；自定义顺序 token 可混排文件夹；文件夹拖出按默认排序回原位 | **优点**：密度/缩放/顶部对齐和拖拽落点反馈实测充分；文件夹 token 顺序与拖出归位逻辑可解释。**缺点**：没有“按使用频率自动排”、添加日期、Reorganize/Ungroup All、留空位/紧凑填充；隐藏/重命名/文件夹同步规则较简单。可加使用频率 sort 与 Ungroup All（数据模型已具备） |
| 多选与批量操作 | `⌘` 点击/框选多应用/文件夹，批量重排、移入文件夹、隐藏；可拖到 Dock | 无多选；所有操作单目标右键/拖拽 | **优点**：状态机/交互简单、误操作面小。**缺点**：应用多时整理效率低。改进：先做 `⌘` 多选 + 批量隐藏/加入文件夹，其余沿用现有 token 写入 |
| 应用与文件夹操作 | 右键显示 Finder、移动到文件夹、隐藏、Rename 别名、卸载并清理残留（需全盘访问/管理员）；文件夹重命名、解散、只剩 1 个自动溶解并就近归位；文件夹展开/收拢从源图标位置缩放；减少行跳动 | 右键打开/Finder/重命名/隐藏（可撤销）/移入废纸篓；系统应用禁用删除；自定义文件夹弹窗可内部排序、拖出成员、空文件夹清理；未实现单成员自动解散、文件夹内联改名、右键移动到指定文件夹 | **优点**：删除走原生 `NSFileManager.trashItemAtURL` 并拒绝系统路径，安全测试 3 项；拖出按默认排序回原位解决旧版追加问题。**缺点**：不清理应用残留、不支持文件夹单成员自动解散/改名/移动到指定文件夹。可先加“文件夹剩 1 项自动解散”和文件夹右键改名（已有数据字段） |
| 外观/主题 | 系统壁纸 + `WallpaperBlurRadius` 经 CoreImage `imageByApplyingGaussianBlurWithSigma:` 做真实高斯模糊；`NSGlassEffectView`（`OpenedFolderBlurView` / `glassView`）提供 Liquid Glass 材质、折射与着色；`GlassMaterial`、`BackgroundType`、`IsBlurWallpaper` 偏好 | 4 套壁纸（透明磨砂排第 1 且为默认）；全部共用“背景模糊 / 磨砂颗粒 / 雾面亮度 / 桌面透出”四项独立参数与自动模式（默认 30px / 20% / 60% / 20%）；透明磨砂使用原生 `NSVisualEffectView` 的 `CABackdropLayer.gaussianBlur.inputRadius` 做 0–60px 真实模糊，其余壁纸以 CSS 模糊+backdrop 透明度联动 | **优点**：保留实时背后窗口轮廓，同时真实高斯半径、霜纹颗粒与控制亮度分离（不再用单一透明度伪装磨砂）；9 语言文案、无外部资源。**缺点**：尚无 LaunchOS 的 Liquid Glass 折射/高光材质预设、系统壁纸抓取、图标风格/动态日历/隐藏文件夹名称单控。可继续加玻璃材质预设与图标风格 |
| 窗口模式/布局自适应 | 全屏窗口 + 轻量窗口浏览模式；隐藏 Dock；多显示器尺寸变化重算 | 仅全屏无边框；固定主屏；尺寸变化重算行列/图标 | **优点**：全屏覆盖没有边框/标题栏干扰。**缺点**：无窗口浏览模式；外接屏/全屏 Space 切换未适配 |
| 数据迁移与备份 | 导入系统 Launchpad 布局、其他 launcher；导出/导入 `.launchos` 备份；点击空白关闭、停留页记忆可配置 | `state.json` 自动保存/读取（v1 classic→v2 flat 迁移）；无导入导出、无停留页记忆 | **优点**：JSON 小、容错与原子写完整、迁移可测。**缺点**：换机/重装只能手拷配置；不能沿用旧 Launchpad 组织。可加 ZIP/JSON 导出导入与版本校验 |
| 商业化与运维 | Pro 授权/设备管理/自动更新/日志诊断/反馈；部分功能需全盘访问/管理员 | 免费本地应用；无网络请求、无遥测、无授权；辅助功能按需授权；设置页诊断/配置目录/退出 | **优点**：隐私边界清晰、离线可用、代码与数据都可审计。**缺点**：无更新通道与崩溃日志收集；出问题需用户手动导出。可通过 README/VERIFICATION 留本地诊断入口，不必引入账号体系 |
| 性能与测试 | 官方称 120Hz 适配、原生滚动跟手、连续偏移 | 首屏仅挂载当前页，目标页同步/其余 `requestIdleCallback + startTransition` 预载；无分页网格入场动画；`.app overflow:clip`；图标懒加载 async；Vitest 66（wheel 8 + nativeWheel 4）、Rust 39、E2E 98；弹簧 680ms | **优点**：可自动化回归比例高，首屏/焦点/拖拽偷滚有专门断言；不常驻每图标 `will-change`。**缺点**：WebView 整页大图层仍可能占用合成内存；Windows/Linux 仍走波形启发式，未在 120Hz 外接屏定量测帧。可加真实机 FPS/长任务采样，并继续完善非 macOS 原生相位源与跟手位移 |

## 2. 本次“一次滑动跳多页 / 连续两次到不了第三页”根因与修复

### 根因
1. 旧 `wheelGestureDirection` 在触发后用 `reaccelerated = abs > lastAbs * 1.8` 单帧判断新手势：惯性尾从 6 抖到 12 就满足条件，再次累计到 48 → 一次物理滑动翻两页（第 1 页直接到第 3 页）。
2. 旧逻辑任意反号事件都会 `reversed` 重置状态：触控板末端的小反向噪声可清锁，随后同向惯性继续累计 → 再次翻页。
3. 旧逻辑要求 `now - lastEventAt > 180ms` 或 1.8 倍跳变才解锁；平滑触控板/鼠标持续每 16ms 发惯性事件时 `lastEventAt` 一直刷新，第二划幅度若不到 1.8 倍会完全被吞，出现“延迟很长、两次划动也到不了第三页”。
4. 旧 E2E 在两次滑动之间 `delay(220)`，掩盖了连续手势卡死；旧测试只覆盖了单次尾部分衰减。
5. `handleStageWheel` 用渲染闭包里的 `safePage` 计算目标；同一帧多个方向意图可能拿到旧页码。

### 修复
- 重写状态机：触发后进入惯性锁并记录峰值；惯性衰减到峰值 55%（且不高于 10px）后才武装候选；候选必须高于衰减地量 `1.35×`、同向至少 2 帧、逐帧不下降、累计 ≥48 且距触发 ≥72ms，才视为下一次滑动；单帧噪声尖峰与反号抖动不再清锁/触发。
- 真正静默 140ms 才重置整轮手势；不再需要两次滑动之间等静默或大倍率重新加速。
- `pageRef` 立即记录排队目标页，同帧连续意图不会用旧 `safePage` 覆盖。
- 离散滚轮 `deltaMode` 行/页折算并 90ms 防抖；触控板/平滑鼠标继续走像素状态机。
- 新增 8 项 wheel 单测（噪声惯性、反号抖动、反向新滑动、无长停顿连续两滑到第三页等）与真实逐帧 E2E 轨：一次带噪声尾滑动只到第 2 页，紧接着第二滑到第 3 页（80 项断言全部通过）。

### 仍建议的下一步
已追加 macOS 只读 `NSEvent` 相位桥：`wheel_phase.rs` 转发 `finger-began/finger-ended/momentum-began/momentum-ended`，前端 `nativeWheel.ts` 以一次手指按下到抬起为一轮且 `fired` 后同轮不再触发，彻底区分“单次长划动到第 2 页”与“第二次按下才去第 3 页”；鼠标与非 macOS 继续用波形状态机。剩余可做的是非 macOS 原生相位源与跟手位移。
