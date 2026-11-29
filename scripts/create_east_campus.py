"""Build the East Campus ground plan from the authorized oblique reference.
Coordinates are gameplay estimates, not a cadastral survey. 32 logical units = 1 world unit.
"""
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'assets-source/campus-3d/east-campus'
REF = SOURCE / 'reference'
REF.mkdir(parents=True, exist_ok=True)
S = 6
MAP_DEPTH = 864
GATE_SOUTH_SHIFT = 60

def point(x, y):
    return dict(x=round(x*S, 3), y=round(y*S, 3))

def rect(x, y, w, d):
    return dict(**point(x, y), width=w*S, height=d*S)

buildings = []
def building(key, title, kind, x, y, w, d, h, floors, **extra):
    block = dict(**rect(x, y, w, d), elevation=h, floors=floors)
    item = dict(id=key, title=title, kind=kind, blocks=[block], **block, **extra)
    buildings.append(item)
    return item

# X points east (upper right in the reference); Y points south (lower right).
# Each named building is independent, retaining lanes between adjacent blocks.
# Dining is freestanding. Author its detailed plan once, then rotate the whole
# complex toward the southeast approach, including collision and labels.
dining = building('Dining', '东区学生餐厅', 'dining', 45, 120, 110, 65, 10.2, 3)
dining['blocks'] = [dict(**rect(63,120,90,51), elevation=10.2, floors=3, role='octagonal-hall'),
                    dict(**rect(48,124,14,31), elevation=11.8, floors=4, role='stair-tower'),
                    dict(**rect(54,151,13,28), elevation=4.7, floors=2, role='west-wing'),
                    dict(**rect(62,165,89,16), elevation=3.4, floors=1, role='entrance-podium'),
                    dict(**rect(45,153,9,29), elevation=4.7, floors=0, role='outside-stair')]
dining['outline'] = [point(x,y) for x,y in [(77,120),(139,120),(153,132),(153,159),
                                             (139,171),(77,171),(63,159),(63,132)]]
dining['authoringPlan'] = dict(blocks=dining['blocks'], outline=dining['outline'])
# Authoring front points south; a 45-degree Blender rotation points southeast.
# Move the pivot slightly west so the diagonal corner stays clear of the field road.
dining['modelTransform'] = dict(sourceCenter=point(100,152.5), targetCenter=point(100,166), rotationDegrees=45)
angle=math.radians(dining['modelTransform']['rotationDegrees'])
ca,sa=math.cos(angle),math.sin(angle)
def dining_point(p):
    dx,dy=p['x']-100*S,p['y']-152.5*S
    return dict(x=round(100*S+ca*dx+sa*dy,3), y=round(166*S-sa*dx+ca*dy,3))
def polygon_bounds(poly):
    xs,ys=[p['x'] for p in poly],[p['y'] for p in poly]
    return dict(x=min(xs),y=min(ys),width=round(max(xs)-min(xs),3),height=round(max(ys)-min(ys),3))
def dining_block(b):
    corners=[dict(x=b['x']+dx*b['width'],y=b['y']+dy*b['height']) for dx,dy in [(0,0),(1,0),(1,1),(0,1)]]
    polygon=[dining_point(p) for p in (dining['authoringPlan']['outline'] if b['role']=='octagonal-hall' else corners)]
    return dict(b,**polygon_bounds(polygon),footprint=polygon)
dining['blocks'] = [dining_block(b) for b in dining['authoringPlan']['blocks']]
dining['outline'] = [dining_point(p) for p in dining['authoringPlan']['outline']]
dining.update(**polygon_bounds([p for b in dining['blocks'] for p in b['footprint']]))
dining['front'] = dict(direction='southeast', **dining_point(point(106.5,181)), normal=dict(x=round(sa,6),y=round(ca,6)))
# User's labelled close-up: Gym lies SOUTH of Dining, NORTH of Dorm5;
# the low service ranges wrap the courtyard on the WEST, not the east approach.
gym = building('Gym', '东区体育馆', 'gym', 64,238,82,25,4.2,1)
gym['front'] = dict(direction='south', **point(105,263))
service = building('GymService', '东区体育馆配套用房', 'gym-service',20,120,54,140,3.4,2)
service['blocks'] = [dict(**rect(20,120,54,17),elevation=3.4,floors=2,role='north-range'),
                     dict(**rect(20,137,16,20),elevation=2.25,floors=1,role='pitched-link'),
                     dict(**rect(20,157,13,103),elevation=2.2,floors=1,role='west-range')]

building('Stand', '运动场看台', 'stand', 184, 72, 202, 17, 3, 1)
building('Medical', '医务室、后勤服务', 'blue', 390, 66, 76, 20, 3.1, 1)
building('NorthHall', '北侧蓝顶场馆（名称待核）', 'blue-hall', 403, 96, 185, 48, 7.3, 2, identityConfirmed=False)
building('Tower9', '东校区9号塔楼', 'tower', 426, 10, 48, 45, 26, 16)
building('Tower5', '东校区5号塔楼', 'tower', 514, 10, 48, 45, 26, 16)
building('Dorm5', '5号宿舍楼', 'dorm-flat', 35, 284, 126, 28, 6.2, 5)
building('Dorm4', '4号宿舍楼', 'dorm-flat', 47, 334, 114, 29, 6.1, 5)
# Youth is a north-south slab with two WEST-facing projections, not an eastward L-wing.
# Keep its complete footprint west of x=37, leaving an independent lane to Dorm3 at x=51.
youth = building('Youth', '东校区青年楼', 'youth', 14, 330, 23, 94, 7.4, 6)
youth['blocks'] = [dict(**rect(20, 330, 17, 94), elevation=7.4, floors=6),
                   dict(**rect(14, 342, 6, 27), elevation=7.4, floors=6),
                   dict(**rect(14, 385, 6, 27), elevation=7.4, floors=6)]
for n, y in [(3, 397), (2, 456), (1, 515)]:
    building(f'Dorm{n}', f'{n}号宿舍楼', 'yellow-gable', 51, y, 111, 29, 5.2, 4)
building('Boiler', '锅炉房、学生浴室', 'service', 14, 452, 27, 90, 3.1, 2)
building('Xueyuan7', '学苑公寓7号楼', 'red-gable', 26, 574, 110, 27, 5.5, 4)
# The entrance faces the east approach road, not the long south elevation.
science = building('Science', '科教大厦', 'portal', 30, 627, 145, 50, 19.5, 12)
science['front'] = dict(direction='east', **point(175,651), opening=rect(143,637,32,28))
science['blocks'] = [dict(**rect(30,627,105,50), elevation=19.5, floors=12, role='main'),
                     dict(**rect(160,627,15,10), elevation=19.5, floors=12, role='north-pier'),
                     dict(**rect(160,665,15,12), elevation=19.5, floors=12, role='south-pier'),
                     dict(**rect(135,637,40,28), elevation=19.5, bottom=15.8, floors=2, collision=False, role='crown'),
                     dict(**rect(135,638,8,16), elevation=15.8, floors=10, role='stair-core')]
science['bridges'] = [dict(**rect(153,637,22,28), elevation=h+.42, bottom=h,
                           collision=False, role='skybridge') for h in [4.4,8.2,12.0]]
building('Semisolid', '半固态成形实验室', 'service', 14, 654, 12, 22, 2.8, 1)
# Two tall white end pavilions joined by a low red-roof gallery, per user reference.
teaching2 = building('Teaching2', '东校区第二教学楼', 'teaching2', 190, 513, 206, 25, 7.8, 4)
teaching2['blocks'] = [dict(**rect(190,513,23,25), elevation=7.8, floors=4, role='west-pavilion'),
                       dict(**rect(213,516,160,19), elevation=3.0, floors=1, role='gallery'),
                       dict(**rect(373,513,23,25), elevation=7.8, floors=4, role='east-pavilion')]
building('Teaching1', '东校区第一教学楼', 'teaching1', 190, 558, 323, 32, 7.5, 6)
continuing = building('Continuing', '远程与继续教育学院', 'continuing', 256,630,202,35,5.2,2)
continuing['blocks'] = [dict(**rect(256,630,202,27),elevation=5.2,floors=2,role='main'),
                         dict(**rect(343,657,28,5),elevation=3.0,floors=1,role='glass-vestibule')]
continuing['front'] = dict(direction='south', **point(357,662))
building('Dorm6', '6号宿舍楼', 'dorm-flat', 552, 565, 29, 78, 6.8, 5)
building('International', '留学教育中心', 'blue', 518, 666, 75, 22, 3, 2)
building('Library', '东校区图书馆', 'red-flat', 415, 172, 65, 37, 5.1, 3)
building('Computing', '计算机实验教学示范中心', 'lab', 491, 172, 49, 39, 5.3, 3)
building('Training', '培训公寓', 'dorm-flat', 400, 236, 26, 33, 5.3, 4)
for key, title, y, kind in [('North', '东校区北楼', 242, 'red-flat'),
                             ('Middle', '东校区中楼', 316, 'pink-flat'),
                             ('South', '东校区南楼', 390, 'red-flat')]:
    building(key, title, kind, 438, y, 102, 30, 7.5, 6)
for n, y in [(1, 172), (2, 242), (3, 316)]:
    building(f'Tower{n}', f'东校区{n}号塔楼', 'red-flat', 555, y, 30, 31, 10, 7)
building('Tower4', '东校区4号塔楼', 'tower', 564, 393, 36, 42, 27, 18)
building('EastAnnex', '东侧附属楼（名称待核）', 'service', 550, 474, 52, 25, 4.1, 3, identityConfirmed=False)

roads = []
def road(name, width, points):
    roads.append(dict(name=name, width=width*S, points=[point(*p) for p in points]))
road('西侧校园路', 16, [(4, 95), (4, 701), (613, 701)])
road('东侧校园路', 16, [(613, 701), (613, 1), (390, 1), (390, 60)])
road('运动场西路', 18, [(174, 60), (174, 612), (192, 681), (495, 681)])
road('运动场东路', 18, [(394, 62), (394, 503), (531, 550), (531, 681)])
road('北侧连接路', 18, [(174, 100), (394, 100), (394, 157), (613, 157)])
road('南部横向路', 18, [(4, 610), (174, 610), (531, 610)])
road('教学楼前路', 16, [(174, 547), (531, 547)])
road('东楼连接路', 13, [(547, 157), (547, 450), (613, 450)])
road('东侧楼群连接路', 18, [(495, 701), (495, 610)])
road('东校区南门入口路', 52, [(350, 681), (350, 815)])
road('南门外道路', 30, [(260, 815), (450, 815)])
# Gate plan shares solid footprints with the model; the central driveway stays open.
gate = dict(name='东校区南门', **point(350, 694),
    driveway=rect(327, 663, 52, 51),
    leftWall=[point(270,703), point(285,702), point(302,699), point(320,693)],
    wallThickness=4*S, wallHeight=2.65,
    solids=[dict(id='TallPylon', **rect(320,683,4,15), elevation=4.4),
            dict(id='SmallPylon', **rect(324,690,3,8), elevation=3.1),
            dict(id='Guardhouse', **rect(382,680,26,15), elevation=2.8),
            dict(id='GuardWing', **rect(408,686,31,9), elevation=2.8),
            dict(id='NameWall', **rect(382,697,61,3), elevation=2.65)])
# Move the complete gate plan south while retaining all solid footprint relationships.
gate['offsetY'] = GATE_SOUTH_SHIFT*S
gate['y'] += gate['offsetY']
for part in [gate['driveway'], *gate['leftWall'], *gate['solids']]:
    part['y'] += gate['offsetY']
paths = []
for y in [271, 325, 381, 441, 500, 550]:
    paths.append(dict(name='宿舍之间步道', width=9*S, points=[point(4,y),point(174,y)]))
for y in [226, 295, 369, 450]:
    paths.append(dict(name='东楼组团步道', width=10*S, points=[point(394,y),point(613,y)]))
paths.append(dict(name='运动场南侧步道', width=10*S, points=[point(174,430),point(394,430)]))

# Full capsule track with a walkable pitch, six basketball courts and open entrances.
track = dict(**rect(190, 109, 188, 310), radius=90*S, lanes=6, pitch=rect(220,180,128,167))
courts = [dict(**rect(195 + col*62, 448 + row*27, 56, 24)) for col in range(3) for row in range(2)]
# A shared enclosure surrounds all six courts. The west gate opens toward the road.
court_fence = dict(**rect(191,444,188,59), elevation=2.6, thickness=.8*S,
    entrance=dict(side='west', **point(191,475.5), width=10*S, open=True),
    segments=[dict(a=point(*a),b=point(*b)) for a,b in [
        ((191,444),(379,444)), ((379,444),(379,503)), ((379,503),(191,503)),
        ((191,444),(191,470.5)), ((191,480.5),(191,503))]],
    openLeaf=dict(a=point(191,470.5),b=point(181,470.5)))
def fence_solid(segment):
    a,b=segment['a'],segment['b'];half=court_fence['thickness']/2
    return dict(x=min(a['x'],b['x'])-half,y=min(a['y'],b['y'])-half,
                width=abs(a['x']-b['x'])+half*2,height=abs(a['y']-b['y'])+half*2)
court_fence['collisionRects']=[fence_solid(s) for s in
                               [*court_fence['segments'],court_fence['openLeaf']]]

# Preserve the shared rectangular collision API. Six-logical-unit scan bands
# conservatively follow diagonal polygons, rather than blocking their entire AABB.
def polygon_collision_strips(polygons, step=6):
    ymin=min(p['y'] for poly in polygons for p in poly)
    ymax=max(p['y'] for poly in polygons for p in poly)
    result=[];y0=ymin
    while y0 < ymax-.001:
        y1=min(y0+step,ymax);intervals=[]
        for poly in polygons:
            xs=[p['x'] for p in poly if y0 <= p['y'] <= y1]
            for a,b in zip(poly,poly[1:]+poly[:1]):
                if abs(a['y']-b['y'])<1e-9: continue
                for y in [y0,y1]:
                    t=(y-a['y'])/(b['y']-a['y'])
                    if 0 <= t <= 1: xs.append(a['x']+t*(b['x']-a['x']))
            if xs and max(xs)-min(xs)>.001: intervals.append((min(xs),max(xs)))
        merged=[]
        for left,right in sorted(intervals):
            if merged and left <= merged[-1][1]+.001: merged[-1]=(merged[-1][0],max(right,merged[-1][1]))
            else: merged.append((left,right))
        for left,right in merged:
            result.append(dict(x=round(left,3),y=round(y0,3),width=round(right-left,3),height=round(y1-y0,3)))
        y0=y1
    return result
dining['collisionRects']=polygon_collision_strips([b['footprint'] for b in dining['blocks']])
obstacles = [r for item in buildings for r in item.get('collisionRects',
             [{k:b[k] for k in ['x','y','width','height']} for b in item['blocks'] if b.get('collision',True)])]
obstacles += court_fence['collisionRects']
# Low boundary walls stop at the south entrance. Campus lanes remain connected.
obstacles += [rect(-3,0,4,MAP_DEPTH), rect(0,-3,620,4), rect(617,0,4,MAP_DEPTH),
              rect(0,MAP_DEPTH-3,620,4)]
obstacles += [{k:b[k] for k in ['x','y','width','height']} for b in gate['solids']]
for a,b in zip(gate['leftWall'],gate['leftWall'][1:]):
    half=gate['wallThickness']/2
    obstacles.append(dict(x=min(a['x'],b['x'])-half, y=min(a['y'],b['y'])-half,
                          width=abs(b['x']-a['x'])+half*2, height=abs(b['y']-a['y'])+half*2))
gates = [dict(name=gate['name'], x=gate['x'], y=gate['y']), dict(name='体育馆西侧入口', **point(4,255))]
# Trees sit in verges, never in roads, building entrances, pitch or basketball courts.
trees = []
for x,y in [(181,y) for y in range(123,420,36)] + [(386,y) for y in range(123,420,36)] + \
           [(x,601) for x in range(220,510,35)] + [(x,623) for x in range(260,458,35)] + \
           [(x,y) for y in [282,357,435] for x in range(446,535,26)] + \
           [(x,90) for x in [420,450,490,530,570]] + [(x,695) for x in range(210,460,35)]:
    if 264 <= x <= 450 and y >= 676: continue  # Clear the requested south-gate frontage.
    p=point(x,y)
    if not any(p['x']+12>r['x'] and p['x']-12<r['x']+r['width'] and
               p['y']+12>r['y'] and p['y']-12<r['y']+r['height'] for r in obstacles):
        trees.append(dict(**p,variant=len(trees)%3))
obstacles += [dict(x=t['x']-6,y=t['y']-6,width=12,height=12) for t in trees]
chests = [point(x,y) for x,y in [(474,675),(227,608),(175,485),(174,255),
                                 (285,425),(394,291),(547,369),(493,87)]]
landmarks = [dict(id=b['id'],title=b['title'],**point((b['x']+b['width']/2)/S,(b['y']+b['height'])/S+7)) for b in buildings]
layout = dict(id='east-campus-reference',name='东校区',unitsPerMetre=32,width=620*S,height=MAP_DEPTH*S,
              reference=dict(source='https://map.bjtu.edu.cn/',date='2026-11-27',
                userImage='reference/east-campus-user.png',scaleKind='gameplay-reference-estimate',
                axes='X east, Y south; image east upper-right and south lower-right',
                limitations=['以用户整幅东校区图为范围，官网标注为名称依据。','楼高、背侧、路宽为估算；非测绘模型。',
                             '北侧蓝顶场馆与东侧附属楼暂用形态描述，待用户确认名称。',
                             '用户要求向南扩展门外可行走场地并外移校门；扩展区为游戏场景设计。']),
              buildings=buildings,roads=roads,paths=paths,track=track,courts=courts,courtFence=court_fence,gates=gates,southGate=gate,
              trees=trees,obstacles=obstacles,chests=chests,landmarks=landmarks,
              spawn=point(350,681+GATE_SOUTH_SHIFT),extraction=rect(324,800,52,30))
(SOURCE/'layout.json').write_text(json.dumps(layout,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
(REF/'sources.json').write_text(json.dumps(dict(date='2026-11-27',authorization='用户于本会话明确授权参考官网建筑图片。',
    site='https://map.bjtu.edu.cn/',files=[dict(file='east-campus-user.png',source='用户提供整幅东校区图'),
    dict(file='official-northeast.jpg',source='官网地图：北部塔楼、图书馆、东侧楼群'),
    dict(file='official-southwest.jpg',source='官网地图：宿舍、教学楼、科教大厦与南门'),
    dict(file='south-gate-user.png',source='用户提供南门外观参考，2026-11-27'),
    dict(file='south-gate-placement.png',source='用户红圈指定的南侧入口位置，2026-11-27'),
    dict(file='south-gate-spacing-user.png',source='用户要求扩大门外地面并拉开校门与建筑距离的截图，2026-11-27'),
    dict(file='youth-dorm3-separation-reference.png',source='用户提供官网建筑参考，青年楼与3号宿舍楼独立分离，2026-11-27'),
    dict(file='youth-dorm3-overlap-before.png',source='用户指出重叠问题的修改前截图，2026-11-27'),
    dict(file='teaching2-user-reference.png',source='用户提供东教二楼建模参考：两端白色高楼与中部低矮红顶长廊，2026-11-27'),
    dict(file='science-user-map.png',source='用户提供官网科教大厦选中截图：主体、门洞、玻璃基座与屋顶，2026-11-28'),
    dict(file='science-front-user-view.png',source='用户指出东侧道路所见端面才是科教大厦正面，2026-11-28'),
    dict(file='science-user-photo.png',source='用户提供科教大厦入口实景：多层连桥、台阶及竖向金字，2026-11-28'),
    dict(file='dining-user-map.png',source='用户提供官网东区学生餐厅截图，要求独立且不与其他建筑相连，2026-11-28'),
    dict(file='dining-east-front-user.png',source='用户指认朝运动场的东向立面为餐厅正面，2026-11-29'),
    dict(file='dining-remove-front-buildings-user.png',source='用户要求删除餐厅前方体育馆与配套用房，2026-11-29'),
    dict(file='dining-diagonal-front-user.png',source='用户要求餐厅正面偏转约45度，朝向运动场与体育馆之间，2026-11-29'),
    dict(file='gym-offset-user.png',source='用户指出体育馆应与餐厅错位，不正对餐厅入口，2026-11-29'),
    dict(file='basketball-fence-user-photo.png',source='用户提供篮球场黑色菱形围网与敞开入口实景，2026-11-29'),
    dict(file='continuing-user-map.png',source='用户提供远程与继续教育学院官网外观：两层长条、橙色坡顶与中央门厅，2026-11-29'),
    dict(file='continuing-user-photo.png',source='用户提供继续教育学院正面实景：浅色瓷砖、竖窗、红字金属雨棚及玻璃门厅，2026-11-29'),
    dict(file='gym-location-user.png',source='用户标注近景：体育馆在餐厅南、5号宿舍北，配套用房在餐厅西侧围合院落，2026-11-29'),
    dict(file='dining-user-photo.png',source='用户提供东区学生餐厅入口实景：金字、露台、玻璃门厅与外梯，2026-11-28')],
    panorama='https://map.bjtu.edu.cn/qj/bjddxq36/index.html',method='人工参考重建，不是官网原始网格'),
    ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(f'East Campus layout: {len(buildings)} building groups, {len(trees)} trees, {len(obstacles)} obstacles')
