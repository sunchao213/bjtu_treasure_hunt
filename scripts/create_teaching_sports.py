"""Generate the third preview from archived references. Estimated ground, not surveying.
Run: python scripts/create_teaching_sports.py (standard library only).
"""
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'assets-source/campus-3d/teaching-sports'
SOURCE.mkdir(parents=True, exist_ok=True)
U = 32
# X points down-right, Z up-right in the selected reference. Both halves share
# one translation/scale, fitted to ground footprints instead of roof labels.
OFFSET_X, NORTH_Z = 36, 97

def point(x, z):
    return {'x': round((x-OFFSET_X)*U, 3), 'y': round((NORTH_Z-z)*U, 3)}

def rect(x, z, w, d, **extra):
    return {**point(x-w/2, z+d/2), 'width': round(w*U, 3), 'height': round(d*U, 3), **extra}

def reference_ground(sx, sy, north_shift=0):
    return (.13*(sx/math.sqrt(3)+sy), .13*(sx/math.sqrt(3)-sy)+north_shift)

buildings = []
def building(id, name, region, x, z, w, d, floors, elevation, style, shape='bar', confirmed=False):
    blocks = []
    def block(dx, dz, bw, bd, role='range', height=elevation, levels=floors):
        blocks.append(rect(x+dx, z+dz, bw, bd, role=role, elevation=height, floors=levels))
    wing = 3.2 if w > 12 else 2.2
    if shape in ('court', 'u'):
        block(-(w-wing)/2, 0, wing, d, 'west-wing')
        block((w-wing)/2, 0, wing, d, 'east-wing')
        block(0, (d-wing)/2, w-2*wing, wing, 'north-wing')
        if shape == 'court':
            gap = 3.2
            side = (w-2*wing-gap)/2
            for sign in (-1, 1):
                block(sign*(gap+side)/2, -(d-wing)/2, side, wing, 'south-return')
    elif shape == 'mechanical-engineering':
        # Two teaching wings enclose an open forecourt; the front pavilion is low.
        block(-6.2, 0, 3.6, d, 'engineering-main')
        block(1.8, 9.8, 12.4, 3.4, 'engineering-return', 16.6, 10)
        block(7.1, 6.95, 1.5, 2.3, 'glass-stair', 16.8, 10)
        block(-1.4, -8.4, 5.2, 4.7, 'entrance-pavilion', 4.0, 2)
        blocks.append(rect(x-4.2,z-8.4,.4,2.2,role='entrance-link',
                           elevation=2.5,floors=1,solid=False))
    elif shape == 'electrical-engineering':
        # Narrow slab with stepped ends, not a courtyard; keep the old plot ID.
        block(.7, -.1, 6.4, 11, 'electrical-range', 10.6, 8)
        block(.2, -7.05, 5.4, 2.9, 'electrical-south-end', 11.1, 8)
        block(.7, 6.95, 7.4, 3.1, 'electrical-north-end', 11.7, 8)
        # Solid cross-wing joins Yifu south range's east wall to the north end.
        block(-6.75, 6.95, 7.5, 3.1, 'yifu-connection', 11.5, 7)
    elif shape == 'laboratory':
        # Shared outer footprint: low skylit hall and taller eastern side wing.
        side_width = 3.2
        block(-side_width/2, 0, w-side_width, d, 'experiment-hall', 5.6, 2)
        block((w-side_width)/2, 0, side_width, d, 'laboratory-wing', elevation, floors)
    elif shape == 'library':
        block(0, 0, w, d, 'main', elevation-2.2, floors-1)
        block(-(w-3.8)/2, -(d-5)/2, 3.8, 5, 'corner-tower')
        block((w-3.8)/2, (d-5)/2, 3.8, 5, 'corner-tower')
    else:
        block(0, 0, w, d)
    buildings.append({'id': id, 'name': name, 'identityConfirmed': confirmed,
                      'region': region, 'style': style, 'shape': shape,
                      'center': point(x,z), 'blocks': blocks})

# Descriptive names avoid guessing identities from unlabelled silhouettes.
for args in [
 ('west-court-1','西南灰顶庭院教学楼','west',*reference_ground(98,375),20,20,4,6.8,'brick','court'),
 ('west-red-bar-1','西南红顶长廊楼','west',*reference_ground(200,427),4.8,19.3,2,3.5,'colonnade','bar'),
 ('west-court-2','中段灰红顶庭院教学楼','west',*reference_ground(255,285),20,20,5,8.0,'brick-gable','court'),
 ('west-red-bar-2','中段红顶长廊楼','west',*reference_ground(333,350,1.15),4.8,17.0,2,3.5,'colonnade','bar'),
 ('west-red-court','北段红顶围合庭院','west',*reference_ground(379,208),17.5,15.5,2,3.6,'terracotta','court'),
 ('west-white-bar','白色横向窗带楼','west',*reference_ground(469,272),6,17,7,10.5,'white-bands','bar'),
 ('west-yellow-bar','北端浅黄色条楼','west',*reference_ground(486,117),6,21.5,9,14.0,'yellow-grid','bar'),
 ('west-library','北端浅黄退台楼','west',*reference_ground(599,179),17.5,19.5,10,16.5,'library','library'),
 ('sports-red-south','逸夫教学楼 · 南段','sports',112,28,7,21,7,11.5,'yifu-teaching','bar',True),
 ('sports-red-north','逸夫教学楼 · 北段','sports',113,53,7.5,22,8,13,'yifu-teaching','bar',True),
 ('sports-red-court','电气工程楼','sports',126,30,13,17,8,11.7,'electrical-engineering','electrical-engineering',True),
 ('sports-tall-court','机械工程楼','sports',131,53.5,16,23,11,17.8,'mechanical-engineering','mechanical-engineering',True),
 ('sports-front-lab','机械实验室（机械实验馆）','sports',141.2,29,11.4,20,4,8.2,'mechanical-lab','laboratory',True),
 ('sports-south-service','南侧灰白配套楼','sports',158,26,12,14,4,6.3,'service','bar'),
 ('sports-small-service','南端矮层附属楼','sports',154,13,7,8,3,5.2,'service','bar'),
 ('sports-blue-hall','东侧浅蓝色大体量场馆','sports',156.3,53,9,28,6,10.2,'blue-hall','bar'),
 ('sports-back-service','高层北侧灰白附属楼','sports',143.5,70,7,13,6,9.7,'service','bar'),
 ('sports-far-white','最东端白色条楼','sports',155.5,80,8,15,4,6.2,'white-grid','bar'),
]:
    building(*args)
    if args[0] in ('sports-red-south','sports-red-north'):
        item=buildings[-1]
        item['complexId']='yifu-teaching'
        item['details']={'part':'south' if args[0].endswith('south') else 'north',
                         'references':['reference/yifu-teaching-context.png',
                                       'reference/yifu-teaching-labelled.png']}
        item['blocks'][0]['role']='teaching-range'
        if item['details']['part']=='south':
            # Atrium bridges the two ranges; its entrance is recessed from the road.
            item['blocks'].append(rect(112,40.25,5.6,3.5,role='glass-atrium',elevation=10.4,floors=6))
            item['blocks'].append(rect(115.5,40.25,1.4,2.1,role='entrance-porch',elevation=2.3,floors=1,solid=False))
    if args[0] == 'sports-tall-court':
        buildings[-1]['forecourt']=rect(132.8,51.4,12.4,18.8)
        buildings[-1]['details']={'references':['reference/mechanical-engineering-labelled.png'],
                                 'roofGlazing':True,'entrancePavilion':'hip-roof'}
    if args[0] == 'sports-red-court':
        buildings[-1]['details']={'references':['reference/electrical-engineering-labelled.png'],
                                 'windowRows':8,'roof':'stepped-flat',
                                 'connectedTo':'sports-red-south'}
        buildings[-1]['details']['references'].append('reference/yifu-electrical-connection-redbrick.png')
    if args[0] == 'sports-front-lab':
        buildings[-1]['details'] = {'skylightColumns': 4, 'skylightRows': 7,
                                   'references': ['reference/mechanical-lab-labelled.png',
                                                  'reference/mechanical-lab-facade.png']}

roads = []
def road(name, width, coords, kind='road'):
    roads.append({'name': name, 'width': width*U, 'kind': kind,
                  'points': [point(x,z) for x,z in coords]})
road('西侧教学区道路',4.2,[(42,-56),(42,37),(79.5,37)])
road('东侧教学区与运动区连接路',3.4,[(79.5,-56),(79.5,76),(155.5,91)])
road('西南集合路',4.4,[(42,-56),(79.5,-56)])
# Crossings follow the actual gaps between wings, including the narrow dogleg
# between the middle courtyard and the white window-band building.
for z in (-29.3,36):
    road('教学组团间横路',2.1,[(42,z),(79.5,z)])
road('教学组团中段步道',.6,[(42,-7.13),(66.95,-7.13),(66.95,-9.75),(79.5,-9.75)],'path')
road('教学组团北段步道',.6,[(42,9.83),(79.5,9.83)],'path')
# Keep the low annex intact: the east end turns through the gap north of it
# instead of drawing an uninterrupted asphalt strip through its footprint.
road('运动区西南横路',3.7,[(79.5,14),(147,14)])
road('南端附属楼绕行路',1.0,[(147,14),(149.2,14),(149.2,18),(166,18)])
# The reference's solid connection closes the former through-road here.
road('场边教学楼南段道路',2.0,[(118.125,14),(118.125,33.5)])
road('场边教学楼北段道路',2.0,[(118.125,40.5),(118.125,83)])
road('电气楼南端与东侧绕行路',1.4,[(118.125,19),(132.6,19),(132.6,40.5)])
road('东侧场馆道路',3.2,[(149.2,18),(149.2,91)])
road('运动区北侧道路',3.4,[(79.5,91),(166,91)])
road('运动区东侧道路',3.4,[(166,14),(166,91)])
road('运动区中段横路',2.0,[(118.125,40.5),(149.2,40.5)])
paths = []
# Approach the pavilion along its east side, leaving the centre of the L open.
paths.append({'name':'机械工程楼院内步道','width':1.2*U,'kind':'path',
              'points':[point(135,41.8),point(135,50),point(131,53.5)]})
for b in buildings:
    if b['shape'] in ('court','u'):
        c=b['center']; base=max(v['y']+v['height'] for v in b['blocks'])
        paths.append({'name': b['name']+'入口', 'width': 1.6*U, 'kind':'path',
                      'points':[{'x':c['x'],'y':base+1.2*U},c]})

track = {**rect(93.1,51,21.5,32), 'radius': 1.3*U, 'lanes':6,
         'pitch':rect(93.1,51,16.8,26.3)}
courts = [rect(93.1+(col-.5)*8.45,27+(row-1)*4.65,8,4.2)
          for row in range(3) for col in range(2)]
ground = [
 {'id':'west-ground','points':[point(x,z) for x,z in [(39,-59),(83,-59),(83,40),(39,40)]]},
 {'id':'sports-ground','points':[point(x,z) for x,z in [(77,12),(149,7),(169,12),(169,94),(77,94)]]},
]
for patch in ground: patch['points'].reverse()
width, height = 136*U, 159*U

def inside(p, polygon):
    result=False
    for a,b in zip(polygon,polygon[1:]+polygon[:1]):
        if (a['y']>p['y']) != (b['y']>p['y']):
            if p['x'] < (b['x']-a['x'])*(p['y']-a['y'])/(b['y']-a['y'])+a['x']:
                result=not result
    return result

def on_ground(p):
    return any(inside(p, patch['points']) for patch in ground)

# Coalesced outside-ground collision stops shortcuts through excluded campus.
boundary=[]
last={}
step=16
for y in range(0,height,step):
    row=[]; start=None
    for x in range(0,width+step,step):
        excluded=x<width and not all(on_ground({'x':xx,'y':yy}) for xx,yy in
            [(x+.01,y+.01),(x+step-.01,y+.01),(x+.01,y+step-.01),(x+step-.01,y+step-.01)])
        if excluded and start is None: start=x
        if not excluded and start is not None:
            key=(start,x-start)
            if key in last:
                entry=last[key];entry['height']+=step
            else:
                entry={'x':start,'y':y,'width':x-start,'height':step};boundary.append(entry)
            row.append((key,entry));start=None
    last=dict(row)
obstacles=[{k:b[k] for k in ('x','y','width','height')}
           for building in buildings for b in building['blocks'] if b.get('role')!='corner-tower' and b.get('solid',True)]
obstacles+=boundary

def clear(p, radius=18):
    return on_ground(p) and not any(p['x']+radius>r['x'] and p['x']-radius<r['x']+r['width']
                                  and p['y']+radius>r['y'] and p['y']-radius<r['y']+r['height'] for r in obstacles)

trees=[]
for x in (45.1,82):
    for i in range(21):
        p=point(x,-53+i*4.1)
        if clear(p,20): trees.append({**p,'variant':len(trees)%8})
for z in (89,92.1):
    for i in range(21):
        p=point(80+i*4.0,z)
        if clear(p,25): trees.append({**p,'variant':len(trees)%8})
for x in (164.1,121.3):
    for i in range(17):
        p=point(x,17+i*4)
        if clear(p,22): trees.append({**p,'variant':len(trees)%8})
for b in buildings:
    if b['shape'] in ('court','u'):
        for dx,dz in [(-1.7,0),(1.7,2.4)]:
            p={'x':b['center']['x']+dx*U,'y':b['center']['y']+dz*U}
            if clear(p,30): trees.append({**p,'variant':len(trees)%8})
obstacles += [{'x':t['x']-7,'y':t['y']-7,'width':14,'height':14} for t in trees]
spawn=point(72,-56)
chests=[point(x,z) for x,z in [(56,-41),(56,-18),(55.5,1.5),(79.5,32),(89,27),(117.9,72),(131,53),(166,81)]]
lamps=[{**point(x,z),'radius':150} for x,z in [(42,-51),(79.5,-31),(79.5,-8),(79.5,27),(79.5,64),(117.9,18),(117.9,72),(149.2,42),(166,83)]]
L={'id':'bjtu-teaching-sports-v1','title':'主校区教学运动区','unitsPerMetre':U,
   'width':width,'height':height,'spawn':spawn,'extraction':rect(72,-56,5.2,3.8),
   'ground':ground,'buildings':buildings,'roads':roads,'paths':paths,'track':track,
   'courts':courts,'trees':trees,'obstacles':obstacles,'boundaryObstacles':boundary,
   'chests':chests,'lamps':lamps,
   'overview':{'yaw':45,'pitch':35.264,'target':point(103,17.5),'halfWidth':105,'halfHeight':42},
   'reference':{'url':'https://map.bjtu.edu.cn/','selection':'reference/selected-region.png',
     'context':'reference/campus-context.png','groundScale':'estimated inverse oblique projection',
     'excluded':'Unselected central buildings omitted; ground and existing-road connection only.'}}
for label,points in [('spawn',[spawn]),('chests',chests)]:
    for p in points:
        if not clear(p,8): raise ValueError(f'{label} is blocked: {p}')
(SOURCE/'layout.json').write_text(json.dumps(L,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
sources={'sourceUrl':'https://map.bjtu.edu.cn/','references':[
    {'file':'reference/selected-region.png','role':'User selected building and sports-field boundary'},
    {'file':'reference/campus-context.png','role':'Relative placement and visible facade reference'},
    {'file':'reference/mechanical-lab-labelled.png','role':'User-supplied website labels confirm mechanical laboratory identity'},
    {'file':'reference/mechanical-lab-facade.png','role':'Mechanical laboratory massing, skylights and facade reconstruction'},
    {'file':'reference/yifu-teaching-context.png','role':'Yifu teaching complex identity and relationship to sports field'},
    {'file':'reference/yifu-teaching-labelled.png','role':'Yifu north/south ranges, glass atrium, rooftop pergola and facades'},
    {'file':'reference/mechanical-engineering-labelled.png','role':'Labelled mechanical engineering building: two wings, glazed roof, stair tower and hip-roof pavilion'},
    {'file':'reference/electrical-engineering-labelled.png','role':'Labelled electrical engineering slab: stepped ends, repeated small windows and flat roof; selection tint omitted'},
    {'file':'reference/yifu-electrical-connection-redbrick.png','role':'User correction: solid Yifu/electrical cross-wing and red brick facades for electrical, mechanical laboratory and mechanical engineering'}],
    'method':'Manual reference reconstruction; no original website mesh or runtime hotlink.',
    'uncertainty':'Electrical engineering building, mechanical engineering building, mechanical laboratory and both parts of the Yifu teaching complex confirmed by supplied labels; other identities, hidden sides, heights and dimensions remain estimates.'}
(SOURCE/'sources.json').write_text(json.dumps(sources,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(f"Generated {len(buildings)} building groups, {len(courts)} courts, {len(trees)} trees, {len(obstacles)} colliders")
