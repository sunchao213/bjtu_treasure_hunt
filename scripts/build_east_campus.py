"""Author East Campus as an editable Blender scene and self-contained GLB.
Run E:/Blender/blender.exe --background --factory-startup --python scripts/build_east_campus.py
All geometry is reconstructed from authorized reference; hidden surfaces and heights are estimates.
"""
import bpy
import math
import json
from pathlib import Path
from mathutils import Vector, Matrix

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT/'assets-source/campus-3d/east-campus'
OUT = ROOT/'public/assets/models/bjtu-east-campus'
OUT.mkdir(parents=True, exist_ok=True)
L = json.loads((SOURCE/'layout.json').read_text(encoding='utf-8'))
U = L['unitsPerMetre']
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
bpy.context.preferences.filepaths.save_version = 0

def material(name, rgb, roughness=.85):
    mat=bpy.data.materials.new(name)
    mat.diffuse_color=(*rgb,1)
    mat.use_nodes=True
    shader=mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value=(*rgb,1)
    shader.inputs['Roughness'].default_value=roughness
    return mat

wall=material('east_ivory',(.79,.79,.73))
cream=material('east_window_frames',(.89,.88,.78))
gray=material('east_roof_concrete',(.56,.61,.62))
base=material('east_granite',(.33,.37,.38))
glass=material('east_blue_glass',(.07,.23,.31),.43)
blue=material('east_blue_roof',(.065,.32,.60))
red=material('east_brick_red',(.52,.11,.075))
roof=material('east_terracotta',(.75,.19,.095))
yellow=material('east_dorm_yellow',(.76,.56,.30))
pink=material('east_soft_pink',(.73,.57,.53))
asphalt=material('district_asphalt',(.16,.18,.19))
paving=material('east_paving',(.67,.68,.62))
grass=material('district_grass',(.27,.40,.19))
trackmat=material('east_running_track',(.55,.19,.14))
turf=material('east_turf',(.15,.39,.17))
turf2=material('east_turf_alternate',(.23,.48,.18))
white=material('east_sports_lines',(.93,.94,.83))
courtblue=material('east_court_blue',(.10,.28,.52))
courtgreen=material('east_court_key',(.14,.48,.46))
gold=material('east_gold',(.75,.60,.23),.5)

# Coordinates in world X/Z, height Y, converted to Blender's Z-up on construction.
def mesh(name, vertices, faces, mat):
    data=bpy.data.meshes.new(name)
    data.from_pydata([(x,-z,h) for x,z,h in vertices],[],[tuple(reversed(f)) for f in faces])
    data.materials.append(mat)
    obj=bpy.data.objects.new(name,data)
    bpy.context.collection.objects.link(obj)
    return obj

def box(name,x,z,h,w,d,height,mat):
    a,b,c=w/2,d/2,height/2
    vertices=[(x-a,z-b,h-c),(x+a,z-b,h-c),(x+a,z+b,h-c),(x-a,z+b,h-c),
              (x-a,z-b,h+c),(x+a,z-b,h+c),(x+a,z+b,h+c),(x-a,z+b,h+c)]
    return mesh(name,vertices,[(0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],mat)

def slab(name, points, elevation, mat):
    return mesh(name,[(x,y,elevation) for x,y in points],[tuple(range(len(points)))],mat)

def rectangle(name,x,z,w,d,elevation,mat):
    return slab(name,[(x-w/2,z-d/2),(x+w/2,z-d/2),(x+w/2,z+d/2),(x-w/2,z+d/2)],elevation,mat)

def stripe(name,a,b,width,elevation,mat):
    dx,dz=b[0]-a[0],b[1]-a[1]
    dist=math.hypot(dx,dz)
    if dist<.0001: return
    ox,oz=-dz/dist*width/2,dx/dist*width/2
    return slab(name,[(a[0]-ox,a[1]-oz),(b[0]-ox,b[1]-oz),(b[0]+ox,b[1]+oz),(a[0]+ox,a[1]+oz)],elevation,mat)

def loop(name,points,width,elevation,mat):
    for a,b in zip(points,points[1:]+points[:1]): stripe(name,a,b,width,elevation,mat)

def ring(name,x,z,r,width,elevation,mat,segments=64):
    vertices=[]
    for radius in [r,r-width]:
        vertices += [(x+radius*math.cos(i*2*math.pi/segments),z+radius*math.sin(i*2*math.pi/segments),elevation) for i in range(segments)]
    return mesh(name,vertices,[(i,(i+1)%segments,(i+1)%segments+segments,i+segments) for i in range(segments)],mat)

def gable(name,x,z,h,w,d,mat):
    rise=min(1.2,d*.24)
    return mesh(name,[(x-w/2-.16,z-d/2-.16,h),(x+w/2+.16,z-d/2-.16,h),
                      (x-w/2-.16,z+d/2+.16,h),(x+w/2+.16,z+d/2+.16,h),
                      (x-w/2-.16,z,h+rise),(x+w/2+.16,z,h+rise)],
                     [(1,5,4,0),(4,5,3,2),(4,2,0),(3,5,1),(2,3,1,0)],mat)

def lettering(name,value,x,z,h,size,mat=red,south=True):
    data=bpy.data.curves.new(name,'FONT'); data.body=value
    data.align_x='CENTER';data.size=size;data.extrude=.008
    font=Path('C:/Windows/Fonts/simhei.ttf')
    if font.exists(): data.font=bpy.data.fonts.load(str(font), check_existing=True)
    obj=bpy.data.objects.new(name,data);bpy.context.collection.objects.link(obj)
    obj.location=(x,-z,h);obj.rotation_euler=(math.pi/2,0,0 if south else math.pi)
    data.materials.append(mat)
    bpy.context.view_layer.objects.active=obj;obj.select_set(True)
    bpy.ops.object.convert(target='MESH');obj.select_set(False)

W,D=L['width']/U,L['height']/U
# All open ground between buildings is lawn; raised roads/courts keep their materials.
box('District_Ground_body',W/2,D/2,-.15,W,D,.25,grass)
# Narrow pavements and black roads are part of the exported ground, not a painted backdrop.
road_segment = 0
for road in L['roads']+L['paths']:
    pts=[(p['x']/U,p['y']/U) for p in road['points']]
    for a,b in zip(pts,pts[1:]):
        stripe('District_Roads_curb',a,b,road['width']/U+.5,.012,cream)
        # Separate intersecting road faces to prevent coplanar flicker/black patches.
        road_level=.022+road_segment*.0004
        road_segment+=1
        stripe('District_Roads_surface',a,b,road['width']/U,road_level,asphalt)
        if road in L['roads']:
            distance=math.dist(a,b)
            for t in range(int(distance/2.3)):
                f=(t*2.3)/distance;f2=min(1,(t*2.3+.7)/distance)
                stripe('District_Roads_marking',(a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f),
                       (a[0]+(b[0]-a[0])*f2,a[1]+(b[1]-a[1])*f2),.05,road_level+.007,white)
# Planted courtyards, south gardens and tower gardens leave the lanes unobstructed.
for x,z,w,d in [(470,285,95,18),(470,359,95,18),(470,437,95,14),
                 (324,616,198,12),(298,669,44,13),(411,669,52,13),(461,90,136,8)]:
    rectangle('District_Gardens_lawn',x*6/U,z*6/U,w*6/U,d*6/U,.035,grass)

# Athletic stadium: continuous rounded track, lane markings, alternating pitch, goals.
t=L['track']; tx,tz=t['x']/U,t['y']/U;tw,td=t['width']/U,t['height']/U
cx,cz=tx+tw/2,tz+td/2

def capsule(inset):
    r=tw/2-inset
    top=tz+tw/2;bottom=tz+td-tw/2
    return [(cx+r*math.cos(math.pi+i*math.pi/48),top+r*math.sin(math.pi+i*math.pi/48)) for i in range(49)] + \
           [(cx+r*math.cos(i*math.pi/48),bottom+r*math.sin(i*math.pi/48)) for i in range(49)]
slab('District_Sports_track',capsule(0),.05,trackmat)
for lane in range(7): loop('District_Sports_trackLine',capsule(.18+lane*.62),.035,.063,white)
slab('District_Sports_infield',capsule(4.05),.069,turf)
p=t['pitch'];px,pz,pw,pd=p['x']/U,p['y']/U,p['width']/U,p['height']/U
for i in range(10):
    rectangle('District_Sports_turfStripe',px+pw/2,pz+(i+.5)*pd/10,pw,pd/10,.075,turf if i%2 else turf2)
loop('District_Sports_pitchLine',[(px,pz),(px+pw,pz),(px+pw,pz+pd),(px,pz+pd)],.055,.085,white)
stripe('District_Sports_halfway',(px,pz+pd/2),(px+pw,pz+pd/2),.055,.085,white)
ring('District_Sports_centerCircle',px+pw/2,pz+pd/2,2.6,.05,.086,white)
for end in [0,1]:
    z=pz if end==0 else pz+pd
    inner=z+(1 if end==0 else -1)*4.6
    loop('District_Sports_penalty',[(px+pw*.24,z),(px+pw*.76,z),(px+pw*.76,inner),(px+pw*.24,inner)],.055,.086,white)
    for dx in [-1.3,1.3]: box('District_Sports_goalpost',px+pw/2+dx,z,1,.07,.07,2,white)
    box('District_Sports_goalbar',px+pw/2,z,2,2.67,.07,.07,white)
for i,c in enumerate(L['courts']):
    x,z,w,d=c['x']/U,c['y']/U,c['width']/U,c['height']/U
    rectangle('District_Sports_court',x+w/2,z+d/2,w,d,.06,courtblue)
    loop('District_Sports_courtLine',[(x+.25,z+.2),(x+w-.25,z+.2),(x+w-.25,z+d-.2),(x+.25,z+d-.2)],.032,.075,white)
    stripe('District_Sports_courtHalf',(x+w/2,z+.2),(x+w/2,z+d-.2),.035,.076,white)
    ring('District_Sports_courtCenter',x+w/2,z+d/2,.64,.03,.077,white,32)
    for side in [0,1]:
        bx=x+.4 if side==0 else x+w-.4
        rectangle('District_Sports_key',bx+(.55 if side==0 else -.55),z+d/2,1.1,1.4,.078,courtgreen)
        box('District_Sports_basketPole',bx,z+d/2,1.15,.07,.07,2.3,cream)
        box('District_Sports_backboard',bx,z+d/2,2.3,.055,.9,.55,white)

# Black chain-link fence: thin repeating alpha-cutout panels, not solid dark walls.
# Generate the tiny seamless wire tile locally; no external art or runtime URL.
def court_fence_material():
    import struct,zlib
    n=128;rows=[]
    for yy in range(n):
        row=bytearray([0])
        for xx in range(n):
            coverage=0
            for sy in range(4):
                for sx in range(4):
                    u=(xx+(sx+.5)/4)/n;v=(yy+(sy+.5)/4)/n
                    distance=min(abs((v-u+.5)%1-.5),abs((v+u+.5)%1-.5))
                    coverage+=distance<.016
            row.extend((18,24,22,round(255*coverage/16)))
        rows.append(bytes(row))
    def chunk(kind,data):
        return struct.pack('>I',len(data))+kind+data+struct.pack('>I',zlib.crc32(kind+data)&0xffffffff)
    png=(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',n,n,8,6,0,0,0))+
         chunk(b'IDAT',zlib.compress(b''.join(rows),9))+chunk(b'IEND',b''))
    tile=SOURCE/'court-chain-link.png';tile.write_bytes(png)
    image=bpy.data.images.load(str(tile));image.name='East_Court_Chain_Link';image.pack()
    mat=material('east_court_fence_mesh',(.025,.032,.027),.7)
    mat.use_backface_culling=False
    nodes=mat.node_tree.nodes;links=mat.node_tree.links
    tex=nodes.new('ShaderNodeTexImage');tex.image=image;tex.extension='REPEAT'
    cut=nodes.new('ShaderNodeMath');cut.operation='GREATER_THAN';cut.inputs[1].default_value=.5
    shader=nodes.get('Principled BSDF')
    links.new(tex.outputs['Color'],shader.inputs['Base Color'])
    links.new(tex.outputs['Alpha'],cut.inputs[0]);links.new(cut.outputs[0],shader.inputs['Alpha'])
    return mat

fence=L['courtFence'];fence_mesh=court_fence_material()
fence_metal=material('east_court_fence_black',(.022,.030,.026),.65)
post_positions=set()
def fence_panel(segment,gate=False):
    a,b=segment['a'],segment['b'];ax,az=a['x']/U,a['y']/U;bx,bz=b['x']/U,b['y']/U
    length=math.hypot(bx-ax,bz-az);height=fence['elevation'];bottom=.09
    obj=mesh('District_Sports_fenceGateMesh' if gate else 'District_Sports_fenceMesh',
             [(ax,az,bottom),(bx,bz,bottom),(bx,bz,height),(ax,az,height)],[(0,1,2,3)],fence_mesh)
    uv=obj.data.uv_layers.new(name='UVMap')
    coords=[(0,0),(length/.36,0),(length/.36,(height-bottom)/.50),(0,(height-bottom)/.50)]
    for loop in obj.data.loops:uv.data[loop.index].uv=coords[loop.vertex_index]
    # Rails are square steel tubes; mesh remains transparent between them.
    for hh in [bottom,height*.5,height]:
        box('District_Sports_fenceRail',(ax+bx)/2,(az+bz)/2,hh,
            max(abs(bx-ax),.065),max(abs(bz-az),.065),.065,fence_metal)
    count=1 if gate else max(1,math.ceil(length/3.1))
    for i in range(count+1):
        post_positions.add((round(ax+(bx-ax)*i/count,5),round(az+(bz-az)*i/count,5)))
for segment in fence['segments']:fence_panel(segment)
fence_panel(fence['openLeaf'],gate=True)
for x,z in sorted(post_positions):
    box('District_Sports_fencePost',x,z,(fence['elevation']+.1)/2,.085,.085,fence['elevation']+.1,fence_metal)
# The gate is held fully open, with no crossbar over the walking opening.

# Details are batched by building/material after the editable source is saved.
def block_building(prefix,b,kind):
    x=(b['x']+b['width']/2)/U;z=(b['y']+b['height']/2)/U
    w,d,h=b['width']/U,b['height']/U,b['elevation']
    bottom=b.get('bottom',.10)
    facade=yellow if kind=='yellow-gable' else pink if kind=='pink-flat' else wall
    box(prefix+'_mass',x,z,(h+bottom)/2,w,d,h-bottom,facade)
    if bottom<1: box(prefix+'_plinth',x,z,.24,w+.09,d+.09,.48,base)
    box(prefix+'_roof',x,z,h+.1,w+.25,d+.25,.2,gray)
    if kind in ['yellow-gable','red-gable','teaching2']: gable(prefix+'_redRoof',x,z,h+.12,w,d,roof)
    if kind in ['blue','blue-hall','stand']: gable(prefix+'_blueRoof',x,z,h+.12,w,d,blue)
    if kind=='blue-hall':
        for side in [-1,1]: box(prefix+'_steelBand',x,z+side*(d/2+.02),h*.7,w,.07,.15,cream)
    floors=b['floors']; floorh=(h-bottom)/floors
    cols=max(2,round(w/1.1)); rows=max(2,round(d/1.15))
    for floor in range(floors):
        y=bottom+(floor+.57)*floorh
        if kind in ['tower','red-flat','pink-flat','dorm-flat','portal','youth']:
            box(prefix+'_floorBand',x,z,bottom+(floor+1)*floorh,w+.06,d+.06,.055,cream)
        for side in [-1,1]:
            for col in range(cols):
                xx=x-w/2+(col+.5)*w/cols
                box(prefix+'_window',xx,z+side*(d/2+.012),y,w/cols*.57,.035,floorh*.48,glass)
            for row in range(rows):
                zz=z-d/2+(row+.5)*d/rows
                box(prefix+'_sideWindow',x+side*(w/2+.012),zz,y,.035,d/rows*.52,floorh*.48,glass)
    if kind in ['red-flat','pink-flat','tower','youth']:
        for fraction in [-.47,-.17,.17,.47]:
            for side in [-1,1]:
                box(prefix+'_verticalRed',x+w*fraction,z+side*(d/2+.045),h/2,.25,.09,h-.4,red if kind!='pink-flat' else pink)
    if kind=='tower':
        for floor in range(1,floors):
            y=floor*floorh
            box(prefix+'_balconyEdge',x,z+d/2+.18,y,w+.16,.48,.1,cream)
            box(prefix+'_balconyBlue',x,z+d/2+.39,y+.23,w-.1,.04,.36,blue)
        box(prefix+'_penthouse',x,z,h+.75,w*.52,d*.58,1.2,gray)
    elif kind not in ['stand','blue-hall','portal']:
        box(prefix+'_entry',x,z+d/2+.03,1.0,min(1.9,w*.22),.06,1.9,glass)
        box(prefix+'_canopy',x,z+d/2+.38,2.15,min(2.6,w*.3),.9,.12,cream)
    if kind in ['teaching1','dorm-flat','lab']:
        for dx in [-.3,.3]: box(prefix+'_rooftopRoom',x+dx*w,z,h+.45,w*.12,d*.25,.7,wall)

def gym_building(item):
    """Grey pitched-roof hall, detached between Dining and Dorm5."""
    prefix='District_Gym'
    b=item['blocks'][0]
    x,z=(b['x']+b['width']/2)/U,(b['y']+b['height']/2)/U
    w,d,h=b['width']/U,b['height']/U,b['elevation']
    slate=material('east_gym_slate',(.27,.32,.38))
    box(prefix+'_hall',x,z,h/2,w,d,h,wall)
    box(prefix+'_plinth',x,z,.18,w+.08,d+.08,.36,base)
    gable(prefix+'_pitchedRoof',x,z,h,w,d,slate)
    rise=min(1.2,d*.24)
    # Raised ribs follow both roof slopes rather than painting a roof texture.
    for i in range(53):
        xx=x-w/2+i*w/52
        for side in [-1,1]:
            a=(xx-.014,z,h+rise+.016);b0=(xx+.014,z,h+rise+.016)
            c=(xx+.014,z+side*(d/2+.16),h+.016)
            e=(xx-.014,z+side*(d/2+.16),h+.016)
            mesh(prefix+'_roofRib',[a,b0,c,e],[(0,1,2,3)],gray)
    for side in [-1,1]:
        zz=z+side*(d/2+.025)
        box(prefix+'_eave',x,zz,h-.05,w+.28,.08,.13,cream)
        for col in range(9):
            xx=x-w/2+(col+.5)*w/9
            box(prefix+'_windowFrame',xx,zz,2.15,.72,.055,2.5,cream)
            box(prefix+'_tallWindow',xx,zz+side*.035,2.15,.60,.04,2.36,glass)
            box(prefix+'_windowMullion',xx,zz+side*.061,2.15,.035,.03,2.36,cream)
            box(prefix+'_windowTransom',xx,zz+side*.061,2.15,.60,.03,.045,cream)
    # East gable end is visible from the sports-field road.
    for dx in [-1,1]:
        xx=x+dx*(w/2+.025)
        for offset in [-.28,.28]:
            box(prefix+'_endWindow',xx,z+offset*d,2.35,.045,.62,2.2,glass)
    box(prefix+'_door',x,z+d/2+.085,.95,1.35,.065,1.9,glass)
    box(prefix+'_doorLintel',x,z+d/2+.12,2.02,1.6,.16,.14,cream)
    lettering(prefix+'_name','东 区 体 育 馆',x,z+d/2+.14,3.55,.30,gold)


def gym_service_building(item):
    """Two-storey north range, short red gable link and low west range."""
    prefix='District_GymService'
    for index,b in enumerate(item['blocks']):
        p=prefix+f'_part{index}'
        x,z=(b['x']+b['width']/2)/U,(b['y']+b['height']/2)/U
        w,d,h=b['width']/U,b['height']/U,b['elevation']
        box(p+'_redWall',x,z,h/2,w,d,h,red)
        box(p+'_base',x,z,.12,w+.06,d+.06,.24,base)
        box(p+'_flatRoof',x,z,h+.04,w+.14,d+.14,.12,gray)
        if b['role']=='pitched-link':
            gable(p+'_redGable',x,z,h+.1,w,d,roof)
        else:
            # White roof-edge coping over red walls matches the labelled reference.
            for side in [-1,1]:
                box(p+'_coping',x,z+side*d/2,h+.13,w+.15,.10,.12,cream)
        for floor in range(b['floors']):
            hh=(floor+.58)*h/b['floors']
            for side in [-1,1]:
                for col in range(max(2,round(w/.95))):
                    count=max(2,round(w/.95));xx=x-w/2+(col+.5)*w/count
                    box(p+'_northSouthWindow',xx,z+side*(d/2+.025),hh,.45,.045,.48,glass)
                for row in range(max(2,round(d/1.1))):
                    count=max(2,round(d/1.1));zz=z-d/2+(row+.5)*d/count
                    box(p+'_eastWestWindow',x+side*(w/2+.025),zz,hh,.045,.48,.48,glass)
        if b['floors']>1:
            for side in [-1,1]:
                box(p+'_floorBand',x,z+side*(d/2+.03),h/2,w,.06,.075,cream)
        # Courtyard doors open toward the empty interior, never into Dining.
        if b['role']=='west-range':
            box(p+'_courtyardDoor',x+w/2+.05,z+d*.27,.73,.065,.8,1.46,glass)
        elif b['role']=='north-range':
            box(p+'_courtyardDoor',x,z+d/2+.05,.78,.85,.065,1.56,glass)


def continuing_building(item):
    """Two-storey tiled college facade with a projecting glazed entrance."""
    prefix='District_Continuing'
    main,entry=item['blocks']
    x,z=(main['x']+main['width']/2)/U,(main['y']+main['height']/2)/U
    w,d,h=main['width']/U,main['height']/U,main['elevation']
    front=z+d/2
    tile=material('east_continuing_tile',(.75,.76,.71))
    seam=material('east_continuing_grout',(.55,.58,.55))
    frame=material('east_continuing_frame',(.87,.89,.85),.48)
    darkglass=material('east_continuing_glass',(.095,.19,.20),.3)
    bronze=material('east_continuing_canopy',(.30,.29,.22),.4)
    scarlet=material('east_continuing_sign_red',(.65,.035,.025),.48)
    box(prefix+'_main',x,z,h/2,w,d,h,tile)
    box(prefix+'_plinth',x,z,.16,w+.06,d+.06,.32,base)
    gable(prefix+'_orangeRoof',x,z,h+.08,w,d,roof)
    # Fine transverse tile courses on the roof and a low ridge cap.
    rise=min(1.2,d*.24)
    for side in [-1,1]:
        for i in range(1,14):
            t=i/14;zz=z+side*(d/2+.16)*t;hh=h+.08+rise*(1-t)
            box(prefix+'_roofCourse',x,zz,hh+.014,w+.31,.025,.024,roof)
        box(prefix+'_gutter',x,z+side*(d/2+.18),h+.045,w+.40,.08,.10,bronze)
    box(prefix+'_ridge',x,z,h+.08+rise+.045,w+.38,.13,.09,roof)
    # Facade joints remain subtle continuous lines rather than thousands of tile objects.
    for side in [-1,1]:
        zz=z+side*(d/2+.012)
        for i in range(1,22):
            hh=i*h/22
            mesh(prefix+'_tileCourse',[(x-w/2,zz,hh-.006),(x+w/2,zz,hh-.006),(x+w/2,zz,hh+.006),(x-w/2,zz,hh+.006)],[(0,1,2,3)],seam)
        for i in range(1,94):
            xx=x-w/2+i*w/94
            mesh(prefix+'_tileJoint',[(xx-.006,zz,.08),(xx+.006,zz,.08),(xx+.006,zz,h-.08),(xx-.006,zz,h-.08)],[(0,1,2,3)],seam)
    # Two real floors, with tall narrow windows and strong pale frames.
    cols=23
    for floor in range(2):
        hh=1.25+floor*2.48
        for side in [-1,1]:
            zz=z+side*(d/2+.045)
            for i in range(cols):
                xx=x-w/2+(i+.5)*w/cols
                if side==1 and floor==0 and abs(xx-x)<2.7: continue
                ww=.66;height=1.70
                box(prefix+'_windowReveal',xx,zz,hh,ww+.14,.07,height+.12,seam)
                box(prefix+'_windowGlass',xx,zz+side*.04,hh,ww,.035,height,darkglass)
                for dx in [-1,1]:
                    box(prefix+'_windowJamb',xx+dx*(ww/2+.025),zz+side*.07,hh,.055,.06,height+.1,frame)
                for dy in [-1,1]:
                    box(prefix+'_windowHead',xx,zz+side*.07,hh+dy*(height/2+.025),ww+.1,.06,.055,frame)
                box(prefix+'_windowMullion',xx+.10,zz+side*.08,hh-.14,.045,.065,height-.29,frame)
                box(prefix+'_windowTransom',xx,zz+side*.08,hh+.48,ww,.065,.045,frame)
                box(prefix+'_sill',xx,zz+side*.10,hh-.91,ww+.18,.19,.075,frame)
    for side in [-1,1]:
        xx=x+side*(w/2+.025)
        for floor in range(2):
            for dz in [-.27,.27]:
                box(prefix+'_endWindow',xx,z+dz*d,1.3+floor*2.45,.045,.55,1.55,darkglass)
        # A small attic vent on each triangular gable.
        box(prefix+'_atticVent',xx,z,h+.42,.045,.32,.32,darkglass)
    # Sparse AC units and rain pipes retain recognizable facade details.
    for offset in [-.44,-.32,-.20,.20,.32,.44]:
        xx=x+offset*w
        box(prefix+'_acBracket',xx,front+.25,2.40,.88,.42,.06,bronze)
        box(prefix+'_airConditioner',xx,front+.24,2.65,.75,.35,.44,frame)
        for j in range(4):
            box(prefix+'_acLouvre',xx,front+.43,2.53+j*.065,.57,.02,.018,seam)
    for offset in [-.48,-.16,.16,.48]:
        xx=x+offset*w
        box(prefix+'_downpipe',xx,front+.13,h/2,.055,.075,h-.1,seam)
    # Central bronze framed glass vestibule, its front aligns with collision metadata.
    ex=(entry['x']+entry['width']/2)/U;ez=entry['y']/U
    ew,ed=entry['width']/U,entry['height']/U;ef=ez+ed
    box(prefix+'_entryFloor',ex,ez+ed/2,.14,ew,ed,.28,paving)
    for side in [-1,1]:
        box(prefix+'_vestibuleSide',ex+side*(ew/2-.035),ez+ed/2,1.44,.045,ed,2.6,darkglass)
        box(prefix+'_entryCorner',ex+side*ew/2,ef,1.47,.09,.10,2.72,bronze)
    box(prefix+'_entryGlass',ex,ef,1.45,ew,.045,2.62,darkglass)
    for dx in [-ew/2,-1.13,-.58,0,.58,1.13,ew/2]:
        box(prefix+'_entryMullion',ex+dx,ef+.035,1.45,.055,.075,2.64,bronze)
    box(prefix+'_entryTransom',ex,ef+.04,2.36,ew,.08,.07,bronze)
    box(prefix+'_glassSafetyStripe',ex,ef+.05,1.1,ew,.025,.08,frame)
    for dx in [-.12,.12]:
        box(prefix+'_doorPull',ex+dx,ef+.10,1.15,.025,.035,.48,frame)
    box(prefix+'_canopySoffit',ex,ez+ed*.54,2.78,ew+.40,ed+.28,.12,bronze)
    box(prefix+'_canopyNameBand',ex,ef+.09,3.02,ew+.40,.23,.55,bronze)
    lettering(prefix+'_redCollegeName','继 续 教 育 学 院',ex,ef+.215,2.88,.43,scarlet)
    for i in range(3):
        box(prefix+'_frontStep',ex,ef+.14+i*.17,.15-i*.04,ew+.18,.22,.16-i*.035,paving)


def dining_building(item):
    prefix='District_Dining'
    tile=material('east_dining_white_tile',(.80,.82,.80))
    grout=material('east_dining_tile_joint',(.64,.68,.67))
    teal=material('east_dining_entrance_glass',(.14,.29,.31),.37)
    badge=material('east_dining_blue_sign',(.07,.16,.42),.5)
    frame=material('east_dining_window_frame',(.65,.70,.69),.52)
    stairmat=material('east_dining_stair_stone',(.58,.48,.40))
    plan=item['authoringPlan']
    parts={b['role']:b for b in plan['blocks']}
    outline=[(p['x']/U,p['y']/U) for p in plan['outline']]
    def extrude(name,points,bottom,height,mat):
        n=len(points);verts=[(x,z,h) for h in [bottom,bottom+height] for x,z in points]
        faces=[tuple(reversed(range(n))),tuple(range(n,2*n))]
        faces += [(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]
        return mesh(name,verts,faces,mat)
    def panel(name,a,b,t,h,w,height,mat,offset=.025):
        dx,dz=b[0]-a[0],b[1]-a[1];length=math.hypot(dx,dz)
        tx,tz=dx/length,dz/length;nx,nz=tz,-tx
        xx=a[0]+dx*t+nx*offset;zz=a[1]+dz*t+nz*offset
        return mesh(name,[(xx-tx*w/2,zz-tz*w/2,h-height/2),
                          (xx+tx*w/2,zz+tz*w/2,h-height/2),
                          (xx+tx*w/2,zz+tz*w/2,h+height/2),
                          (xx-tx*w/2,zz-tz*w/2,h+height/2)],[(0,1,2,3)],mat)
    main=parts['octagonal-hall'];height=main['elevation']
    extrude(prefix+'_octagonalHall',outline,.12,height-.12,tile)
    extrude(prefix+'_roofCoping',outline,height,.16,cream)
    slab(prefix+'_flatRoof',outline,height+.17,gray)
    # Roof paving follows the polygon edges, not a gabled or conical placeholder.
    for axis in [0,1]:
        lo=min(p[axis] for p in outline);hi=max(p[axis] for p in outline)
        for i in range(1,math.ceil((hi-lo)/.85)):
            v=lo+i*.85;crossings=[]
            for a,b in zip(outline,outline[1:]+outline[:1]):
                if (a[axis]<=v<b[axis]) or (b[axis]<=v<a[axis]):
                    t=(v-a[axis])/(b[axis]-a[axis])
                    crossings.append(a[1-axis]+t*(b[1-axis]-a[1-axis]))
            if len(crossings)==2:
                ab=[(v,min(crossings)),(v,max(crossings))] if axis==0 else [(min(crossings),v),(max(crossings),v)]
                stripe(prefix+'_roofTileJoint',ab[0],ab[1],.014,height+.175,grout)
    for edge,(a,b) in enumerate(zip(outline,outline[1:]+outline[:1])):
        length=math.dist(a,b);cols=max(2,round(length/1.15))
        for hh in [2.05,4.75,7.40]:
            # The photo's front upper storey is a continuous recessed window band.
            if edge==4 and hh==7.40:
                panel(prefix+'_upperWindowBand',a,b,.5,hh,length-.55,1.18,teal)
                for i in range(cols+1):
                    panel(prefix+'_upperBandMullion',a,b,(i+.5)/(cols+1),hh,.045,1.18,frame,.05)
            else:
                for col in range(cols):
                    t=(col+.5)/cols
                    panel(prefix+'_windowFrame',a,b,t,hh,.58,.60,frame)
                    panel(prefix+'_window',a,b,t,hh,.45,.46,glass,.045)
                    panel(prefix+'_windowDivider',a,b,t,hh,.025,.46,cream,.055)
        # Subtle tile courses retain the white ceramic facade without heavy geometry.
        for hh in [1.0,3.3,5.8,8.6]:
            panel(prefix+'_tileCourse',a,b,.5,hh,length,.012,grout,.012)
    # Tall rectangular stair/service tower belongs to the dining building itself.
    for role in ['stair-tower','west-wing']:
        b=parts[role];x,z=(b['x']+b['width']/2)/U,(b['y']+b['height']/2)/U
        w,d,h=b['width']/U,b['height']/U,b['elevation']
        box(prefix+'_'+role,x,z,(h+.12)/2,w,d,h-.12,tile)
        box(prefix+'_'+role+'Roof',x,z,h+.07,w+.16,d+.16,.14,cream)
        rectangle(prefix+'_'+role+'RoofInset',x,z,w-.18,d-.18,h+.145,gray)
        floors=4 if role=='stair-tower' else 2
        for floor in range(floors):
            hh=.9+floor*(h-1.3)/floors
            for side in [-1,1]:
                for col in range(2):
                    box(prefix+'_towerWindow',x+(col-.5)*w*.45,z+side*(d/2+.018),hh,.48,.045,.34,glass)
        for hh in [h*.3,h*.6,h*.9]:
            box(prefix+'_towerTileLine',x,z+d/2+.012,hh,w,.012,.012,grout)
    # Chamfered low entrance block, stepped back from the higher octagonal volume.
    b=parts['entrance-podium'];x0,z0=b['x']/U,b['y']/U
    x1,z1=(b['x']+b['width'])/U,(b['y']+b['height'])/U
    cut=.68
    podium=[(x0,z0),(x1,z0),(x1,z1-cut),(x1-cut,z1),(x0+cut,z1),(x0,z1-cut)]
    extrude(prefix+'_entrancePodium',podium,.12,3.28,tile)
    slab(prefix+'_terraceFloor',podium,3.415,paving)
    for edge,(a,b) in enumerate(zip(podium,podium[1:]+podium[:1])):
        if edge==0: continue
        length=math.dist(a,b);cols=max(2,round(length/.75))
        panel(prefix+'_entranceCurtain',a,b,.5,1.63,length-.12,2.55,teal,.03)
        panel(prefix+'_terraceParapet',a,b,.5,4.25,length,1.65,tile,.035)
        panel(prefix+'_parapetCoping',a,b,.5,5.10,length+.02,.10,cream,.045)
        for i in range(cols+1):
            panel(prefix+'_entranceMullion',a,b,i/cols,1.63,.05,2.55,cream,.06)
        panel(prefix+'_entranceTransom',a,b,.5,2.18,length-.12,.055,cream,.07)
        # Shallow metal awning and dark framed sign ribbon over the entrance windows.
        dx,dz=b[0]-a[0],b[1]-a[1];nx,nz=dz/length,-dx/length
        awning=[a,b,(b[0]+nx*.55,b[1]+nz*.55),(a[0]+nx*.55,a[1]+nz*.55)]
        slab(prefix+'_entranceAwning',awning,2.98,frame)
        panel(prefix+'_canopyBand',a,b,.5,3.10,length,.22,badge,.14)
    cx=(x0+x1)/2
    lettering(prefix+'_goldName','东 区 学 生 餐 厅',cx,z1+.08,3.86,.85,gold)
    lettering(prefix+'_learningName','东 区 学 习 中 心',cx,171*6/U+.07,6.35,.43,badge)
    # Open upper terrace is bounded by rails at its sides, leaving the facade legible.
    for xx in [x0+.10,x1-.10]:
        box(prefix+'_terraceTopRail',xx,(z0+z1)/2,5.85,.045,z1-z0,.045,frame)
        for i in range(6):
            box(prefix+'_terraceRailPost',xx,z0+(i+.5)*(z1-z0)/6,5.50,.035,.035,.68,frame)
    box(prefix+'_frontDoor',cx,z1+.09,1.4,2.1,.045,2.55,glass)
    for xx in [cx-.52,cx+.52]:
        box(prefix+'_doorPull',xx,z1+.14,1.4,.025,.05,.45,cream)
    # Low front steps stay inside the dining apron and clear of the approach road.
    for i in range(4):
        box(prefix+'_frontStep',cx,z1+.18+i*.18,.15-i*.035,x1-x0-1.45,.23,.16-i*.035,stairmat)
    # West outdoor stair, collision footprint shared with layout. It leads to this restaurant only.
    st=parts['outside-stair'];sx=(st['x']+st['width']/2)/U
    sn,ss=st['y']/U,(st['y']+st['height'])/U;sw=st['width']/U-.12
    steps=24
    for i in range(steps):
        zz=ss-(i+.5)*(ss-sn)/steps;hh=(i+1)*4.7/steps
        box(prefix+'_outsideStair',sx,zz,hh/2,sw,(ss-sn)/steps+.015,hh,stairmat)
        for side in [-1,1]:
            box(prefix+'_outsideRailPost',sx+side*sw/2,zz,hh+.40,.035,.035,.78,frame)
    # Inclined side rails use slender prisms, following the stair rather than bridging to a neighbour.
    for side in [-1,1]:
        xx=sx+side*sw/2
        mesh(prefix+'_outsideHandrail',[(xx-.035,ss,.9),(xx+.035,ss,.9),
             (xx+.035,sn,5.55),(xx-.035,sn,5.55)],[(0,1,2,3)],frame)
    # Stylised circular campus badge, avoiding copied commercial banners from the photo.
    bz=171*6/U+.045;bh=9.0;br=.57
    disk=[(cx,bz,bh)]+[(cx+br*math.cos(i*math.tau/48),bz,bh+br*math.sin(i*math.tau/48)) for i in range(48)]
    mesh(prefix+'_roundBadge',disk,[(0,i+1,(i+1)%48+1) for i in range(48)],badge)
    lettering(prefix+'_badgeGlyph','交',cx,bz+.02,bh-.21,.52,cream)
    # Small roof services and facade AC units seen in the reference photo.
    box(prefix+'_roofVent',cx-1.0,125*6/U,height+.6,.52,.65,.90,gray)
    for xx in [x0+.5,x1-.5]:
        box(prefix+'_airConditioner',xx,z1+.08,5.25,.46,.28,.30,cream)
        for j in range(4):
            box(prefix+'_acLouvre',xx,z1+.23,5.17+j*.05,.36,.02,.014,frame)

    # Rotate every piece together, including local text meshes and the exterior stair.
    tr=item['modelTransform'];src=tr['sourceCenter'];dst=tr['targetCenter']
    transform=Matrix.Translation((dst['x']/U,-dst['y']/U,0)) @ Matrix.Rotation(math.radians(tr['rotationDegrees']),4,'Z') @ Matrix.Translation((-src['x']/U,src['y']/U,0))
    bpy.context.view_layer.update()
    for obj in bpy.context.scene.objects:
        if obj.type=='MESH' and obj.name.startswith(prefix+'_'):
            obj.matrix_world=transform @ obj.matrix_world

def science_building(item):
    # Long office wing stays in place; the photographic entrance is the east end.
    tile=material('east_science_white_tile',(.79,.81,.79))
    seam=material('east_science_tile_joint',(.66,.70,.69))
    glazing=material('east_science_teal_glass',(.12,.32,.34),.36)
    metalframe=material('east_science_window_frame',(.65,.72,.71),.48)
    stone=material('east_science_entrance_stone',(.70,.48,.33))
    prefix='District_Science'
    parts={b['role']:b for b in item['blocks']}
    main=parts['main']; crown=parts['crown']
    xa,xb=main['x']/U,(main['x']+main['width'])/U
    zn,zs=main['y']/U,(main['y']+main['height'])/U
    top=main['elevation'];fx=item['front']['x']/U
    gapN=crown['y']/U;gapS=(crown['y']+crown['height'])/U
    gapW=gapS-gapN;gapC=(gapN+gapS)/2
    def extrude(name,points,bottom,height,mat):
        n=len(points);verts=[(x,z,y) for y in [bottom,bottom+height] for x,z in points]
        faces=[tuple(reversed(range(n))),tuple(range(n,2*n))]
        faces += [(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]
        return mesh(name,verts,faces,mat)
    def rounded_rect(x0,z0,x1,z1,r):
        result=[]
        for cx,cz,start in [(x1-r,z0+r,-math.pi/2),(x1-r,z1-r,0),
                            (x0+r,z1-r,math.pi/2),(x0+r,z0+r,math.pi)]:
            result += [(cx+r*math.cos(start+i*math.pi/16),cz+r*math.sin(start+i*math.pi/16)) for i in range(9)]
        return result
    def east_window(x,z,h,w=.50,height=.54):
        box(prefix+'_eastWindowFrame',x,z,h,.045,w+.09,height+.09,metalframe)
        box(prefix+'_eastWindow',x+.028,z,h,.025,w,height,glass)
        box(prefix+'_eastWindowMullion',x+.045,z,h,.022,.028,height,cream)
    def east_label(name,text,x,z,h,size):
        lettering(name,text,x,z,h,size,gold)
        obj=bpy.context.view_layer.objects.active
        obj.rotation_euler=(math.pi/2,0,math.pi/2)
    outline=rounded_rect(xa,zn,xb,zs,.65)
    extrude(prefix+'_roundedMain',outline,.12,top-.12,tile)
    extrude(prefix+'_roofEdge',outline,top,.19,cream)
    rectangle(prefix+'_roofInset',(xa+xb)/2,(zn+zs)/2,xb-xa-.55,zs-zn-.55,top+.195,gray)
    # The curved south pier sits on the left when viewed from the east road.
    for role in ['north-pier','south-pier']:
        b=parts[role];x0,z0=b['x']/U,b['y']/U
        x1,z1=(b['x']+b['width'])/U,(b['y']+b['height'])/U
        shape=rounded_rect(x0,z0,x1,z1,.38 if role=='south-pier' else .055)
        extrude(prefix+'_'+role,shape,.12,top-.12,tile)
        extrude(prefix+'_'+role+'Coping',shape,top,.20,cream)
        for i in range(1,41):
            box(prefix+'_entranceTileCourse',fx+.015,(z0+z1)/2,i*.48,.012,z1-z0-.15,.012,seam)
        for i in range(1,9):
            box(prefix+'_entranceTileJoint',fx+.022,z0+i*(z1-z0)/9,top/2,.012,.012,top,seam)
    x,z=(crown['x']+crown['width']/2)/U,gapC
    box(prefix+'_crown',x,z,(crown['bottom']+top)/2,crown['width']/U,gapW,top-crown['bottom'],tile)
    box(prefix+'_crownCoping',x,z,top+.10,crown['width']/U+.08,gapW+.08,.20,cream)
    # Two rows of small paired windows above the entrance, as in the photograph.
    for hh in [17.05,18.35]:
        for col in range(4):
            center=gapN+.80+col*(gapW-1.6)/3
            for off in [-.12,.12]: east_window(fx+.018,center+off,hh,.15,.30)
    # Office elevations continue around the long wing, away from the entrance piers.
    for row in range(10):
        hh=4.18+row*1.48
        for col in range(10):
            xx=xa+1.42+col*(xb-xa-2.84)/9
            for side in [-1,1]:
                zz=zs+.02 if side==1 else zn-.02
                box(prefix+'_windowSurround',xx,zz,hh,.76,.045,.61,metalframe)
                box(prefix+'_officeWindow',xx,zz+side*.028,hh,.66,.025,.51,glass)
                box(prefix+'_windowMullion',xx,zz+side*.045,hh,.035,.022,.51,cream)
        for col in range(5):
            zz=zn+.85+col*(zs-zn-1.7)/4
            box(prefix+'_sideWindowFrame',xa-.018,zz,hh,.04,.62,.61,metalframe)
            box(prefix+'_sideWindow',xa-.043,zz,hh,.025,.51,.50,glass)
    cx=(xa+xb)/2;curtainWidth=xb-xa-1.3
    box(prefix+'_curtainGlass',cx,zs+.035,1.74,curtainWidth,.06,3.10,glazing)
    for i in range(41):
        box(prefix+'_curtainMullion',cx-curtainWidth/2+i*curtainWidth/40,zs+.085,1.74,.035,.045,3.10,metalframe)
    for i in range(1,9):
        box(prefix+'_curtainTransom',cx,zs+.09,.2+i*.36,curtainWidth,.045,.026,metalframe)
    for i in range(9):
        box(prefix+'_podiumPilaster',cx-curtainWidth/2+i*curtainWidth/8,zs+.11,1.76,.17,.22,3.32,tile)
    # A recessed teal curved stairwell remains visible behind the east-facing opening.
    core=parts['stair-core'];ccx=(core['x']+core['width']/2)/U;ccz=(core['y']+core['height']/2)/U
    rx=core['width']/U/2-.025;rz=core['height']/U/2-.025
    ellipse=[(ccx+rx*math.cos(i*math.tau/40),ccz+rz*math.sin(i*math.tau/40)) for i in range(40)]
    extrude(prefix+'_roundStairCore',ellipse,.12,15.55,glazing)
    for hh in [2.2,4.1,6,7.9,9.8,11.7,13.6]:
        east_window(ccx+rx+.02,ccz,hh,.30,.73)
        for zz in [gapN+.38,gapS-.38]: east_window(xb+.025,zz,hh,.36,.72)
    # Three transverse bridges face east. Their fascia is solid white, with metal rails.
    for b in item['bridges']:
        xx,zz=(b['x']+b['width']/2)/U,(b['y']+b['height']/2)/U
        ww,dd=b['width']/U,b['height']/U;hh=b['bottom']
        box(prefix+'_skybridgeDeck',xx,zz,hh+.21,ww,dd,.42,tile)
        for side in [-1,1]:
            edge=xx+side*(ww/2-.045)
            box(prefix+'_skybridgeParapet',edge,zz,hh+.77,.12,dd,.70,tile)
            box(prefix+'_skybridgeRailTop',edge,zz,hh+1.20,.06,dd,.055,metalframe)
            for j in range(13):
                box(prefix+'_skybridgeBaluster',edge,zz-dd/2+j*dd/12,hh+1.10,.035,.035,.22,metalframe)
        for j in range(4):
            for k in range(3):
                box(prefix+'_bridgeSoffit',xx-ww/2+(j+.5)*ww/4,zz-dd/2+(k+.5)*dd/3,hh-.022,ww/4-.12,dd/3-.12,.035,seam)
    # Broad warm stone approach: fourteen shallow steps and three handrails.
    # These decorative steps retain the existing flat-ground movement convention.
    stepCount=14;run=1.40;rise=1.12
    for i in range(stepCount):
        xx=fx+run-(i+.5)*run/stepCount;hh=(i+1)*rise/stepCount
        box(prefix+'_entranceStep',xx,gapC,hh/2,run/stepCount+.012,gapW-.10,hh,stone)
    box(prefix+'_entranceLanding',fx-.48,gapC,.56,.96,gapW-.10,1.12,stone)
    for zz in [gapN+.13,gapC,gapS-.13]:
        for i in range(8):
            xx=fx+run-i*run/7;hh=i*rise/7
            box(prefix+'_stairRailPost',xx,zz,hh+.43,.045,.045,.86,metalframe)
        mesh(prefix+'_stairHandrail',[(fx+run,zz-.025,.90),(fx+run,zz+.025,.90),
             (fx-.04,zz+.025,rise+.90),(fx-.04,zz-.025,rise+.90)],[(0,1,2,3)],metalframe)
    for zz in [gapN-.12,gapS+.12]:
        box(prefix+'_stairCheek',fx+.60,zz,.49,1.60,.20,.98,stone)
    # Gilded vertical lettering on the left curved pier; both columns face east.
    for col,text in enumerate(['北京交通大学','国家大学科技园']):
        for i,char in enumerate(text):
            east_label(prefix+'_eastVerticalName',char,fx+.065,zs-1.30+col*.72,15.0-i*.83,.61)
    # Subtle course and plaque at pedestrian height, without filling the opening.
    box(prefix+'_entrancePlaque',fx+.052,zs-.85,2.8,.045,.58,.28,gold)
    # Roof plant room and service boxes remain on the long wing.
    rx=xa+6.0;rz=zn+2.6;rw=9.0;rd=2.75;r=rd/2
    roofOutline=[(rx-rw/2,rz-r),(rx+rw/2-r,rz-r)]
    roofOutline += [(rx+rw/2-r+r*math.cos(-math.pi/2+i*math.pi/16),rz+r*math.sin(-math.pi/2+i*math.pi/16)) for i in range(17)]
    roofOutline += [(rx-rw/2,rz+r)]
    extrude(prefix+'_roundRoofPlant',roofOutline,top+.2,1.85,tile)
    extrude(prefix+'_plantCoping',roofOutline,top+2.05,.12,cream)
    for i in range(5):
        box(prefix+'_plantLouvre',rx-rw/2+1+i*1.22,rz+r+.025,top+.88,.78,.04,.34,glass)
        for j in range(3):
            box(prefix+'_louvreFin',rx-rw/2+1+i*1.22,rz+r+.05,top+.76+j*.1,.78,.025,.015,metalframe)
    box(prefix+'_roofService',xa+1.7,zn+1.6,top+.7,1.1,1.7,1.05,tile)
    lettering(prefix+'_name','科 教 大 厦',cx,zs+.09,3.56,.43,gold)

def teaching2_building(item):
    prefix='District_Teaching2'
    for b in item['blocks']:
        role=b['role']; p=prefix+'_'+role
        x,z=(b['x']+b['width']/2)/U,(b['y']+b['height']/2)/U
        w,d,h=b['width']/U,b['height']/U,b['elevation']
        box(p+'_body',x,z,(h+.12)/2,w,d,h-.12,wall)
        box(p+'_plinth',x,z,.20,w+.06,d+.06,.30,base)
        if role=='gallery':
            gable(p+'_pitchedRoof',x,z,h+.12,w-.20,d+.18,roof)
            rise=min(1.2,(d+.18)*.24)
            box(p+'_ridgeCap',x,z,h+.12+rise,w-.15,.11,.11,roof)
            for side in [-1,1]:
                zz=z+side*(d/2+.025)
                box(p+'_eaves',x,zz,h+.04,w,.20,.16,cream)
                for i in range(25):
                    xx=x-w/2+(i+.5)*w/25
                    box(p+'_glazing',xx,zz,1.57,w/25*.67,.045,2.34,glass)
                    box(p+'_mullion',xx,zz+side*.027,1.57,.035,.025,2.34,cream)
                    box(p+'_transom',xx,zz+side*.028,2.22,w/25*.67,.025,.045,cream)
                for i in range(26):
                    xx=x-w/2+i*w/25
                    box(p+'_terracottaPier',xx,zz+side*.035,1.57,.18,.17,2.82,roof)
                    box(p+'_pierFoot',xx,zz+side*.05,.25,.23,.23,.24,cream)
                for i in range(1,36):
                    xx=x-w/2+i*w/36
                    mesh(p+'_roofTileSeam',[(xx-.012,z,h+.145+rise),(xx+.012,z,h+.145+rise),
                         (xx+.012,z+side*(d/2+.25),h+.145),(xx-.012,z+side*(d/2+.25),h+.145)],[(0,1,2,3)],red)
            rectangle(p+'_frontApron',x,z+d/2+.28,w,.55,.045,paving)
            for i in range(1,34):
                xx=x-w/2+i*w/34
                stripe(p+'_apronJoint',(xx,z+d/2+.02),(xx,z+d/2+.55),.012,.048,gray)
        else:
            box(p+'_roofSlab',x,z,h+.06,w+.20,d+.20,.16,cream)
            rectangle(p+'_roofInset',x,z,w-.25,d-.25,h+.15,gray)
            for side in [-1,1]:
                box(p+'_parapetLong',x,z+side*(d/2-.05),h+.30,w,.10,.32,wall)
                box(p+'_parapetEnd',x+side*(w/2-.05),z,h+.30,.10,d,.32,wall)
            for floor in range(4):
                hh=.38+(floor+.5)*(h-.5)/4
                for side in [-1,1]:
                    for col in range(3):
                        xx=x-w/2+(col+.5)*w/3; zz=z+side*(d/2+.014)
                        box(p+'_windowReveal',xx,zz,hh,w/3*.70,.04,1.26,cream)
                        box(p+'_window',xx,zz+side*.025,hh,w/3*.55,.025,1.08,glass)
                        box(p+'_windowDivider',xx,zz+side*.045,hh,.045,.025,1.08,cream)
                    for col in range(3):
                        zz=z-d/2+(col+.5)*d/3; xx=x+side*(w/2+.014)
                        box(p+'_endWindowFrame',xx,zz,hh,.04,d/3*.65,1.26,cream)
                        box(p+'_endWindow',xx+side*.025,zz,hh,.025,d/3*.51,1.08,glass)
            zz=z+d/2+.045
            box(p+'_entryFrame',x,zz,1.12,1.55,.10,2.12,cream)
            box(p+'_entryDoor',x,zz+.065,1.10,1.26,.045,1.95,glass)
            box(p+'_entryDivider',x,zz+.095,1.10,.05,.035,1.95,cream)
            box(p+'_entryCanopy',x,zz+.26,2.27,1.85,.62,.11,gray)
            for i in range(3):
                box(p+'_step',x,zz+.18+i*.17,.12-i*.032,1.82,.22,.12-i*.025,paving)
    hall=item['blocks'][1]
    lettering(prefix+'_name','东教二楼',(hall['x']+hall['width']/2)/U,(hall['y']+hall['height'])/U+.12,2.65,.31,gold)

for item in L['buildings']:
    prefix='District_'+item['id']
    if item['id']=='Science':
        science_building(item)
    elif item['kind']=='teaching2':
        teaching2_building(item)
    elif item['kind']=='continuing':
        continuing_building(item)
    elif item['kind']=='dining':
        dining_building(item)
    elif item['kind']=='gym':
        gym_building(item)
    elif item['kind']=='gym-service':
        gym_service_building(item)
    else:
        for i,b in enumerate(item['blocks']): block_building(prefix+f'_part{i}',b,item['kind'])
        if item['id'] in ['Teaching1','Teaching2','Library']:
            b=item['blocks'][0]
            lettering(prefix+'_name',item['title'].replace('东校区',''),(b['x']+b['width']/2)/U,(b['y']+b['height'])/U+.04,b['elevation']-.58,.48)
# User-requested south gate: curved masonry, glass pylons and an L-shaped lodge.
g=L['southGate']; gx,gz=g['x']/U,g['y']/U
def gate_z(reference_y):
    return (reference_y*6+g['offsetY'])/U
stone=material('east_gate_white_stone',(.88,.90,.89),.82)
joint=material('east_gate_mortar',(.62,.67,.68),.95)
metal=material('east_gate_silver',(.55,.62,.66),.32)
metal.node_tree.nodes.get('Principled BSDF').inputs['Metallic'].default_value=.7
gold.node_tree.nodes.get('Principled BSDF').inputs['Metallic'].default_value=.6
# The apron is tiled on either side of the open asphalt approach.
rectangle('District_Gate_apron',gx,gz+1.3,34,5.8,.044,paving)
drive=g['driveway']; dx=(drive['x']+drive['width']/2)/U; dz=(drive['y']+drive['height']/2)/U
rectangle('District_Gate_driveway',dx,dz,drive['width']/U,drive['height']/U,.052,asphalt)
for side,xa,xb in [('left',gx-17,dx-drive['width']/U/2-.15),('right',dx+drive['width']/U/2+.15,gx+17)]:
    for i in range(int((xb-xa)/.8)+1):
        stripe('District_Gate_tileJoint',(xa+i*.8,gz-1.6),(xa+i*.8,gz+4.2),.014,.055,joint)
    for i in range(9):
        stripe('District_Gate_tileJoint',(xa,gz-1.6+i*.7),(xb,gz-1.6+i*.7),.014,.055,joint)
# Eight crossing stripes sit in front of the gate, within the map boundary.
for i in range(12):
    rectangle('District_Gate_zebra',dx-4.3+i*.78,gate_z(706),.36,1.9,.064,white)
for offset in [-drive['width']/U/2+.16,drive['width']/U/2-.16]:
    stripe('District_Gate_laneEdge',(dx+offset,gate_z(663)),(dx+offset,gate_z(714)),.065,.065,white)
# Cubic wall curve follows the four control points in the shared ground plan.
cp=[(p['x']/U,p['y']/U) for p in g['leftWall']]
curve=[]
for i in range(33):
    t=i/32
    curve.append(tuple((1-t)**3*cp[0][k]+3*(1-t)**2*t*cp[1][k]+3*(1-t)*t*t*cp[2][k]+t**3*cp[3][k] for k in [0,1]))
def curved_wall(name,points,thickness,bottom,height,mat):
    vertices=[]
    for i,(x,z) in enumerate(points):
        a=points[max(0,i-1)];b=points[min(len(points)-1,i+1)]
        vx,vz=b[0]-a[0],b[1]-a[1];length=math.hypot(vx,vz)
        ox,oz=-vz/length*thickness/2,vx/length*thickness/2
        vertices.extend([(x-ox,z-oz,bottom),(x+ox,z+oz,bottom),(x-ox,z-oz,bottom+height),(x+ox,z+oz,bottom+height)])
    faces=[]
    for i in range(len(points)-1):
        a=i*4;b=a+4
        faces.extend([(a,b,b+2,a+2),(a+1,a+3,b+3,b+1),(a+2,b+2,b+3,a+3),(a,a+1,b+1,b)])
    faces.extend([(0,2,3,1),(len(vertices)-4,len(vertices)-3,len(vertices)-1,len(vertices)-2)])
    return mesh(name,vertices,faces,mat)
thickness=g['wallThickness']/U
curved_wall('District_Gate_curvedWall',curve,thickness,.06,g['wallHeight'],stone)
curved_wall('District_Gate_wallCoping',curve,thickness+.12,g['wallHeight']+.06,.13,stone)
for height in [.52,1.04,1.56,2.08]:
    curved_wall('District_Gate_stoneCourse',curve,thickness+.006,height,.015,joint)
for i in range(0,len(curve),4):
    x,z=curve[i];box('District_Gate_stoneSeam',x,z+thickness/2+.012,1.36,.016,.018,2.55,joint)
# All solid walls, pylons and lodge blocks use exactly the collision footprints.
for b in g['solids']:
    x,z=(b['x']+b['width']/2)/U,(b['y']+b['height']/2)/U
    w,d,h=b['width']/U,b['height']/U,b['elevation']
    box('District_Gate_'+b['id'],x,z,h/2+.06,w,d,h,stone)
    if b['id'] in ['Guardhouse','GuardWing']:
        box('District_Gate_flatRoof',x,z,h+.08,w+.16,d+.16,.16,stone)
        rectangle('District_Gate_recessedRoof',x,z,w-.3,d-.3,h+.166,gray)
        for xx in [x-w/2+.07,x+w/2-.07]: box('District_Gate_parapet',xx,z,h+.23,.14,d,.25,stone)
        for zz in [z-d/2+.07,z+d/2-.07]: box('District_Gate_parapet',x,zz,h+.23,w-.28,.14,.25,stone)
        for i in range(max(1,int(w/.65))):
            xx=x-w/2+.38+i*.65
            box('District_Gate_lodgeWindow',xx,z+d/2+.018,1.38,.48,.032,1.6,glass)
            box('District_Gate_windowRail',xx,z+d/2+.04,1.3,.5,.035,.045,metal)
        for i in range(3):
            zz=z-d/2+.48+i*.7
            box('District_Gate_lodgeSideGlass',x-w/2-.018,zz,1.34,.032,.55,1.7,glass)
            box('District_Gate_windowRail',x-w/2-.04,zz,1.36,.04,.57,.045,metal)
    elif b['id']=='TallPylon':
        box('District_Gate_pylonGlass',x-w/2-.025,z,2.1,.045,d-.5,2.9,glass)
        box('District_Gate_pylonGlass',x+w/2+.025,z,2.1,.045,d-.5,2.9,glass)
    elif b['id']=='NameWall':
        for height in [.54,1.06,1.58,2.1]:
            box('District_Gate_nameWallCourse',x,z+d/2+.008,height,w,.015,.012,joint)
        box('District_Gate_nameWallCap',x,z,h+.12,w+.12,d+.1,.12,stone)
# Blue inset links the two unequal white pylons; it never spans the roadway.
box('District_Gate_blueInset',324*6/U,gate_z(692),2.9,1.6,1.5,.14,glass)
# Front lawn island, retaining the greenery visible in the supplied gate image.
slab('District_Gate_lawnIsland',[(x*6/U,gate_z(z)) for x,z in [(383,700.5),(440,700.5),(443,708),(388,708)]],.076,grass)
lettering('District_Gate_schoolName','北京交通大学',407*6/U,gate_z(700)+.016,1.28,.93,gold)
lettering('District_Gate_campusName','东 校 区',434*6/U,gate_z(700)+.018,1.37,.29,gold)
lettering('District_Gate_leftInscription','北京交通大学「东校区」',294*6/U,gate_z(702)+.5,1.12,.27,base)
lettering('District_Gate_innerName','北京交通大学 · 东校区',407*6/U,gate_z(696.9)-.02,1.35,.48,gold,False)
# Sliding fence is fully retracted beside the lodge; the yellow barrier is raised.
for x0,x1,z in [(381*6/U,407*6/U,gate_z(678))]:
    for h in [.25,1.25]: box('District_Gate_slidingRail',(x0+x1)/2,z,h,x1-x0,.045,.045,metal)
    for i in range(30): box('District_Gate_slidingPicket',x0+(x1-x0)*i/29,z,.76,.025,.035,1.05,metal)
box('District_Gate_barrierCabinet',377*6/U,gate_z(690),.55,.32,.35,1.1,gold)
box('District_Gate_raisedBarrier',377*6/U,gate_z(690),2.1,.09,.09,3.1,gold)
for h in [1.1,1.7,2.3,2.9]: box('District_Gate_barrierStripe',377*6/U,gate_z(690),h,.094,.094,.22,base)
for a,b in [((0,0),(W,0)),((0,0),(0,D)),((W,0),(W,D))]:
    stripe('District_Boundary_base',a,b,.35,.2,base)
# Simple kerb-scale benches and road signs, placed outside walkable road centres.
for x,z in [(215,605),(455,613),(432,285),(434,357),(400,460)]:
    box('District_Landscape_bench',x*6/U,z*6/U,.42,1.7,.45,.16,red)
    for dx in [-.6,.6]: box('District_Landscape_benchLeg',x*6/U+dx,z*6/U,.2,.08,.3,.4,base)

for obj in bpy.context.scene.objects:
    if obj.type=='MESH':
        obj['source']='reference-reconstruction:map.bjtu.edu.cn/east-campus'
        obj['collision']='assets-source/campus-3d/east-campus/layout.json'
# Lighting and preview camera stay in the editable source but not the runtime GLB.
world=bpy.data.worlds.new('East_Campus_Daylight');world.use_nodes=True
world.node_tree.nodes['Background'].inputs[0].default_value=(.65,.72,.77,1)
world.node_tree.nodes['Background'].inputs[1].default_value=.7
bpy.context.scene.world=world
bpy.ops.object.light_add(type='SUN',location=(-30,-50,100))
bpy.context.object.name='Preview_Sun';bpy.context.object.data.energy=2.4
bpy.context.object.rotation_euler=(math.radians(25),math.radians(-25),math.radians(-25))
center=Vector((W/2,-D/2,4))
bpy.ops.object.camera_add(location=(W/2-140,-D/2-140,130))
camera=bpy.context.object;camera.name='Preview_EastCampus_Oblique'
camera.rotation_euler=(center-camera.location).to_track_quat('-Z','Y').to_euler()
camera.data.type='ORTHO';camera.data.ortho_scale=max(188,D*1.3)
bpy.context.scene.camera=camera
scene=bpy.context.scene;scene.render.engine='CYCLES';scene.cycles.samples=12
scene.render.resolution_x=1400;scene.render.resolution_y=1100;scene.render.resolution_percentage=100
scene.view_settings.view_transform='AgX'
bpy.context.view_layer.update()
# Lettering was converted to mesh; do not bundle unused system-font binaries.
for font in list(bpy.data.fonts):
    if font.users == 0: bpy.data.fonts.remove(font)
bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=str(SOURCE/'east-campus.blend'))

# Join plain world-space geometry once per building/material for predictable draw calls.
groups={}
for obj in list(scene.objects):
    if obj.type!='MESH': continue
    key=(obj.name.split('_')[1],obj.data.materials[0].name)
    groups.setdefault(key,[]).append(obj)
for (zone,matname),objects in groups.items():
    if len(objects)==1: continue
    vertices=[];faces=[];uv_coords=[]
    has_uv=matname=='east_court_fence_mesh'
    for obj in objects:
        offset=len(vertices);matrix=obj.matrix_world
        vertices.extend([tuple(matrix@v.co) for v in obj.data.vertices])
        faces.extend([tuple(offset+i for i in p.vertices) for p in obj.data.polygons])
        if has_uv:
            uv=obj.data.uv_layers.active
            uv_coords.extend([tuple(uv.data[i].uv) if uv else (0,0) for i in range(len(obj.data.loops))])
    data=bpy.data.meshes.new('District_'+zone+'_'+matname)
    data.from_pydata(vertices,[],faces);data.materials.append(bpy.data.materials[matname])
    if has_uv:
        uv=data.uv_layers.new(name='UVMap')
        for i,coord in enumerate(uv_coords):uv.data[i].uv=coord
    joined=bpy.data.objects.new(data.name,data);bpy.context.collection.objects.link(joined)
    joined['source']='reference-reconstruction:map.bjtu.edu.cn/east-campus'
    bpy.data.batch_remove(ids=tuple(objects))
bpy.ops.object.select_all(action='DESELECT')
for obj in scene.objects:
    if obj.type!='MESH':continue
    # Font conversion creates unused UVs; keep coordinates only for the wire tile.
    if obj.data.materials[0].name!='east_court_fence_mesh':
        for uv in list(obj.data.uv_layers):obj.data.uv_layers.remove(uv)
    obj.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(OUT/'east-campus.glb'),export_format='GLB',use_selection=True,
                          export_yup=True,export_extras=True,export_cameras=False,export_lights=False)
meshes=[o for o in scene.objects if o.type=='MESH']
report=dict(blenderVersion=bpy.app.version_string,sourceKind='reference-reconstruction',
            runtimeMeshCount=len(meshes),triangles=sum(sum(len(p.vertices)-2 for p in o.data.polygons) for o in meshes),
            glbBytes=(OUT/'east-campus.glb').stat().st_size,buildingGroups=len(L['buildings']),
            unitsPerMetre=U,footprints='assets-source/campus-3d/east-campus/layout.json',
            textures=[dict(file='court-chain-link.png',width=128,height=128,embedded=True)],materials=sorted({m.name for o in meshes for m in o.data.materials}))
(OUT/'asset-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print('EAST_CAMPUS_REPORT '+json.dumps(report))
if '--render' in __import__('sys').argv:
    ART=ROOT/'artifacts/east-campus';ART.mkdir(parents=True,exist_ok=True)
    scene.render.filepath=str(ART/'model-preview.png');bpy.ops.render.render(write_still=True)

if '--render-gate' in __import__('sys').argv:
    ART=ROOT/'artifacts/east-campus';ART.mkdir(parents=True,exist_ok=True)
    target=Vector((gx,-gz+4,1.5));camera.location=(gx-30,-gz-35,28)
    camera.rotation_euler=(target-camera.location).to_track_quat('-Z','Y').to_euler()
    camera.data.ortho_scale=62
    scene.render.resolution_x=1500;scene.render.resolution_y=900
    scene.render.filepath=str(ART/'south-gate-expanded-model.png');bpy.ops.render.render(write_still=True)

if '--render-teaching2' in __import__('sys').argv:
    ART=ROOT/'artifacts/east-campus';ART.mkdir(parents=True,exist_ok=True)
    b=next(b for b in L['buildings'] if b['id']=='Teaching2')
    tx,tz=(b['x']+b['width']/2)/U,(b['y']+b['height']/2)/U
    target=Vector((tx,-tz,2.5));camera.location=(tx-30,-tz-38,28)
    camera.rotation_euler=(target-camera.location).to_track_quat('-Z','Y').to_euler()
    camera.data.ortho_scale=49
    scene.render.resolution_x=1500;scene.render.resolution_y=820
    for obj in scene.objects:
        if obj.type=='MESH' and not obj.name.startswith('District_Teaching2_'):
            obj.hide_render=True
    scene.render.film_transparent=True
    scene.render.filepath=str(ART/'teaching2-model.png');bpy.ops.render.render(write_still=True)

if '--render-science' in __import__('sys').argv:
    ART=ROOT/'artifacts/east-campus';ART.mkdir(parents=True,exist_ok=True)
    b=next(b for b in L['buildings'] if b['id']=='Science')
    tx,tz=(b['x']+b['width']/2)/U,(b['y']+b['height']/2)/U
    target=Vector((tx,-tz,9.0));camera.location=(tx+36,-tz-30,30)
    camera.rotation_euler=(target-camera.location).to_track_quat('-Z','Y').to_euler()
    camera.data.ortho_scale=37
    scene.render.resolution_x=1400;scene.render.resolution_y=1100
    for obj in scene.objects:
        if obj.type=='MESH' and not obj.name.startswith('District_Science_'):
            obj.hide_render=True
    scene.render.film_transparent=True
    scene.render.filepath=str(ART/'science-building-model.png');bpy.ops.render.render(write_still=True)
    fx=b['front']['x']/U;fz=b['front']['y']/U
    target=Vector((fx-.5,-fz,9.5));camera.location=(fx+37,-fz-2,12.8)
    camera.rotation_euler=(target-camera.location).to_track_quat('-Z','Y').to_euler()
    camera.data.ortho_scale=24
    scene.render.resolution_x=1100;scene.render.resolution_y=1400
    scene.render.filepath=str(ART/'science-building-portal.png');bpy.ops.render.render(write_still=True)

if '--render-dining' in __import__('sys').argv:
    ART=ROOT/'artifacts/east-campus';ART.mkdir(parents=True,exist_ok=True)
    b=next(b for b in L['buildings'] if b['id']=='Dining')
    tx,tz=(b['x']+b['width']/2)/U,(b['y']+b['height']/2)/U
    target=Vector((tx,-tz,4.5));camera.location=(tx+34,-tz-24,25)
    camera.rotation_euler=(target-camera.location).to_track_quat('-Z','Y').to_euler()
    camera.data.ortho_scale=29
    scene.render.resolution_x=1350;scene.render.resolution_y=1050
    for obj in scene.objects:
        if obj.type=='MESH' and not obj.name.startswith('District_Dining_'):
            obj.hide_render=True
    scene.render.film_transparent=True
    scene.render.filepath=str(ART/'dining-building-model.png');bpy.ops.render.render(write_still=True)
    camera.location=(tx+42,-tz+1,13)
    camera.rotation_euler=(target-camera.location).to_track_quat('-Z','Y').to_euler()
    scene.render.filepath=str(ART/'dining-building-entrance.png');bpy.ops.render.render(write_still=True)
    # Context view verifies the cleared frontage and the east-facing sports-field approach.
    for obj in scene.objects:
        if obj.type=='MESH':
            obj.hide_render=not (obj.name.startswith(('District_Dining_','District_Ground_','District_Road')))
    camera.location=(tx+33,-tz-28,46)
    target=Vector((tx+5,-tz-8,1))
    camera.rotation_euler=(target-camera.location).to_track_quat('-Z','Y').to_euler()
    camera.data.ortho_scale=47
    scene.render.filepath=str(ART/'dining-building-spacing.png');bpy.ops.render.render(write_still=True)


if '--render-gym' in __import__('sys').argv:
    ART=ROOT/'artifacts/east-campus';ART.mkdir(parents=True,exist_ok=True)
    # All surrounding buildings remain visible so placement can be judged against Dorm5.
    target=Vector((18,-36,2.5));camera.location=(-27,-95,57)
    camera.rotation_euler=(target-camera.location).to_track_quat('-Z','Y').to_euler()
    camera.data.ortho_scale=65
    scene.render.resolution_x=1600;scene.render.resolution_y=1200
    scene.render.film_transparent=False
    scene.render.filepath=str(ART/'gym-location-context.png');bpy.ops.render.render(write_still=True)


if '--render-dining-diagonal' in __import__('sys').argv:
    ART=ROOT/'artifacts/east-campus';ART.mkdir(parents=True,exist_ok=True)
    # A southeast view shows the actual front and the laterally offset gym together.
    target=Vector((18,-36,3));camera.location=(63,-91,55)
    camera.rotation_euler=(target-camera.location).to_track_quat('-Z','Y').to_euler()
    camera.data.ortho_scale=66
    scene.render.resolution_x=1600;scene.render.resolution_y=1200
    scene.render.film_transparent=False
    scene.render.filepath=str(ART/'dining-diagonal-context.png');bpy.ops.render.render(write_still=True)


if '--render-continuing' in __import__('sys').argv:
    ART=ROOT/'artifacts/east-campus';ART.mkdir(parents=True,exist_ok=True)
    b=next(b for b in L['buildings'] if b['id']=='Continuing')
    tx,tz=b['front']['x']/U,b['front']['y']/U
    for obj in scene.objects:
        if obj.type=='MESH':obj.hide_render=not obj.name.startswith('District_Continuing_')
    scene.render.film_transparent=True
    target=Vector((tx,-tz+1,2.5));camera.location=(tx+10,-tz-36,18)
    camera.rotation_euler=(target-camera.location).to_track_quat('-Z','Y').to_euler()
    camera.data.ortho_scale=43
    scene.render.resolution_x=1600;scene.render.resolution_y=800
    scene.render.filepath=str(ART/'continuing-building-model.png');bpy.ops.render.render(write_still=True)
    camera.location=(tx,-tz-26,4.1);target=Vector((tx,-tz,2.8))
    camera.rotation_euler=(target-camera.location).to_track_quat('-Z','Y').to_euler()
    camera.data.ortho_scale=17
    scene.render.resolution_x=1450;scene.render.resolution_y=850
    scene.render.filepath=str(ART/'continuing-building-front.png');bpy.ops.render.render(write_still=True)


if '--render-courts' in __import__('sys').argv:
    ART=ROOT/'artifacts/east-campus';ART.mkdir(parents=True,exist_ok=True)
    tx,tz=fence['entrance']['x']/U,fence['entrance']['y']/U
    # Hide neighbouring buildings only in these detail renders, keeping the gate visible.
    for obj in scene.objects:
        if obj.type=='MESH':obj.hide_render=not obj.name.startswith(('District_Sports_','District_Ground_','District_Road','District_Trees_'))
    target=Vector((tx+12,-tz,1));camera.location=(tx-25,-tz-23,22)
    camera.rotation_euler=(target-camera.location).to_track_quat('-Z','Y').to_euler()
    camera.data.ortho_scale=49
    scene.render.resolution_x=1600;scene.render.resolution_y=1050
    scene.render.film_transparent=False
    scene.render.filepath=str(ART/'basketball-fence-context.png');bpy.ops.render.render(write_still=True)
    target=Vector((tx+1,-tz,1.3));camera.location=(tx-13,-tz-9,7)
    camera.rotation_euler=(target-camera.location).to_track_quat('-Z','Y').to_euler()
    camera.data.ortho_scale=15
    scene.render.resolution_x=1450;scene.render.resolution_y=950
    scene.render.filepath=str(ART/'basketball-fence-entrance.png');bpy.ops.render.render(write_still=True)
