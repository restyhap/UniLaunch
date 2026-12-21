# UniLaunch 0.1.0 验证记录

> 环境：macOS 27.2（arm64）、Node v24.24、rustc 1.96、Tauri 2.13.1 / tauri-plugin-global-shortcut 2.4.1 / single-instance 2.5.5。
> 验证原则：只记录真实运行结果；未验证项单独列在末尾。

## 1. 对照交付目标的检查单

| 目标 | 状态 | 证据 |
|---|---|---|
| Tauri 2 + React/TS 实现跨平台 Launchpad 风格启动台 | 已交付 | `src-tauri/`、`src/`、`README.md` §1–§3；macOS release 实跑 |
| 应用扫描 / 图标提取 / 启动 | 已实测（macOS） | 真实 release 扫描 155 个应用、生成 155 张 192px 图标；格点 8 列 × 8 行 / 2 页（第 2 页含 29 个应用的「实用工具」文件夹） |
| 搜索 / 分页 / 文件夹 | 已实测 | Vitest 覆盖搜索排序与分页；E2E 搜索 `fig` → Figma → Enter 启动；文件夹打开、7 个应用、焦点管理；PageUp/PageDown |
| 排序 / 拖放 / 右键 / 重命名 / 隐藏撤销 | 已实测 | E2E 49 项断言：右键菜单、重命名并刷新保持、隐藏并撤销、整理模式拖 Figma 到 Firefox 后顺序保持 |
| 设置持久化 | 已实测 | E2E 校验主题/壁纸/图标大小/列数/排序刷新后保持；Rust 单测 3 项校验 state 读写、损坏容错、超限拒绝 |
| 全局快捷键 / 托盘 / 单实例 | 部分实测 | release 中桌面级 `Option+Space` 成功唤回窗口；重复 `open -na` 两次仅 1 个进程；设置页显示「当前生效：⌥ Space」；**托盘菜单点击未逐项实测** |
| 可验证构建与文档 | 已通过 | 下文命令与结果；`README.md` 记录设计、架构、限制 |

## 2. 可复现命令与本次结果

```bash
npm run typecheck        # tsc --noEmit → 0 error
npm test                 # Vitest 5 files / 40 tests passed
npm run test:e2e         # Playwright-core + 本机 Chrome headless → 49 项断言通过
npm run build            # vite build → dist JS 约 276 KB、CSS 约 35 KB
(cd src-tauri && cargo test)   # 13 passed; 0 failed
npx tauri build          # release 构建 + 打包成功
hdiutil verify src-tauri/target/release/bundle/dmg/UniLaunch_0.1.0_aarch64.dmg   # VALID
```

产物（构建于 2026-12-21）：

| 文件 | 大小 | 校验 |
|---|---|---|
| `src-tauri/target/release/bundle/macos/UniLaunch.app` | 4.1 MiB | 可执行文件 arm64；`CFBundleIdentifier=com.unilaunch.desktop`；版本 0.1.0；ad-hoc 签名 |
| `src-tauri/target/release/bundle/dmg/UniLaunch_0.1.0_aarch64.dmg` | 2.9 MiB | `hdiutil verify` checksum VALID；SHA-256 `6bb28726fea71823c3796f25f9916055e24cc4518c9214dd340917819c12b648` |

## 3. 真实桌面（release）核验

- 启动 `.app` 后可正常显示；停靠栏/菜单栏常驻以外不依赖其他进程。
- 冷启动（清空 `state.json` 后）使用默认设置：极光壁纸、跟随系统主题、隐藏/重命名/使用统计为空；首次扫描读取已有图标缓存并成功显示 155 个应用。
- 通过辅助功能发送「打开 Calculator」：Calculator 进程被拉起；UniLaunch 窗口 `is_on_screen=false`（启动后自动收起）；`state.json` 中 Calculator 的使用计数为 1。
- 退出 Calculator，发送桌面级 `Option+Space`：UniLaunch 窗口重新显示。
- 连续两次 `open -na UniLaunch.app`：进程数 = 1（单实例插件生效）。
- 打开设置抽屉：AX 显示「当前生效：⌥ Space」，深浅主题切换即时生效。
- 浏览器示例模式的 E2E 另覆盖了：首屏 48 格 / 2 页、搜索与启动 Toast、使用计数持久化、Esc 清空、第 2 页、文件夹（实用工具 7 个示例应用）与返回焦点、⌘K/方向键/PageUp/PageDown、右键菜单键盘首项聚焦、重命名全选与持久化、隐藏与撤销、整理模式拖放排序、设置开关/壁纸/主题/图标大小/列数/排序、焦点归还、刷新后持久化；页面控制台 0 error。

## 4. 未验证项与已知限制

- **Windows / Linux**：扫描与启动模块已按平台实现并有纯函数单测，但本次环境无法真机编译/运行，不宣称已通过这些平台验证。
- **托盘菜单项点击**（打开 / 重新扫描 / 退出）未逐项自动化验证；代码已注册并通过编译，主窗口、快捷键、单实例路径已实测。
- **DMG 挂载后的图标位置与 Applications 快捷方式**：`hdiutil verify` 通过；尝试挂载的命令被本地工具权限策略拒绝，未检查 `.DS_Store` 坐标。Tauri 默认 DMG 模板提供 `/Applications` 符号链接。
- **签名/公证**：当前为 ad-hoc 签名，仅适合本机使用；分发到其他 Mac 需 Developer ID 签名 + notarization，否则 Gatekeeper 会拦截。
- **应用图标提取依赖系统命令**：macOS 的 `sips`、`osascript`（JXA/NSWorkspace）；被禁用或缓存目录不可写时回退渐变色字母块。
- **未实现**：Launchpad 原生数据库导入、系统 Dock 集成、自动更新、付费/试用授权（本次只实现启动台产品能力，不涉及破解或绕过第三方授权）。
