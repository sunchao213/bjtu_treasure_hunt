# 局内道具特效

`healing-bandage.png` 来自用户于 2026-11-25 提供的
`healing_bandage_sprite_4x4_1024_alpha.png`，原图直接复制，未重绘或修改像素。
来源为用户提供的生成图片；授权条款未另行提供。

- PNG RGBA，1024 × 1024，4 列 × 4 行，每帧 256 × 256。
- 按从左到右、从上到下播放；最近邻采样，保留原图半透明边缘。
- 仅在当前玩家成功消耗创可贴后播放；角色头顶跟随显示，1 秒分帧动画加 0.2 秒末尾淡出。
- 满血未消耗、其他恢复物、换局及非游玩阶段不显示此特效。
- 原图边缘仍保留棋盘状颗粒，当前通过小尺寸显示控制观感。

配置见 `src/config/item-effects.ts`，渲染见 `src/campus-3d/bandage-healing-view.ts`。

## 小黄车与超厚羽绒服

原始素材为用户于 2026-11-25 提供的生成图片，原图保存在 `assets-source/item-effects/`：

- `golden_bicycle_boost_sprite_4x4_1024_alpha.png`
- `ice_blue_shield_sprite_4x4_1024_alpha.png`

两张均为 1024 × 1024 RGBA、4×4 帧。运行时图集通过 `scripts/prepare_utility_effects.py`
统一各帧锚点后输出，未重新生成图案。`shield-down-jacket-aura.png` 额外对中心使用透明遮罩，
保留外缘冰蓝护盾，避免羽绒服主体遮挡人物；完整羽绒服只在启动时于头顶显示。

小黄车第 1–4 帧启动、第 5–12 帧循环、第 13–16 帧结束；羽绒服第 1–4 帧启动、
第 5–10 帧循环、第 11–16 帧破碎消散。生效时长沿用道具配置的 5 秒，之后播放短暂结束动画。
护盾耗尽时通过 `ShieldAbsorbed` 事件提前切入破碎，包括伤害被护盾完全吸收的情况。
同一角色可同时显示加速和护盾，非游玩阶段、换局与场景销毁时清理。

重新处理（使用已保存原图）：`python scripts/prepare_utility_effects.py`。

## 轮滑鞋与早八不困咖啡

原始素材为用户于 2026-11-25 提供的 `霓虹紫色滑行特效序列.png` 和
`咖啡治愈魔法精灵图.png`，保存于 `assets-source/item-effects/`。
两张原图实际均为 1254 × 1254 RGBA、4×4 帧，有真实 Alpha 透明通道。
处理脚本按四等分的取整边界逐格切分，最近邻缩放至 208 × 208 后放入 256 × 256 帧中央，
统一输出 1024 × 1024 图集。使用固定锚点保留原动画的上浮运动，每格留 24 像素边距，
仅清除 Alpha ≤ 4 的几乎不可见噪点，原图另行完整保留。

- `boost-roller-skates.png`：第 1–4 帧启动，第 5–12 帧循环，第 13–16 帧消散。
  紫色双轨贴近脚部，随角色移动和朝向翻转；沿用 1.15 倍移速、5 秒时长。
  成功使用更强的小黄车时，轮滑鞋光轨同时进入结束动画。
- `healing-morning-coffee.png`：仅在成功消耗咖啡回血后播放，回血量仍为 25。
  咖啡杯、暖色蒸汽与治疗十字在角色头顶跟随，16 帧共 1.2 秒，随后 0.2 秒淡出。
  满血、暂停或旧局事件不触发；换局、死亡、结束和销毁时不再显示。

重新处理全部四张原图：`python scripts/prepare_utility_effects.py`。

## 简易探测器

素材由用户于 2026-11-26 提供，原图保存在 `assets-source/item-effects/`，运行时文件逐字节复制，未重绘、未更改透明度或像素：

- `simple_detector_activation_4x4.png` → `detector-activation.png`：1024 × 1024 RGBA，4×4 帧，按行播放。成功消耗后在人物头顶播放一次，时长 1.2 秒。
- `simple_detector_loot_direction_marker.png` → `detector-direction.png`：256 × 256 RGBA，源箭头朝上；作为独立纹理旋转，不使用图集裁切。

方向标记沿用 `FormalWorld.activateDetector` 选中的最近未调查箱子和 8 秒计时，随人物位置和当前镜头方向更新。
透视镜头下使用方向向量投影，防止目标在相机背面时箭头反向；区域总览使用当前正交相机。
目标箱被调查、计时到期、死亡或离开对局时隐藏。重复使用被拒绝时不消耗、不重新播放启动动画。
只对当前玩家显示，不新增网络协议、存档字段或玩法数值。

复现素材导入：`python scripts/prepare_detector_effects.py`；从下载目录导入可加 `--source-dir C:/Users/74286/Downloads`。

## 速记卡片

素材由用户于 2026-11-26 提供，原图保存在 `assets-source/item-effects/`，运行时文件逐字节复制，未重绘或修改像素：

- `sujika_card_use_atlas_4x4.png` → `quick-note-use.png`：1024 × 1024 RGBA，4×4 帧，按行播放；成功消耗后在人物头顶播放 1 秒书写动画。
- `sujika_card_ready_icon.png` → `quick-note-ready.png`：256 × 256 RGBA，动画结束后显示在人物头部旁，随人物和当前镜头移动。

待用图标持续到下一次搜索，不增加额外超时；使用加速的搜索期间图标轻微闪动，完成或中断后隐藏。
沿用原有规则：加速在搜索开始时消耗，中断搜索也不返还；充电等非搜索交互不消耗待用加速。
重复使用被拒绝时不消耗物品、不重新播放动画；死亡、换局、结束或销毁后隐藏。
只对当前玩家显示，未修改搜索时长算法、共享接口、网络协议或存档结构。

复现素材导入：`python scripts/prepare_quick_note_effects.py`；从下载目录导入可加 `--source-dir C:/Users/74286/Downloads`。

## 折叠铁尺挥击与命中

用户于 2026-11-26 提供两张 1536×1024 RGBA 原图，均为 4×2、共 8 帧，已有真实透明通道：

- `像素双重斜向斩击动画序列.png` 原样备份为 `assets-source/item-effects/ruler-slash-source.png`。
- `像素火花爆炸动画帧表.png` 原样备份为 `assets-source/item-effects/ruler-sparks-source.png`。
- 运行版 `ruler-slash.png` / `ruler-sparks.png` 为 1024×512，每帧 256×256。按统一坐标裁切、等比缩小，不按单帧内容重新居中；保留原有透明边缘，清理极低透明度光晕。挥击高峰帧多余的第三道下方亮痕沿间隔遮罩移除。

`FormalWorld` 只在折叠铁尺实际获准出手时记录位置和方向，挥击播放 160ms；仅对本次实际扣血且可见的目标记录独立命中点，火星播放 140ms。冷却中的攻击不重复触发，挥空和隔墙不生成火星；目标移动后火星保留在原命中点。暂停、结算、换局和场景销毁时隐藏或清理。

`RulerEffectView` 使用复用的透明精灵与命中精灵池，并按当前镜头投影锁定的出手方向。CHG-43 将双残影改到人物头顶上方：从当前人物脚底沿相机向上方向偏移 1.8，随人物和镜头移动；残影关闭深度测试并在表现层后绘制，避免被人物遮挡。命中火星仍固定在实际受击点，高度 0.75，保留深度测试。两者关闭深度写入；纹理沿用最近邻过滤和资源版本键。只接入正式 Three.js 局内当前玩家的表现，伤害、范围、冷却、存档和网络协议均未调整。

重新生成运行素材：`python scripts/prepare_ruler_effects.py`；首次从下载目录导入可加 `--source-dir C:/Users/74286/Downloads`。

## 长柄扫帚横扫与尘土

用户于 2026-11-26 提供 `像素横扫弧光特效序列.png`，原图为 1536×1024 RGBA、4×2 共 8 帧，已包含真实透明通道；按字节保留为 `assets-source/item-effects/broom-sweep-source.png`。

使用 `python scripts/prepare_broom_effects.py` 可重复生成 `public/assets/effects/broom-sweep.png`，运行版 1024×512、每帧 256×256，约 89KB。各帧使用统一裁切坐标及最近邻等比缩放，削弱极低透明度光晕，清除全透明像素的 RGB；最后一格原本无可见扫痕，运行版保持全透明。没有按黑色抠图或逐帧居中，重复执行导入的输出字节一致。首次从下载目录导入可加 `--source-dir C:/Users/74286/Downloads`，脚本依赖 Pillow。

正式 Three.js 局内仅在当前玩家的长柄扫帚攻击实际获准时记录出手位置与方向。扫痕播放 240ms，显示在出手点沿攻击方向前移 42 地图单位、高度 0.24 的位置，绘制尺寸 3.0 世界单位、不透明度 0.72；按当前镜头投影出手方向。扫痕关闭深度测试以保证可读性，不表示实际命中范围。冷却拒绝不重播；挥空或隔墙仍可有扫动，伤害仍由原战斗系统判定。

本次只提供扫痕图，因此配套尘土采用 10 个复用的灰褐色小精灵，无额外贴图或生成素材：延后 30ms 出现，向两侧扩散并在 360ms 内淡出，保留深度遮挡。扫痕与尘土均不写深度，尘土固定在原扫过位置。暂停、死亡、结算、换局及销毁时隐藏或清理，资源由现有场景销毁流程释放。未改伤害、范围、冷却、共享端口、存档或网络协议；铁尺表现保留。

## 静音斗篷

用户于 2026-11-29 提供并明确授权 `silent_cloak_sprite_sheet_1024.png`，1024×1024 RGBA、4×4 共 16 帧。原图按字节保留为 `assets-source/item-effects/silent-cloak-source.png`；`python scripts/prepare_silent_cloak_effects.py` 可重复生成 `public/assets/effects/silent-cloak.png`（340,180 字节）。统一保留原帧坐标与透明通道，削弱极低透明度噪点、清空透明像素 RGB，最后一格全透明；不按黑色抠图、不逐帧居中。

正式 Three.js 当前玩家使用成功后，0–3 帧出现，4–11 帧循环烟雾，实际 8 秒状态到期后以 12–15 帧消散一次（400ms，仅为表现尾迹）。每帧 100ms；重复使用被拒绝时不重播、不消耗第二件。一个复用精灵随人物身体和相机方向定位，保留建筑深度遮挡、关闭深度写入。暂停、死亡、观战、结算时隐藏，换局和销毁时清理；贴图由现有场景资源流程释放。

沿用现有降低发现范围规则，没有修改持续时间、倍率、共享接口、存档或网络协议。当前正式场景的攻击/受伤提前结束逻辑尚未实现（与物品说明有差异），本次特效与实际生效时间一致。

## 星光罗盘（2026-11-29）

用户在当前会话提供并明确授权 `starlight_compass_animation_4x4.png` 与 `starlight_compass_dual_navigation_markers.png`。原图逐字节归档为 `assets-source/item-effects/starlight-compass-source.png`、`starlight-compass-markers-source.png`，由 `python scripts/prepare_compass_effects.py` 生成：

- `starlight-compass.png`：1024×1024 RGBA、4×4，按从左到右、从上到下播放全部 16 帧，1.2 秒一次性启动动画，置于人物头顶。
- `compass-quest-direction.png`：双标记图右侧金色 256×256 单元，指向当前待获取的本局主线证据；证据被丢弃时指向掉落位置。
- `compass-extraction-direction.png`：左侧紫色 256×256 单元，指向当前地图撤离区中心。双标记保持原单元锚点，只清理极低透明度噪点，无黑色底板。

双指针沿现有星光罗盘的 30 秒有效期显示；方向由世界坐标投影到当前镜头平面，随移动与旋转更新。使用不同半径避免同方向完全重叠。暂停、死亡、结算、观战和销毁时隐藏；换局清空。不修改道具数值、任务判定、存档或网络协议。

## 电瓶车头盔护盾（2026-11-29）

用户在本轮提供并明确授权 `e_scooter_helmet_shield_sprite_sheet.png`。原图逐字节归档为 `assets-source/item-effects/electric-bike-helmet-source.png`；`python scripts/prepare_helmet_effects.py` 可确定性生成 `public/assets/effects/shield-electric-bike-helmet.png`（1024×1024 RGBA、4×4 共 16 帧、24,825 字节）。仅移除 alpha ≤ 2 的近透明噪点并清空全透明像素 RGB；保留全部原始帧锚点、透明中心和最后一排的淡出，不以黑色抠图、不将最后一格清空。

正式 Three.js 当前玩家成功使用后，0–3 帧展开、4–11 帧循环、12–15 帧在实际 5 秒到期或共享护盾耗尽时消散一次；每帧 100ms，消散最多 400ms。一个透明精灵随人物和相机方向定位，保留建筑遮挡，关闭深度写入，资源由现有场景销毁流程释放。暂停时隐藏并沿用停止递减的对局剩余时间冻结表现计时，恢复后继续；死亡、观战、结算时隐藏，换局和销毁时清理。

沿用现有 15 点 / 5 秒护盾规则：重复使用仍允许消耗并补充、续时，不增加拒绝规则；头盔与羽绒服共用一份玩法护盾，显示最近一次成功使用的道具特效，前一特效仅播消散，最终耗尽同时结束护盾表现。未改控制器、共享端口、数值、存档或网络协议。现有自行车、轮滑和羽绒服的内部表现计时同步采用对局剩余时间，以匹配暂停中的玩法状态。

## 随身急救包（2026-11-29）

用户提供并明确授权 `medkit_heal_spritesheet_1024.png`。原图逐字节归档为 `assets-source/item-effects/portable-medkit-source.png`；运行 `python scripts/prepare_medkit_effects.py` 可生成 `public/assets/effects/healing-portable-medkit.png`（1024×1024 RGBA、4×4 共 16 帧、378,262 字节）。使用原始透明通道，统一保留全部帧锚点与最后一格粒子，清理极低透明度噪点和透明 RGB，不做黑色抠图、不逐帧居中。

正式 Three.js 当前玩家成功使用随身急救包后，复用 `BandageHealingView` 在人物头顶播放一次：从左到右、从上到下播放 16 帧，每帧 100ms，总计 1.6 秒，包含开包、治疗光效和消散；显示尺寸 1.15 世界单位、高度 2.12 并轻微上浮，保留深度遮挡、关闭深度写入。渲染器及场景沿用现有纹理释放流程。

仅消费成功的 `ItemConsumed` 事件；治疗仍由现有控制器立即恢复 15 点生命，满血或暂停拒绝时不消耗、不重播。成功再次治疗会重启动画，满血拒绝不会重启正在播放的动画。内部表现计时使用暂停时停止递减的对局剩余时间，暂停/观战/死亡/结算时隐藏，换局和销毁时清理。未改变其他恢复道具、团队接口、数值、存档或网络协议。

## 反光滤片（2026-11-29）

用户提供并明确授权 `reflective_filter_sprite_sheet_1024.png`。原图逐字节归档为 `assets-source/item-effects/reflective-filter-source.png`；运行 `python scripts/prepare_reflective_filter_effects.py` 可确定性生成 `public/assets/effects/reflective-filter-use.png`（1024×1024 RGBA、4×4 共 16 帧、866,783 字节）。仅清理 alpha ≤ 2 的噪点和全透明 RGB；保留原始帧锚点及最高 alpha 11 的微弱末帧，不做黑底抠图或逐帧居中。

正式 Three.js 当前玩家成功使用后，复用 `BandageHealingView` 在头顶从左到右、从上到下播放一次 16 帧，每帧 100ms，总长 1.6 秒。显示尺寸 1.05 世界单位、高度 2.12 并轻微上浮，保留深度遮挡、关闭深度写入，沿用场景资源释放流程。

仅消费当前局成功的 `ItemConsumed`，重复拒绝不消耗、不重播；沿用本局照射范围判定 310→372，动画结束不撤销加成。表现计时使用对局剩余时间，暂停隐藏并冻结进度，观战/死亡/结算隐藏，换局和销毁清理。未改实际灯光锥参数、玩法数值、共享端口、存档或网络协议。
