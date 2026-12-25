# UniLaunch 0.3.11

修复文件夹拖出后剩余成员丢失。

## 本次变更

- **自动解散视图兜底**：`buildCatalogView` 将只剩 0 或 1 个可见成员的自定义文件夹视为已解散，不 claim 最后一个成员，使其按原 token 位置回到顶层网格；此前若设置中残留 1 成员文件夹，剩余应用会被文件夹藏住。
- **自动解散数据兜底**：拖出应用后只剩 1 个成员时，若旧配置的 `customOrder` 缺少剩余成员 token，会自动把剩余成员补在文件夹 token 原位置，避免重排后消失或被追加到末尾。
- 新增单元测试：1 成员文件夹自动解散后剩余应用仍在直接应用列表；E2E 新增 2 成员文件夹拖出 1 个后，移出项与剩余成员都显示在主网格、文件夹消失。
- 保留 0.3.10 点击修复、0.3.9 授权入口、0.3.8 完整签名、0.3.7 图标统一等全部能力。

## 验证

- `npm run typecheck`：0 error
- Vitest：78/78
- Rust：43/43
- E2E：122/122
- `npx tauri build` 成功；完整 `.app` 与 DMG 内 `.app` 均通过 `codesign --verify --deep --strict`；DMG `UniLaunch_0.3.11_aarch64.dmg`（3,093,598 bytes，SHA-256 `a73e625e424da0f8ce73ff45d7132dc5deaf346f1c54512ba91ba06ba3fca01d`），`hdiutil verify` VALID。

> 安装包为本机 arm64 构建 + 完整 .app ad-hoc 签名，未做 Developer ID 公证。
