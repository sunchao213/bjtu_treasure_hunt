# 第三张 3D 地图 · 主校区教学运动区

2026-12-02，本地待验收；未提交、未推送。

## 正式游戏接入（CHG-81）

正式大厅的「选择探索地图」新增「主校区教学运动区」，地图 ID 为 `teaching-sports`。完成 `siyuan-code`、`siyuan-key`、`soothe-monster` 三个不同章节后，与东校区同时解锁；联机要求每位成员均已完成，服务端读取各自云存档验证。

正式游戏使用当前夜巡、战斗和正式存档流程；6 个普通、4 个中级、1 个高级宝箱，200 价值、5 秒撤离、10 分钟、6 格背包均沿用当前正式规则，不使用预览版的 100 价值门槛。地图无新增剧情或任务证据。出生与撤离位于西南集合点，十个联机出生位由同源几何派生。独立预览的八宝箱及专用存档不变。

生成正式配置：`node scripts/build-formal-teaching-sports.mjs`。输入归档 `layout.json`，输出 `src/config/formal-teaching-sports.json`；前端及服务端读取同一份碰撞、出生、物资区数据。显示沿用 32 逻辑单位对应 1 渲染单位及现有 GLB，无需再次运行 Blender。

前端与 .NET 服务端需要一起升级到网络协议 **v4**。v3 及更旧的客户端会收到版本不匹配提示；消息结构、正式存档 schema 和团队库存/结算端口保持现状。本次仅本地接入，不部署线上服务。

本轮验收记录见 `docs/formal-teaching-sports-integration.md`。

## 入口与操作

- 白昼：`http://127.0.0.1:5173/campus-3d.html?area=teaching-sports&time=day`
- 夜景：`http://127.0.0.1:5173/campus-3d.html?area=teaching-sports&time=night`
- 不传 `time` 时默认白昼；首次加载为参考图方向的区域总览。点击「返回人物」进入现有第三人称视角。
- 复用 WASD/方向键移动、鼠标转向/拖动、滚轮缩放、R 重置、E 搜索/撤离、B 背包、Esc 暂停。白昼浏览器实测搜索 1、2、5、6 号宝箱后返回西南道路集合点，成功带回 100 价值、4 件物资。
- 首次打开勾选损失规则后开始。背包、暂停、失去窗口焦点均暂停本局。独立预览仍使用现有 10 分钟、6 格背包、100 价值、5 秒撤离规则。

## 来源、范围与精度

校园官网来源：<https://map.bjtu.edu.cn/>。初始两张用户附件已归档到 `assets-source/campus-3d/teaching-sports/reference/`：`selected-region.png` 确定范围，`campus-context.png` 核对相对位置与可见外观；`sources.json` 记录来源。脚本不使用聊天临时目录，不抓取官网原始模型，运行时无官网热链。

左片包含两组灰红顶庭院楼、两条红顶长廊、北段红顶庭院、白色窗带楼及两座浅黄楼；右片包含跑道/足球场、2 列 × 3 排蓝色篮球场、红灰楼群、浅蓝大场馆和白色附属楼。两片共用地面坐标，沿连接道路互通；中部未选建筑不建模，选区外地面用碰撞封闭，不能穿越空白抄近路。跑道根据参考重建为六道矩形跑道，未套用东校区的椭圆场地。

这是斜视图重建，可见轮廓和排列优先。楼高、尺寸、遮挡面及道路宽度为估算，不是实测测绘。新增官网标签截图已确认电气工程楼、机械工程楼、机械实验室（机械实验馆）及逸夫教学楼南北两段，标记 `identityConfirmed: true`；其余 13 组建筑保留形态名称，标记 `identityConfirmed: false`。逸夫楼两段共用 `complexId: yifu-teaching`，清单仍按 18 组记录。下表尺寸为建模渲染单位，不能作为真实米数使用；沿用 **32 逻辑单位 = 1 渲染单位**。

## 建筑编号与占地清单

下表为各建筑分块外包矩形；庭院内部和开口不计为实心墙体。实际碰撞由 `blocks` 逐块派生，楼梯、窗户和屋顶设备不额外创建运行时障碍。

| 编号                   | 形态名称                   | 区域 | 外包占地（渲染单位）            | 最大建模高度      | 楼名状态 |
| ---------------------- | -------------------------- | ---- | ------------------------------- | ----------------- | -------- |
| `west-court-1`         | 西南灰顶庭院教学楼         | 左片 | 20.0 × 20.0                     | 6.8               | 待确认   |
| `west-red-bar-1`       | 西南红顶长廊楼             | 左片 | 4.8 × 19.3                      | 3.5               | 待确认   |
| `west-court-2`         | 中段灰红顶庭院教学楼       | 左片 | 20.0 × 20.0                     | 8.0               | 待确认   |
| `west-red-bar-2`       | 中段红顶长廊楼             | 左片 | 4.8 × 17.0                      | 3.5               | 待确认   |
| `west-red-court`       | 北段红顶围合庭院           | 左片 | 17.5 × 15.5                     | 3.6               | 待确认   |
| `west-white-bar`       | 白色横向窗带楼             | 左片 | 6.0 × 17.0                      | 10.5              | 待确认   |
| `west-yellow-bar`      | 北端浅黄色条楼             | 左片 | 6.0 × 21.5                      | 14.0              | 待确认   |
| `west-library`         | 北端浅黄退台楼             | 左片 | 17.5 × 19.5                     | 16.5              | 待确认   |
| `sports-red-south`     | 逸夫教学楼 · 南段          | 右片 | 7.0 × 21.0（另含连接厅与雨棚）  | 11.5              | 截图确认 |
| `sports-red-north`     | 逸夫教学楼 · 北段          | 右片 | 7.5 × 22.0                      | 13.0              | 截图确认 |
| `sports-red-court`     | 电气工程楼（含逸夫连接翼） | 右片 | 14.9 × 17.0（含连接翼外包轮廓） | 12.82（含设备间） | 截图确认 |
| `sports-tall-court`    | 机械工程楼                 | 右片 | 16.0 × 23.0（两翼与门厅）       | 19.1（含设备间）  | 截图确认 |
| `sports-front-lab`     | 机械实验室（机械实验馆）   | 右片 | 11.4 × 20.0                     | 8.2               | 截图确认 |
| `sports-south-service` | 南侧灰白配套楼             | 右片 | 12.0 × 14.0                     | 6.3               | 待确认   |
| `sports-small-service` | 南端矮层附属楼             | 右片 | 7.0 × 8.0                       | 5.2               | 待确认   |
| `sports-blue-hall`     | 东侧浅蓝色大体量场馆       | 右片 | 9.0 × 28.0                      | 10.2              | 待确认   |
| `sports-back-service`  | 高层北侧灰白附属楼         | 右片 | 7.0 × 13.0                      | 9.7               | 待确认   |
| `sports-far-white`     | 最东端白色条楼             | 右片 | 8.0 × 15.0                      | 6.2               | 待确认   |

## 文件与再生成

| 文件                                                            | 用途                                                              |
| --------------------------------------------------------------- | ----------------------------------------------------------------- |
| `scripts/create_teaching_sports.py`                             | 人工解读参考后的坐标、轮廓、道路、运动场、树木、宝箱及碰撞布局    |
| `assets-source/campus-3d/teaching-sports/layout.json`           | 模型、碰撞、小地图共同读取的数据源                                |
| `scripts/build_teaching_sports.py`                              | Blender 建模、按建筑/材质合并、导出 GLB、资源统计和可选源模型渲染 |
| `assets-source/campus-3d/teaching-sports/teaching-sports.blend` | 可编辑建筑/材质网格源文件                                         |
| `public/assets/models/bjtu-teaching-sports/teaching-sports.glb` | 自包含发布模型                                                    |
| `public/assets/models/bjtu-teaching-sports/asset-report.json`   | 体积、网格和三角形报告                                            |
| `tests/unit/teaching-sports.test.ts`                            | 布局、碰撞、连通、会话、存档隔离和 GLB 回归                       |

在仓库根目录运行（Blender 路径按本机安装调整）：

```powershell
python scripts/create_teaching_sports.py
& 'E:/Blender/blender.exe' --background --factory-startup --python scripts/build_teaching_sports.py -- --render
```

Python 布局脚本仅用标准库；Blender 脚本需要 Blender 自带 `bpy`。`--render` 另外产生总览、左片、右片 PNG；`--engineering-render` 生成机械工程楼完整近景与隐藏邻楼的细节图。`--electrical-render` 生成电气工程楼完整近景与隐藏邻楼的细节图。源 `.blend` 和 GLB 保存建筑/道路/运动场/设备；树木在运行时复用已有树资源，源模型截图中的简化树冠仅供预览。窗户按建筑与材质批量合并，不逐窗创建运行时网格。

本次统计：**18 组建筑，156 个网格，237,713 个三角形，12,779,396 字节（约 12.2 MiB）**。GLB 的 buffer/纹理 URI 资源检查通过，无外部依赖。布局另含 119 棵树、181 个碰撞矩形、8 只宝箱。

## 预览隔离

- 预览 `area`：`teaching-sports`；内部地图 ID：`bjtu-teaching-sports-v1`。
- 独立存档前缀：`bjtu-campus-3d:teaching-sports:v1:`。
- 单写者锁：`bjtu-campus-3d:teaching-sports:save`。
- 仅调整 `src/campus-3d/` 必要适配；正式大厅 `PlayMapId`、网络协议、正式存档 schema 及玩法数值没有因本地图变更。
- 前两张预览增加第三张入口；它们的默认镜头参数、存档命名和地图资源保持原逻辑。

## 验收结果与限制

完整 `npm run check` 重跑退出码 **0**：108 个文件 / 794 条单元测试、数据库 4 条，格式、ESLint、TypeScript 和生产构建通过。最终日志：`artifacts/teaching-sports/mechanical-engineering-check-retry.log`。首次与 Blender 渲染并行时东校区连通测试超过 30 秒，并出现 worker RPC 超时（107 文件 / 793 条通过，1 条失败），日志保留于 `mechanical-engineering-check.log`；渲染结束后临时将 Vitest 并发降为 1 重跑，未修改测试时限和项目配置。Node 26.13.0，Node 24 未复验。

- 地图专项 **13 条通过**：机械实验室高低体量/导出天窗几何、建筑不相交、占地与碰撞对应、庭院开口可达、8 个宝箱和足球场可达、未选区域阻挡、独立命名/读写/锁、真实 `TrialSession` 跨区搜索四箱并返回撤离、GLB 节点/依赖/预算检查（部分断言合并在同一测试）。
- 桌面实际 CSS 画框 **1280×720、1440×900、1024×576**：采用同源 iframe 验收页，直接测量内部页面/画布尺寸，白昼与夜景无页面整体滚动；结算、背包和暂停框位于画框内。1024×576 夜景欢迎卡可在卡内滚动，确认和开始按钮可见、可操作。
- 浏览器真实按键流程：西南出生 → 两处庭院搜索 → 连接道路 → 篮球场及运动区北路搜索 → 原路返回 → 五秒撤离；结算显示 100 价值、4 件收藏已保存。夜间验证总览、人物移动、照明 HUD、背包、暂停和放弃取消，未完整跑夜间胜局。
- 南部校园、东校区可加载并开始，新增导航存在；正式根入口可显示登录页。本机账号服务不可用，未登录验收正式局内流程。真实手机与多人未验收。
- 两次旧地图 iframe 导航期间浏览器记录 `MutationObserver.observe` 参数错误，未带应用源码 URL，来源未确认；第三张地图白昼/夜景流程未复现。记录保留，不把控制台描述为全程零错误。
- 运行环境：Node 26.13.0、npm 11；项目约定 Node 24，本轮未在 Node 24 复验。首次完整检查出现 Vitest worker RPC 超时；通过临时环境变量限制并发后重跑，未改项目测试超时或配置。原始建图、道路修正与机械实验室细化的检查日志见下方证据。

## 截图和日志

`artifacts/` 按仓库现有约定忽略；以下文件保留在本地用于验收，不包含浏览器原始存档。

- 浏览器总览：`artifacts/teaching-sports/day-overview-direct.png`
- 左片近景：`artifacts/teaching-sports/model-west.png`
- 右片近景：`artifacts/teaching-sports/model-sports.png`
- 连接道路：`artifacts/teaching-sports/day-connection-1280-crop.png`
- 人物运动场视角：`artifacts/teaching-sports/day-follow-sports-1280-crop.png`
- 夜景总览：`artifacts/teaching-sports/night-overview-1280-crop.png`
- 成功结算：`artifacts/teaching-sports/day-extraction-success-1280-crop.png`
- 验收说明/部分原始尺寸记录：`artifacts/teaching-sports/browser-verification.json`、`browser-measurements.json`
- 原始建图质量门禁：`artifacts/teaching-sports/npm-check-final.log`
- 本次道路修正检查/构建重试：`artifacts/teaching-sports/road-fix-check.log`、`road-fix-build-retry.log`
- 最新机械实验室完整质量门禁：`artifacts/teaching-sports/mechanical-lab-check.log`
- 本次道路修正近景：`artifacts/teaching-sports/road-fix-annex-closeup.png`

## CHG-73 · 建筑与道路重叠修正（2026-12-02）

针对用户截图调整前排实验楼占地、北侧白楼和浅蓝场馆的位置；南端矮层附属楼保持体量，原横路改成北侧绕行路，中段横路在场馆侧路收口。场边道路在相邻楼体之间缩窄，左片穿楼的横路改为沿楼间空隙行走的步道，并缩短/北移中段红顶长廊。

同一布局重新生成碰撞、小地图、`.blend` 和 GLB。新增全图道路/入口步道对全部楼体的相交回归，按真实路段四边形检查斜线，计入两侧 0.17 渲染单位路缘及楼体 0.1 单位基座/立面余量；跨区四箱搜索返回撤离测试保留并通过。

浏览器真实行走通过南端附属楼绕路及实验楼/场馆/白楼侧路，复验三档 CSS 画框无页面整体滚动，夜景模型可正常加载。证据：`artifacts/teaching-sports/road-fix-browser.json`、`road-fix-*-follow.png`、`road-fix-night-overview.png`；重新生成的右片近景为 `model-sports.png`。iframe 导航再次记录一条无源码 URL 的 MutationObserver 参数错误，保留前次已知限制。本轮 `npm run check` 的格式、ESLint、TypeScript、108 个文件 / 791 条单元测试及数据库 4 条均通过；首次生产构建在清理 `dist/assets` 时遇到 `ENOTEMPTY`，完整命令退出码 1。随后单独重跑 `npm run build` 退出码 0，生产构建通过。日志：`artifacts/teaching-sports/road-fix-check.log`、`road-fix-build-retry.log`。

## CHG-74 · 机械实验室参考细化（2026-12-02）

归档新增 `reference/mechanical-lab-labelled.png` 与 `mechanical-lab-facade.png`，按用户提供的官网截图确认该楼身份。机械实验室由通用红色五层平顶楼改为低层实验大厅与较高四层侧翼相连；总体占地仍为 11.4 × 20，布局分块同时派生楼体与碰撞，未扩大到道路上。

还原暖褐砖墙、浅灰绿屋面、4 × 7 排方锥玻璃天窗、屋面拼缝、高窗横带、四处大门与雨棚、侧翼端部三道竖窗及窗台。新构件仍按同建筑同材质合并，整图 154 网格、259,815 三角形、13,767,556 字节，无外部依赖。天窗排列、楼高及遮挡面继续使用参考估算，不作为实测值。

地图专项 9 条通过，包含 GLB 实际几何的 28 个天窗顶点检查、高低体量、原有道路净空/庭院/八宝箱/跨区四箱撤离回归。浏览器真实按键从西南道路走至实验室东侧路，白昼总览/人物跟随与夜景加载通过；本轮控制台读取未见 error/warn。截图：`artifacts/teaching-sports/mechanical-lab-closeup.png`、`mechanical-lab-follow.jpg`、`mechanical-lab-night.jpg`、`mechanical-lab-overview.jpg`；生成/测试日志：`mechanical-lab-build.log`、`mechanical-lab-test.log`。本轮为模型细化，未重复真实手机、多人和正式登录流程。

完整 `npm run check` 退出码 **0**：108 个文件 / 792 条单元测试、数据库 4 条，格式、ESLint、TypeScript 和生产构建全部通过。日志：`artifacts/teaching-sports/mechanical-lab-check.log`。沿用临时 Vitest 并发限制为 2；运行环境 Node 26.13.0，项目约定 Node 24 未复验。

## CHG-76 · 逸夫教学楼参考细化（2026-12-02）

归档 `reference/yifu-teaching-context.png` 与 `yifu-teaching-labelled.png`，据用户提供的官网标签确认逸夫楼南北两段，将两段原通用红楼替换为专用模型，并用 `complexId: yifu-teaching` 记录同一建筑关系。楼宽与侧路位置保持，调整相向端部形成中部玻璃厅，连接厅和入口雨棚占地纳入同份布局；雨棚标记 `solid: false`，只作为平面图/建模占地，碰撞保持下方可行走。

还原南段七层、北段八层的参考比例、小窗阵列、深色横向凹带、南端玻璃百叶与层板、北端两级退台/转角玻璃楼梯塔、屋顶铺缝和设备间、中部玻璃格网、白色开放格栅、入口雨棚及台阶。所有尺寸、楼高、未见面仍为估算。两段内部仍按材质合并，避免每窗一网格；18 组清单不变。

地图专项 10 条通过，新增南北段/连接厅衔接、雨棚入口可达、GLB 玻璃与格栅几何存在/高度及网格合并检查；既有道路路缘净空、楼间分离、机械实验室天窗、八宝箱/庭院及四箱跨区撤离继续通过。浏览器真实按键从西南道路，经运动区南路和场边侧路走至连接厅旁，白昼总览、人物视角、夜景加载通过，读取日志无 error/warn。未重复真实手机、多人或正式登录流程。旧预览标签页连接失败，启动本地 Vite 并新开预览后恢复，HTTP 200。

证据：`artifacts/teaching-sports/yifu-teaching-closeup.png` 为完整邻接场景；`yifu-teaching-detail.png` 为仅在渲染中隐藏邻楼、用于检查连接厅的细节图，交付 GLB 未隐藏邻楼。另有 `yifu-teaching-follow.jpg`、`yifu-teaching-night.jpg`、`yifu-teaching-overview.jpg`；日志 `yifu-teaching-build.log`、`yifu-teaching-test.log`。本地验收状态，保留全部原有改动，未提交、未推送。

补测同源 iframe 画框 1280×720、1440×900、1024×576 的白昼/夜景总览和小地图，开始按钮均在卡片范围内；1024×576 夜景欢迎卡使用卡内滚动。根元素 scroll/client 尺寸相同，未出现页面滚动；1440×900 档根元素高度读数为 901（浏览器布局取整），原始读数见 `artifacts/teaching-sports/yifu-teaching-responsive.json`，截图为 `yifu-day-*.jpg`、`yifu-night-*.jpg`。本轮未重复各尺寸弹窗流程。

完整 `npm run check` 退出码 **0**：108 个文件 / 793 条单元测试、数据库 4 条，格式、ESLint、TypeScript 和生产构建全部通过。日志：`artifacts/teaching-sports/yifu-teaching-check.log`。沿用临时 Vitest 并发限制为 2；运行环境 Node 26.13.0，项目约定 Node 24 未复验。

## CHG-77 · 机械工程楼参考细化（2026-12-02）

归档用户提供的官网标签图 `reference/mechanical-engineering-labelled.png`，确认 `sports-tall-court` 为机械工程楼。按参考将原通用 U 形组团改为两翼相接的 L 形体量、院内玻璃楼梯塔和低层门厅；保留原 16×23 渲染单位的外包地块及周边道路位置，楼体/门厅/楼梯塔碰撞仍由同一布局派生。前侧门厅采用四坡面短屋脊、凸起接缝与浅色柱廊；主楼增加成对小窗、间隔窗带、竖向浅色框架、屋顶斜玻璃与格网、低台格栅、端部层叠遮檐，回翼增加小窗阵列和屋顶阶梯设备间。颜色依据截图估计，未烘焙官网绿色选中遮罩。楼高、未见面与实际尺寸仍为估算。

院内铺装纳入可编辑源模型，东侧入口步道绕过门厅，庭院开放。玻璃楼梯塔为实心碰撞体，窄连接雨棚下方不封堵。窗户按整栋/材质合并为 7 个运行时网格。原机械实验室与逸夫教学楼保留。

地图专项 11 条通过：新增两翼/玻璃塔连接、院心及门厅东侧可达、门厅实心碰撞、导出斜玻璃高度差、四坡屋顶实际顶点和合并网格检查；原道路净空、庭院开口、8 宝箱、跨区四箱撤离继续通过。浏览器真实按键从西南道路经运动区南路、教学区横路和门厅东侧进入院内（小地图坐标约 3159,1498），人物视角可见回翼与玻璃塔。本轮未重复完整浏览器撤离、真实手机、多人或正式登录流程。

证据：`artifacts/teaching-sports/mechanical-engineering-closeup.png` 为完整场景；`mechanical-engineering-detail.png` 仅渲染时隐藏邻楼以查看门厅与院落，交付 GLB 和 `.blend` 保留邻楼。浏览器现场 `mechanical-engineering-follow.jpg`；生成/专项测试日志 `mechanical-engineering-build.log`、`mechanical-engineering-test.log`。本地待验收，未提交、未推送。

补测同源 iframe 画框 1280×720、1440×900、1024×576 的白昼与夜景，总览/小地图和开始按钮正常，无页面整体滚动；1024×576 夜景欢迎卡保留卡内滚动。1440×900 档根元素高度读数 901，scroll/client 相同，记录于 `artifacts/teaching-sports/mechanical-engineering-responsive.json`。iframe 切换夜景时记录一次 `MutationObserver.observe` 参数错误，无源码 URL，与此前验收的同类日志一致；直接人物漫游阶段读取无 error/warn，未确认该错误来源，不称控制台全程零错误。未重跑各尺寸弹窗、真实手机、正式局内登录或多人。

完整 `npm run check` 重跑退出码 **0**：108 个文件 / 794 条单元测试、数据库 4 条，格式、ESLint、TypeScript 和生产构建通过。最终日志：`artifacts/teaching-sports/mechanical-engineering-check-retry.log`。首次与 Blender 渲染并行时东校区连通测试超过 30 秒，并出现 worker RPC 超时（107 文件 / 793 条通过，1 条失败），日志保留于 `mechanical-engineering-check.log`；渲染结束后临时将 Vitest 并发降为 1 重跑，未修改测试时限和项目配置。Node 26.13.0，Node 24 未复验。

最终导出另修正步道转角相邻面共面闪烁，渲染近景已复核；白昼直接预览重新加载最终资产并保存 `mechanical-engineering-overview.jpg`。GLB 156 网格、238,247 三角形、12,704,044 字节，无外部依赖。

## CHG-78 · 电气工程楼参考细化（2026-12-02）

归档 `reference/electrical-engineering-labelled.png`，据用户提供的官网标签确认 `sports-red-court` 为电气工程楼，保留稳定 ID。将原 13×17 地块中的通用 U 形庭院楼改为连续窄长条楼：主体 6.4×11，南端 5.4×2.9，北端 7.4×3.1，三段相接并错动退台；外包占地收窄为 7.4×17。同步去除旧庭院入口路径，碰撞与小地图按新三段实心轮廓生成，树木重新按新占地避让。

立面采用估算土黄色、灰绿色玻璃及浅色窗沿，补充八层密集小窗、连续窗带、凸出窗台与竖向分格、端墙细窗/竖框、屋面女儿墙、两端屋顶设备间与通风格栅、西侧入口雨棚和低台阶。未烘焙官网亮绿色选中遮罩；遮挡面、楼高和尺寸仍为估算。五个建筑/材质网格合并承载整楼窗列，GLB 为自包含资源。

地图专项 12 条通过，新增三段连接/退台高差、楼内阻挡与入口可达、导出屋顶高度及八层真实玻璃顶点检查；原道路净空、其他建筑轮廓、8 宝箱连通、跨区四箱撤离与资源预算检查继续通过。浏览器真实按键从西南道路走到西侧入口附近（小地图坐标约 2789,2243），人物跟随能看到窗沿与入口；直接漫游阶段读取无 error/warn。

白昼与夜景均检查同源 iframe 画框 1280×720、1440×900、1024×576，总览/小地图正常，页面 scroll/client 尺寸一致；1440×900 档根元素高度读取为 901，记录原始取整读数。小尺寸夜景欢迎卡保留卡内滚动。iframe 导航记录两次 `MutationObserver.observe` 参数错误，无源码 URL，来源未确认，未据此声称控制台全程零错误。本次未重复浏览器完整撤离、各尺寸弹窗、真实手机或多人流程。

近景 `artifacts/teaching-sports/electrical-engineering-closeup.png`；细节 `electrical-engineering-detail.png`（仅渲染隐藏邻楼以展示轮廓，交付场景保留邻楼）；人物视角 `electrical-engineering-follow.jpg`；六档昼夜截图 `electrical-day-*.jpg` / `electrical-night-*.jpg`，尺寸与日志记录于 `electrical-engineering-responsive.json` / `electrical-engineering-browser-log.json`。其余现有改动保留，未提交、未推送。

完整 `npm run check` 退出码 **0**：108 个文件 / 795 条单元测试、数据库 4 条，格式、ESLint、TypeScript 与生产构建通过。日志 `artifacts/teaching-sports/electrical-engineering-check.log`。Blender 渲染结束后运行，临时限制 Vitest 为单 worker，未改项目配置或测试时限。运行环境 Node 26.13.0，项目约定 Node 24 未复验。

## CHG-79 · 逸夫与电气连接翼、红砖外墙纠正（2026-12-02）

按用户新增参考图 `reference/yifu-electrical-connection-redbrick.png`，补上电气工程楼与逸夫南段（截图中左半部分）的同高连接翼。该翼纳入 `sports-red-court` 的 `yifu-connection` 分块，7.5×3.1、7 层、高 11.5 渲染单位，西端与逸夫东墙对齐，东端与电气北端相接，补红砖小窗立面和平屋顶；楼体、小地图与实心碰撞共享同一分块，不能从楼底穿过。旧外侧直路在连接处断开为南北两段，新路从电气南端绕到东侧后接回中段横路，现有道路净空、宝箱与跨区撤离连通回归通过。楼高、楼宽、未见立面仍为估算。

电气工程楼、机械实验室和机械工程楼均改为红砖主墙材质；电气楼窗沿改为砖色，保留玻璃、金属和屋面材质的区别，实验室屋面改为参考中的灰色。其余已建模型和独立预览机制保留。当前自包含 GLB 为 156 网格、237,713 三角形、12,779,396 字节；布局 119 棵树、181 个碰撞矩形，建筑组仍为 18。

地图专项 13 条通过。新增回归读取导出的 GLB，核对连接翼两端实际顶点、红砖材质通道和绕行道路可达；原两楼/实验室/机械工程楼细节、道路净空、碰撞对应、八箱连通与真实会话跨区四箱撤离继续通过。近景 `artifacts/teaching-sports/redbrick-connection-closeup.png` 显示连接翼与三栋红砖楼；`redbrick-connection-detail.png` 只在细节渲染隐藏邻楼。`--connection-render` 可重新生成这两张图；源 `.blend` 和 GLB 仍保留全部邻楼。

浏览器实际按键验证连接翼阻挡（停在约 2626,1981），后退至南端绕行路、转向东侧，再抵达北侧横路（约 3079,1828），人物跟随正常。位置记录 `artifacts/teaching-sports/redbrick-connection-walk.json`，截图 `redbrick-connection-wall.jpg`、`redbrick-connection-bypass.jpg`；连接翼挡镜时沿用现有建筑淡出，实心碰撞仍生效。

三档同源 iframe 画框 1280×720、1440×900、1024×576 的白昼/夜景总览、小地图均已检查，页面 scroll/client 尺寸相同；1440×900 档根元素高度读数仍为 901，小尺寸夜景欢迎卡保留卡内滚动。六张截图 `redbrick-day-*.jpg` / `redbrick-night-*.jpg`，尺寸与日志 `redbrick-connection-responsive.json`。直接漫游读取无 error/warn；iframe 导航记录两次无源码 URL 的 `MutationObserver.observe` 参数错误，来源未确认。未复测真实手机、多人、各尺寸弹窗或完整浏览器撤离（自动会话跨区撤离回归通过）。

完整 `npm run check` 退出码 **0**：108 个文件 / 796 条单元测试、数据库 4 条，格式、ESLint、TypeScript 和生产构建通过。日志 `artifacts/teaching-sports/redbrick-connection-check.log`。Blender 渲染完成后临时限制 Vitest 为单 worker，未改测试时限或项目配置。运行环境 Node 26.13.0，Node 24 未复验。保留全部现有未提交改动，未提交、未推送。
