# 测试集约定

分两套，**小版本跑冒烟，大版本跑全量**，案例持续往里加（不追求一次补全）。

| 命令 | 内容 | 耗时 | 什么时候跑 |
|---|---|---|---|
| `npm run test:smoke` | `scripts/tests/smoke/*.test.mjs` | < 0.5 s | 每次改动/小版本发布前 |
| `npm run test:full` | 上面的 + `scripts/tests/full/*.test.mjs` + 历史兼容集 `scripts/tests/*.test.mjs` | ~10 s | 大版本（0.x.0）、改素材/打包/播放器之后 |
| `npm run test:compat` | 只有历史兼容集（保留原命令，行为不变） | ~5 s | 想单独跑老案例时 |

## 冒烟集（smoke）

快速、纯静态，**能在提交前几秒钟给出"没把页面跑挂"的信号**。目前覆盖：

- `renderer-pages.test.mjs` —— 共享播放器模块（`src/renderer/swf/`）里不许出现未加可选链的 `window.qqpet.x`；`game.html` 这类没有 bridge 的页面会被这一条挡住；还记录哪些页面引用了播放器模块。
- `games-catalog.test.mjs` —— `src/renderer/pet/data/games.json` 里每个小游戏都能在 `resources/pet/game/<分类>/<名字>.swf` 找到，且是真 SWF（不是占位符）。
- `pose-assets.test.mjs` —— `src/renderer/pet/router.ts` 里每个动作名都能在 `resources/pet/Action` 找到对应 SWF（支持 `play/P` + 数字编号变体）；四个「性别 × 阶段」目录都还在。
- `smallgame-variants.test.mjs` —— 小游戏 `main_1<阶段><性别>.swf` 的编号约定（幼年 102 / 成年 122）、每个游戏实际发行的变体都在盘、猜动作的 main/action/game 齐套；顺带钉住 `status_*` 状态窗口与「间距 × 缩放比」的写法。
- `version.test.mjs` —— 四处版本号必须一致：`package.json`、`package-lock.json`（顶层 + 根包）、`harmony/AppScope/app.json5`（versionName，且 versionCode = major×10000+minor×100+patch）、`develop_record.md` 最新 `[vX.Y.Z]` 段；只升一处会让自动更新反复提示。

## 全量集（full）

较慢、会读大量素材文件，**大版本或动过资源时必跑**。目前覆盖：

- `swf-integrity.test.mjs` —— 所有 SWF 头合法（FWS/CWS/ZWS、能解压、声明长度一致）；`pet/Action/**` 舞台必须是 140×140（布局按这个算）；`resources` 里不允许出现未展开的 Git LFS 指针。

## 加案例的约定

1. 新建 `scripts/tests/smoke/<主题>.test.mjs` 或 `scripts/tests/full/<主题>.test.mjs`；
2. 用 `node:test` + `node:assert/strict`，和现有案例一致；
3. 优先写**纯逻辑 / 静态检查 / 数据一致性**（能直接 import `src/shared/*.ts`，因为 `--experimental-strip-types` 会剥类型）；
4. 需要浏览器的行为（Ruffle 播放、窗口、拖拽）先记在下面"待补"，用 CDP 脚本单独验证，稳定后再考虑接进来；
5. 修一个 bug 就顺手加一条能挡住它的案例，**案例要能证伪**：写完后把 bug 改回去，确认它会失败。

## 待补（持续积累）

- [ ] 小游戏窗口：`game.html` 能创建播放器并加载目标 SWF（需要 Electron + CDP，先手工脚本化）
- [ ] Ruffle 加载串行化：两个播放器同时 load 不许出现 `Unable to lock Ruffle core`（需要真实 Ruffle 运行）
- [ ] 内容包：lite 包 + 完整包互相覆盖后 `resources/pet` 查找结果正确（`content-pack.test.mjs` 已有部分，补集成场景）
- [ ] 桌面端窗口：透明区域点击穿透的矩形计算（`android-overlay.test.mjs` 有安卓版，桌面还没） 
- [ ] 素材完整性：`pet/game/**`、`pet/smallGame/**` 里每个 SWF 能被 Ruffle 解析（可在 CI 里用 Ruffle headless）
- [x] 版本号一致性：`package.json` / `package-lock.json` / `harmony/AppScope/app.json5` / `develop_record.md` 的最高版本号必须相同（`smoke/version.test.mjs`）
- [ ] `swf/player.ts` 的渲染器选择：无 WebGL 环境必须退到 canvas（可用假的 `window` 桩测 `chooseRenderer`）
