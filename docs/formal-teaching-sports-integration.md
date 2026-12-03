# 教学运动区正式接入 · 本地验收

2026-12-02 · CHG-81。保留工作区原有模型、操作设置和浏览器用例改动；未提交、未推送、未部署。

## 行为与数据

- 正式大厅第三张地图 `teaching-sports`，显示「主校区教学运动区」。三章通关后解锁；单人与联机均支持，服务端核验所有成员。
- 当前正式规则（CHG-82）：普通/中级/高级宝箱 6/5/3，共 14 个，撤离门槛 300，撤离读条 5 秒，时限 10 分钟，背包 6 格。不新增剧情，不生成任务证据；其他地图规则、掉落概率、物品价值和存档 schema 保持原状。
- `scripts/build-formal-teaching-sports.mjs` 从归档布局生成正式配置；保留原障碍及选区边界，八个参考物资点派生八个正式物资区，敌人种类/数量来自现有正式地图，位置投影至连通地面。
- 出生点及撤离区使用原西南集合点。十个团队出生位置保证净空与身体分离。小地图绘制选区地面、楼群、连接道路、跑道、足球场和六个篮球场。
- 正式模型沿用当前红砖、逸夫连接翼和绕行道路版本，32 逻辑单位对应 1 渲染单位；遮挡、人物跟随、总览、改键和夜间表现沿用现有系统。
- 联机协议从 v3 升至 v4，客户端与服务端须一起更新。创建、加入、选图、准备、开始都验证解锁；切图清除加载及准备状态，拒绝过期加载回执。共享物资由服务端提供并确认领取。
- 独立预览继续使用八宝箱、预览规则和 `bjtu-campus-3d:teaching-sports:v1:` 命名空间，与正式存档隔离。

## 验证命令

```text
npx vitest run tests/unit/formal-teaching-sports.test.ts tests/unit/formal-east-campus.test.ts tests/unit/formal-east-network.test.ts tests/unit/network-protocol.test.ts tests/unit/network-session.test.ts --maxWorkers=1
npm run test:server
npm run check
node tests/browser/game-flow-smoke.mjs --teaching-sports-only
node tests/browser/game-flow-smoke.mjs --teaching-sports-recovery-only
```

正式地图测试覆盖三章解锁、待选/当前地图隔离、同源碰撞、十人出生、两片可达、选区外阻挡、40 组种子宝箱分级及真实正式控制器搜索达标/撤离持久化。共享宝箱测试对东校区、教学运动区分别运行，覆盖等待权威回执、重复回执及释放/暂停后的过期回执。

房间服务端冒烟对两张自由探索地图运行同一组权限、加载和准备屏障、过期回执、物资等级及独立房间几何断言；另外保留原十人房间回归。

## 环境与边界

本机 Node 26.13.0，项目约定 Node 24 未复验；未安装 .NET 8 运行时，服务端测试仅对测试进程设置 `DOTNET_ROLL_FORWARD=Major`，使用已安装 .NET 10，项目仍以 net8.0 为目标。

浏览器测试使用临时本地账号数据库及生产构建，不接触用户真实存档。自动路线通过实际移动输入与碰撞行走；战斗被隔离以稳定验证搜物和联机链路。联机结算专项可注入测试物资以聚焦共享搜索及双人撤离；这不代表战斗难度、自然随机物资达标概率或真实十人网络延迟已验收。真实手机、线上部署和不同网络环境不在本轮实测范围。

## 最终验证结果

- `npm run check` 退出码 **0**：109 个文件 / **810 条单元测试**、数据库 4 条，Prettier、ESLint、TypeScript、生产构建全部通过。日志 `artifacts/formal-teaching-sports-check.log`。
- `npm run test:server` 退出码 **0**：账号/云存档、好友 21 项、排行榜、房间均通过；.NET 构建 0 警告 / 0 错误。东校区与教学运动区均覆盖权限、加载、准备、旧回执及共享物资等级。日志 `artifacts/formal-teaching-sports-server.log`。
- 正式浏览器专项退出码 **0**：`artifacts/game-flow-1796221249648/result.json`，无未捕获浏览器异常。覆盖 1280×720、1440×900、1024×576 的三张选图卡、页面零滚动、正式人物夜景和展开地图；跨两片区域用实际输入行走、搜索真实随机物资至 **200** 门槛、回西南集合点撤离并结算，刷新后解锁仍保留。
- 同一专项以两个已通关账号创建/加入房间，确认同源物资与移动同步、搜索一次只领取一次、另一端箱子已打开、两端均可撤离；未通关账号被拒绝。联机撤离的价值由测试物资补足，单人达标未注入物资。结尾切回东校区及南部校园，场景和地图 ID 均正确。
- 加载恢复/预览回归退出码 **0**：`artifacts/game-flow-1796222610986/result.json`，无未捕获异常。主动拦截第三张 GLB 后显示错误并禁用开局，重试成功；快速切换三张地图仅保留一个 canvas 和最终教学运动区场景；第三张白昼/夜景、南部校园及东校区独立预览均加载成功。预期的 GLB 拦截错误保留在日志中，不属于正常加载异常。日志 `artifacts/formal-teaching-sports-recovery.log`。

截图目录 `artifacts/game-flow-1796221249648/`：

| 证据               | 文件                                                                                                                                |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| 三档正式选图       | `teaching-sports-selector-1280.png` / `1440.png` / `1024.png`                                                                       |
| 左片、右片人物搜索 | `teaching-sports-solo-west.png` / `teaching-sports-solo-sports.png`                                                                 |
| 正式夜景总览       | `teaching-sports-overview.png`                                                                                                      |
| 三档正式人物画面   | `teaching-sports-formal-1280.png` / `1440.png` / `1024.png`                                                                         |
| 三档展开校园图     | `teaching-sports-map-1280.png` / `1440.png` / `1024.png`                                                                            |
| 真实搜物达标与结算 | `teaching-sports-earned-threshold.png` / `teaching-sports-solo-settlement.png`                                                      |
| 双人准备与共享领取 | `teaching-sports-room-ready.png` / `teaching-sports-room-shared-search.png`                                                         |
| 队友与双人结算     | `teaching-sports-room-teammates.png` / `teaching-sports-room-settlement-tshost.png` / `teaching-sports-room-settlement-tsguest.png` |
| 旧正式地图切换回归 | `teaching-sports-regression-east.png` / `teaching-sports-regression-campus.png`                                                     |

加载失败、重试和独立预览截图位于 `artifacts/game-flow-1796222610986/`，命名 `teaching-sports-load-error.png`、`teaching-sports-retry-rapid-switch.png`、`preview-regression-*.png`。

本地验收入口：`http://127.0.0.1:5173/`；后端 `http://127.0.0.1:5080/health` 应返回 `protocol: 4`。使用正常账号登录并在三章完成后选择第三张地图；没有修改用户真实账号的进度来解锁。启动测试用数据库与本地正常数据库相互隔离。

## CHG-82 配置调整与复验（2026-12-03）

- 当前教学运动区独立门槛 300，普通/中级/高级宝箱 6/5/3，共 14 个；本文件前面的 200/6/4/1 验收记录属于 CHG-81 历史基线。
- 完整门禁通过：109 文件 / 812 条单元测试、数据库 4 条，格式、Lint、类型、生产构建全部通过。
- 独立服务端构建与房间冒烟通过，前后端箱数一致，保留旧图规则。默认输出被正在运行的 OnlineHost 锁定，未停止该服务；测试产物为 `artifacts/teaching-sports-300-host/`。
- 浏览器通过：`artifacts/game-flow-1796228259208/result.json`，errors 为空。三档桌面、HUD 300、单人真实搜索达标撤离、双人共享物资及两端撤离、旧图切换均通过。战斗隔离，单人只用真实搜索，满包时通过丢弃按钮腾出格子；联机撤离补入测试物资。真实手机和线上环境未验收。
