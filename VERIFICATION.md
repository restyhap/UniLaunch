# UniLaunch 0.2.0 验证记录

> 环境：macOS 27.2.1（arm64）、Node v24.24、rustc 1.96、Tauri 2.13.1 / tauri-plugin-global-shortcut 2.4.1 / single-instance 2.5.5。
> 验证原则：只记录真实运行结果；未验证项单独列在末尾。0.2.0 新增 macOS 全局四指捏合手势（收缩显示、张开隐藏）。

## 1. 对照交付目标的检查单

| 目标 | 状态 | 证据 |
|---|---|---|
| Tauri 2 + React/TS 实现跨平台 Launchpad 风格启动台 | 已交付 | `src-tauri/`、`src/`、`README.md` §1–§3；macOS release 实跑 |
| 应用扫描 / 图标提取 / 启动 | 已实测（macOS） | 真实 release 扫描 155 个应用、生成 155 张 192px 图标；网格 8 列 × 8 行 / 2 页（第 2 页含 29 个应用的「实用工具」文件夹） |
| 搜索 / 分页 / 文件夹 | 已实测 | Vitest 搜索/视图/分页规则；E2E 搜索 `fig` → Figma → Enter 启动；文件夹打开、7 个示例应用、焦点管理；PageUp/PageDown |
| 排序 / 拖放 / 右键 / 重命名 / 隐藏撤销 | 已实测 | E2E 49 项断言：右键菜单、重命名并刷新保持、隐藏并撤销、整理模式拖 Figma 到 Firefox 后顺序保持 |
| 设置持久化 | 已实测 | E2E 校验主题/壁纸/图标大小/列数/排序刷新后保持；Rust 单测校验 state 读写、损坏容错、超限拒绝、`gestureEnabled` 布尔读取 |
| 全局快捷键 / 托盘 / 单实例 | 部分实测 | release 中桌面级 `Option+Space` 成功唤回窗口；重复 `open -na` 两次仅 1 个进程；设置页显示「当前生效：⌥ Space」；**托盘菜单点击未逐项实测** |
| **四指收缩显示 / 张开隐藏（macOS，全局）** | **代码完成；识别算法已单测；原始帧链路已实测；真人手势待验收** | 见 §3、§4 |
| 可验证构建与文档 | 已通过 | 下文命令与结果；`README.md`、`THIRD_PARTY_NOTICES.md` |

## 2. 可复现命令与本次结果

```bash
npm run typecheck        # tsc --noEmit → 0 error
npm test                 # Vitest 5 files / 41 tests passed（settings 新增 gestureEnabled 校验）
npm run test:e2e         # Playwright-core + 本机 Chrome headless → 49 项断言通过
npm run build            # vite build → dist JS 约 288 KB（gzip 90 KB）、CSS 约 36.6 KB
(cd src-tauri && cargo test)   # 27 passed; 0 failed（新增 13 项四指捏合状态机单测 + 1 项 state 标志单测）
npx tauri build          # release 构建 + 打包成功（0.2.0）
hdiutil verify src-tauri/target/release/bundle/dmg/UniLaunch_0.2.0_aarch64.dmg   # VALID
```

产物（构建于 2026-12-22）：

| 文件 | 大小 | 校验 |
|---|---|---|
| `src-tauri/target/release/bundle/macos/UniLaunch.app` | 4.12 MiB | 可执行文件 arm64；`CFBundleShortVersionString=0.2.0`；`CFBundleIdentifier=com.unilaunch.desktop`；ad-hoc 签名；`Info.plist` 含 `NSAccessibilityUsageDescription` |
| `src-tauri/target/release/bundle/dmg/UniLaunch_0.2.0_aarch64.dmg` | 2.87 MiB | `hdiutil verify` checksum VALID；SHA-256 `fa913a17d921c99d602b8aac3c471da8da61fc3aca6d39ec8265c4819112a6ab` |

## 3. 四指手势专项验证（0.2.0）

### 3.1 私有框架与桥接层

- 本机 `dlopen("/System/Library/PrivateFrameworks/MultitouchSupport.framework/MultitouchSupport")` 成功；`MTDeviceCreateList`、`MTRegisterContactFrameCallback`、`MTDeviceStart/Stop`、`MTDeviceIsBuiltIn`、`MTDeviceGetFamilyID` 等符号存在（macOS 27.2.1）。
- 调试构建带 `UNILAUNCH_GESTURE_DEBUG=1` 启动：`[gesture] ul_gesture_start -> code=0, devices=1`；随后持续收到真实原始触点帧（连续 12,000+ 帧、覆盖 1/2 指 touching 状态、约 100+ fps），说明 `dlopen → MTDeviceStart → contact_frame_callback → Rust frame_callback` 链路在本机真实触控板上工作。日志只输出帧数/触点数/方向，不输出触点坐标。
- 调试构建的 `gesture_status` 在设置页显示「运行中 · 1 个触控板设备」「已收到 N 帧触控板数据」；release 构建从 LaunchServices 启动时 `AXIsProcessTrusted()=false`，设置页显示「尚未授予辅助功能权限」并展示「授权辅助功能 / 打开系统设置 / 重新检测」；说明两套真实状态分支都能正常渲染。
- 在 release 设置页用辅助功能点击「四指捏合手势」开关两次：关闭后状态变为「已关闭」且 `state.json` 写入 `gestureEnabled: false`；重新打开后 `gestureEnabled: true` 且状态恢复为「尚未授予辅助功能权限」。命令链 `set_gesture_enabled → start/stop → gesture_status` 实测可用。

### 3.2 识别状态机单测（`src-tauri/src/gesture/pinch.rs`，13 项）

- 四指流体手势：收缩触发 `PinchIn` → 同方向继续收缩不重复 → 不抬手张开到 ≥138% 触发 `PinchOut` → 再收缩触发 `PinchIn`。
- 同方向继续移动不会重复触发；抬手后可开始全新的收缩/显示。
- 2 / 3 / 5 指、0 指均不会触发；小幅抖动（收缩 15%）、平移、旋转不会触发。
- 慢速停留超过 0.7 秒会重置基准不触发；长时间停留后重新基准化可正常触发下一次手势。
- 方向反转冷却（0.12s）、反向窗口过期复位到 Idle、起始间距过小忽略、NaN/非有限时间戳与时间回退均安全处理。

### 3.3 真机手势验收状态（未完成项）

- **物理四指收缩/张开导致窗口显示/隐藏的最终验收未由自动化完成**：`MultitouchSupport` 原始触点无法用脚本合成，需要真人在已授权辅助功能的 `.app` 上用四指操作确认。自动化已验证了它的上下游（原始帧到达、状态机判定、状态/开关 UI、`show_main_window` 与 `hide_main_window` 既有路径）；请按 README §4.2.1 授权后验收。
- 未点击「授权辅助功能」按钮，以避免在无人值守自动化中弹出系统授权对话框；`AXIsProcessTrustedWithOptions(prompt)` 与系统 TCC 面板的交互依赖用户手动确认。
- 首版阈值（收缩 ≤72% / 张开 ≥138% / 时间窗 700ms）尚未经过多轮真人手感调优；如出现过早/过晚触发，调整 `PinchConfig::default()` 并补充单测即可。
- 未实测：外接 Magic Trackpad、多触控板同时连接、睡眠唤醒后的自动重启、全屏应用 / 多桌面空间中的显示切换、macOS 27.3+「设备控制与数据访问」新授权面板。

## 4. 真实桌面（release）核验（含 0.1.0 既有项）

- 启动 `.app` 后可正常显示；冷启动（清空 `state.json` 后）使用默认设置：极光壁纸、跟随系统主题、隐藏/重命名/使用统计为空、`gestureEnabled: true`。
- 通过辅助功能发送「打开 Calculator」：Calculator 进程被拉起；UniLaunch 窗口 `is_on_screen=false`（启动后自动收起）；`state.json` 中 Calculator 的使用计数为 1。
- 退出 Calculator，发送桌面级 `Option+Space`：UniLaunch 窗口重新显示。
- 连续两次 `open -na UniLaunch.app`：进程数 = 1（单实例插件生效）。
- 打开设置抽屉：AX 显示「当前生效：⌥ Space」，深浅主题切换即时生效；0.2.0 新增「触控板手势」分组在 release 中可见（`AXCheckBox "四指捏合手势"`、状态文字与操作按钮）。
- 浏览器示例模式 E2E（49 项断言）覆盖：首屏 48 格 / 2 页、搜索与启动 Toast、使用计数持久化、Esc 清空、第 2 页、文件夹（实用工具 7 个示例应用）与返回焦点、⌘K/方向键/PageUp/PageDown、右键菜单键盘首项聚焦、重命名全选与持久化、隐藏与撤销、整理模式拖放排序、设置开关/壁纸/主题/图标大小/列数/排序、焦点归还、刷新后持久化；页面控制台 0 error。

## 5. 未验证项与已知限制

- **Windows / Linux**：扫描与启动模块已按平台实现并有纯函数单测，手势模块在非 macOS 为编译占位；本次环境无法在 Windows/Linux 真机编译运行，不宣称已通过这些平台验证。
- **托盘菜单项点击、macOS 应用菜单项点击**未逐项自动化验证；重新扫描事件链路由前端监听函数保证。
- **DMG 挂载后的拖拽布局**：`hdiutil verify` 通过；未挂载逐项检查 `Applications` 快捷方式与 `.DS_Store` 坐标。
- **签名/公证**：当前为 ad-hoc 签名，仅适合本机使用；分发到其他 Mac 需 Developer ID 签名 + notarization，否则 Gatekeeper 会拦截；ad-hoc 重装/重建后辅助功能授权可能失效需重新授权。
- **应用图标提取**依赖 macOS 自带 `sips`、`osascript`（JXA/NSWorkspace）；被禁用或缓存目录不可写时回退渐变色字母块。
- **四指手势的固有限制**：使用私有 `MultitouchSupport.framework`，不可上架 Mac App Store；未来 macOS 变更该框架/TCC 策略时可能失效；失效时热键、托盘与启动台主体不受影响（设置页会显示不支持/未运行）。
- 未实现：Launchpad 原生数据库导入、系统 Dock 集成、自动更新、付费/试用授权（本次只做本地手势能力，不涉及破解或绕过第三方授权）。
