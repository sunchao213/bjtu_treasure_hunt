"""Build editable teaching/sports campus and a self-contained GLB.
E:/Blender/blender.exe --background --factory-startup --python scripts/build_teaching_sports.py -- --render
Geometry is manually reconstructed from archived references. No downloaded mesh.
"""
import bpy
import json
import math
import sys
from pathlib import Path
from collections import defaultdict
from mathutils import Vector

ROOT=Path(__file__).resolve().parents[1]
SOURCE=ROOT/'assets-source/campus-3d/teaching-sports'
OUT=ROOT/'public/assets/models/bjtu-teaching-sports'
ART=ROOT/'artifacts/teaching-sports'
OUT.mkdir(parents=True,exist_ok=True)
ART.mkdir(parents=True,exist_ok=True)
L=json.loads((SOURCE/'layout.json').read_text(encoding='utf-8'))
U=L['unitsPerMetre']
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
bpy.context.preferences.filepaths.save_version=0

palette={
 'elec_wall':(.71,.27,.20),'elec_trim':(.64,.38,.32),'elec_glass':(.22,.43,.39),
 'elec_roof':(.72,.73,.70),'elec_dark':(.35,.36,.28),
 'eng_brick':(.68,.25,.18),'eng_trim':(.73,.79,.70),'eng_glass':(.24,.47,.47),
 'eng_roofglass':(.12,.29,.30),'eng_roof':(.56,.66,.56),'eng_dark':(.28,.38,.34),
 'yifu_brick':(.73,.28,.21),'yifu_reveal':(.54,.23,.20),'yifu_roof':(.72,.73,.70),
 'yifu_glass':(.22,.40,.49),'yifu_glass_dark':(.10,.22,.26),'yifu_frame':(.65,.69,.69),
 'yifu_pergola':(.82,.84,.81),'yifu_stone':(.56,.53,.47),
 'lab_brick':(.67,.25,.18),'lab_brick_light':(.74,.31,.23),'lab_mortar':(.58,.30,.25),
 'lab_roof':(.72,.73,.70),'lab_roof_seam':(.65,.67,.64),'lab_glass':(.20,.43,.42),
 'lab_trim':(.72,.74,.62),'lab_door':(.31,.40,.33),
 'wall':(.78,.77,.68),'white':(.86,.87,.82),'yellow':(.79,.65,.39),
 'brick':(.47,.25,.17),'red':(.64,.16,.10),'terracotta':(.77,.19,.10),
 'gray':(.55,.59,.58),'darkroof':(.27,.29,.28),'glass':(.10,.28,.37),
 'frame':(.72,.77,.72),'cream':(.84,.82,.70),'blue':(.39,.61,.76),
 'blueglass':(.18,.39,.56),'metal':(.49,.55,.56),'soil':(.26,.28,.22),
 'district_grass':(.30,.43,.21),'district_asphalt':(.17,.19,.20),
 'paving':(.65,.65,.59),'lawn':(.37,.50,.24),'track':(.63,.24,.17),
 'turf':(.17,.42,.23),'turf_alt':(.23,.49,.27),'court':(.17,.39,.59),
 'court_key':(.24,.48,.63),'line':(.89,.90,.82),'lamp':(.94,.79,.45),
}
materials={}
for name,rgb in palette.items():
    mat=bpy.data.materials.new(name if name.startswith('district_') else 'teaching_'+name)
    mat.diffuse_color=(*rgb,1);mat.use_nodes=True
    bsdf=mat.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value=(*rgb,1)
    bsdf.inputs['Roughness'].default_value=.48 if name in ('glass','blueglass','metal','yifu_glass','yifu_glass_dark','eng_glass','eng_roofglass','elec_glass') else .85
    if name=='lamp':
        bsdf.inputs['Emission Color'].default_value=(*rgb,1)
        bsdf.inputs['Emission Strength'].default_value=.7
    materials[name]=mat
# Collect directly into per-building/material meshes, avoiding thousands of
# Blender objects and individual window draw calls. Original details stay editable.
batches=defaultdict(lambda: [[],[]])

def mesh(group,vertices,faces,mat):
    verts,polys=batches[(group,mat)];offset=len(verts)
    verts.extend((x,-z,h) for x,z,h in vertices)
    polys.extend(tuple(offset+i for i in reversed(face)) for face in faces)

def box(group,x,z,h,w,d,height,mat):
    a,b,c=w/2,d/2,height/2
    verts=[(x-a,z-b,h-c),(x+a,z-b,h-c),(x+a,z+b,h-c),(x-a,z+b,h-c),
           (x-a,z-b,h+c),(x+a,z-b,h+c),(x+a,z+b,h+c),(x-a,z+b,h+c)]
    mesh(group,verts,[(0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],mat)

def slab(group,points,h,mat):
    mesh(group,[(x,z,h) for x,z in points],[tuple(range(len(points)))],mat)

def rectangle(group,x,z,w,d,h,mat):
    slab(group,[(x-w/2,z-d/2),(x+w/2,z-d/2),(x+w/2,z+d/2),(x-w/2,z+d/2)],h,mat)

def stripe(group,a,b,w,h,mat):
    dx,dz=b[0]-a[0],b[1]-a[1];length=math.hypot(dx,dz)
    if length<1e-6:return
    ox,oz=-dz/length*w/2,dx/length*w/2
    slab(group,[(a[0]-ox,a[1]-oz),(b[0]-ox,b[1]-oz),(b[0]+ox,b[1]+oz),(a[0]+ox,a[1]+oz)],h,mat)

def loop(group,points,w,h,mat):
    for a,b in zip(points,points[1:]+points[:1]):stripe(group,a,b,w,h,mat)

def circle(group,x,z,r,w,h,mat,segments=64):
    verts=[(x+rr*math.cos(i*2*math.pi/segments),z+rr*math.sin(i*2*math.pi/segments),h)
           for rr in (r,r-w) for i in range(segments)]
    mesh(group,verts,[(i,(i+1)%segments,(i+1)%segments+segments,i+segments) for i in range(segments)],mat)

def dimensions(b):
    return ((b['x']+b['width']/2)/U,(b['y']+b['height']/2)/U,b['width']/U,b['height']/U)

def roof(group,x,z,w,d,h,mat):
    # Long buildings have their ridge along their long axis.
    a,b=w/2+.16,d/2+.16;rise=min(1.1,min(w,d)*.27)
    if d>w:
        verts=[(x-a,z-b,h),(x+a,z-b,h),(x+a,z+b,h),(x-a,z+b,h),(x,z-b,h+rise),(x,z+b,h+rise)]
        faces=[(0,4,5,3),(4,1,2,5),(0,1,4),(3,5,2)]
    else:
        verts=[(x-a,z-b,h),(x+a,z-b,h),(x+a,z+b,h),(x-a,z+b,h),(x-a,z,h+rise),(x+a,z,h+rise)]
        faces=[(0,1,5,4),(4,5,2,3),(0,4,3),(1,2,5)]
    mesh(group,verts,faces,mat)
    # Thin raised tile courses add relief without image textures.
    for side in (-1,1):
        for i in range(1,10):
            t=i/10
            if d>w:
                box(group,x+side*a*t,z,h+rise*(1-t)+.025,.023,d+.28,.026,mat)
            else:
                box(group,x,z+side*b*t,h+rise*(1-t)+.025,w+.28,.023,.026,mat)

# Selected ground only. Excluded central campus has neither a model nor a flat
# rectangular lawn falsely suggesting that its omitted buildings were rebuilt.
for patch in L['ground']:
    pts=[(p['x']/U,p['y']/U) for p in patch['points']]
    slab('District_Ground_surface',pts,-.035,'district_grass')
    n=len(pts)
    mesh('District_Ground_edge',[(x,z,h) for h in (-.42,-.035) for x,z in pts],
         [(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)],'soil')
for index,r in enumerate(L['roads']+L['paths']):
    coords=[(p['x']/U,p['y']/U) for p in r['points']]
    elevation=.025+index*.0011
    for segment,(a,b) in enumerate(zip(coords,coords[1:])):
        # Offset adjoining strips slightly to avoid coplanar flicker at bends.
        level=elevation+segment*.0005
        stripe('District_Landscape_curbs',a,b,r['width']/U+.34,level,'cream')
        stripe('District_Landscape_roads',a,b,r['width']/U,level+.009,
               'district_asphalt' if r['kind']=='road' else 'paving')
        if r['width']/U>3.1:
            length=math.dist(a,b)
            for i in range(int(length/2.6)):
                t=i*2.6/length;s=min(1,t+.8/length)
                stripe('District_Landscape_laneLines',
                  (a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t),
                  (a[0]+(b[0]-a[0])*s,a[1]+(b[1]-a[1])*s),.045,level+.02,'line')

# Sports field is a six-lane rectangular track with small corner radii, matching
# this selection; it is deliberately not the other map's semicircular stadium.
t=L['track'];tx,tz,tw,td=dimensions(t)
def rounded(inset):
    w,d=tw-2*inset,td-2*inset;r=max(.12,t['radius']/U-inset*.18)
    pts=[]
    for cx,cz,start in [(tx+w/2-r,tz+d/2-r,0),(tx-w/2+r,tz+d/2-r,90),
                        (tx-w/2+r,tz-d/2+r,180),(tx+w/2-r,tz-d/2+r,270)]:
        pts.extend((cx+r*math.cos(math.radians(start+i*90/12)),cz+r*math.sin(math.radians(start+i*90/12))) for i in range(13))
    return pts
slab('District_Sports_track',rounded(0),.065,'track')
for lane in range(t['lanes']+1):loop('District_Sports_trackLines',rounded(.10+lane*.32),.022,.075,'line')
slab('District_Sports_infield',rounded(2.15),.080,'turf')
p=t['pitch'];px,pz,pw,pd=dimensions(p)
for i in range(12):rectangle('District_Sports_pitch',px,pz-pd/2+(i+.5)*pd/12,pw,pd/12,.087,'turf' if i%2 else 'turf_alt')
x0,x1,z0,z1=px-pw/2,px+pw/2,pz-pd/2,pz+pd/2
loop('District_Sports_pitchLines',[(x0,z0),(x1,z0),(x1,z1),(x0,z1)],.045,.098,'line')
stripe('District_Sports_halfway',(x0,pz),(x1,pz),.045,.098,'line')
circle('District_Sports_center',px,pz,2.2,.04,.10,'line')
for sign in (-1,1):
    z=pz+sign*pd/2
    for depth,width in [(4.3,9.3),(1.7,4.8)]:
        loop('District_Sports_penalty',[(px-width/2,z),(px+width/2,z),(px+width/2,z-sign*depth),(px-width/2,z-sign*depth)],.04,.10,'line')
    for dx in (-1.35,1.35):box('District_Sports_goal',px+dx,z,1.1,.065,.07,2.2,'white')
    box('District_Sports_goal',px,z,2.2,2.77,.07,.07,'white')
    for j in range(10):stripe('District_Sports_goalNet',(px-1.35+j*.3,z),(px-1.35+j*.3,z+sign*.75),.016,.12,'frame')
for c in L['courts']:
    x,z,w,d=dimensions(c);left,right=x-w/2+.2,x+w/2-.2;top,bottom=z-d/2+.15,z+d/2-.15
    rectangle('District_Sports_courts',x,z,w,d,.071,'court')
    loop('District_Sports_courtLines',[(left,top),(right,top),(right,bottom),(left,bottom)],.024,.09,'line')
    stripe('District_Sports_courtLines',(x,top),(x,bottom),.024,.09,'line')
    circle('District_Sports_courtCircles',x,z,.57,.025,.092,'line',40)
    for sign in (-1,1):
        bx=x+sign*(w/2-.45)
        rectangle('District_Sports_courtKeys',bx-sign*.6,z,1.2,1.5,.085,'court_key')
        box('District_Sports_baskets',bx,z,1.2,.065,.065,2.4,'metal')
        box('District_Sports_baskets',bx-sign*.08,z,2.3,.05,.85,.48,'white')
        circle('District_Sports_hoops',bx-sign*.32,z,.18,.024,2.05,'terracotta',24)
        # Painted three-point arc, clipped to each end's half court.
        pts=[(bx-sign*1.8*math.cos(a),z+1.8*math.sin(a)) for a in [(-math.pi/2+i*math.pi/36) for i in range(37)]]
        for a,b in zip(pts,pts[1:]):stripe('District_Sports_arcs',a,b,.023,.094,'line')


def mechanical_laboratory(group,item):
    """Reference-specific low experiment hall and tall side wing, no generic facade."""
    for b in item['blocks']:
        x,z,w,d=dimensions(b);h=b['elevation'];hall=b['role']=='experiment-hall'
        box(group,x,z,h/2,w,d,h,'lab_brick')
        box(group,x,z,.11,w+.12,d+.12,.22,'gray')
        box(group,x,z,h+.055,w+.12,d+.12,.11,'lab_roof')
        for side in (-1,1):
            box(group,x+side*w/2,z,h+.11,.065,d+.12,.12,'lab_trim')
            box(group,x,z+side*d/2,h+.11,w+.12,.065,.12,'lab_trim')
        # Fine roof joints and staggered brick courses read at close range.
        for j in range(1,int(d/.72)):
            box(group,x,z-d/2+j*.72,h+.113,w,.014,.008,'lab_roof_seam')
        for j in range(1,int(w/.72)):
            box(group,x-w/2+j*.72,z,h+.114,.014,d,.008,'lab_roof_seam')
        for axis in (0,1):
            length=w if axis==0 else d
            for side in (-1,1):
                # Avoid decorating the joined wall between hall and wing.
                if axis==1 and side==(1 if hall else -1):continue
                def panel(offset,hh,ww,ht,mat,depth=.035):
                    xx=x+offset if axis==0 else x+side*(w/2+depth)
                    zz=z+side*(d/2+depth) if axis==0 else z+offset
                    box(group,xx,zz,hh,ww if axis==0 else .025,
                        .025 if axis==0 else ww,ht,mat)
                for course in range(1,int(h/.22)):
                    panel(0,course*.22,length-.10,.009,'lab_mortar',.006)
                for row in range(int(h/.44)):
                    cols=int(length/.9)
                    for col in range(cols):
                        off=-length/2+(col+.5)*length/cols
                        if row%2:off+=length/cols*.35
                        if abs(off)<length/2-.18:
                            panel(off,row*.44+.20,.009,.20,'lab_mortar',.006)
                if hall:
                    count=max(4,round(length/.95))
                    # Clerestory above a horizontal concrete lintel, taller bays below.
                    panel(0,3.67,length,.15,'lab_trim',.065)
                    for j in range(count):
                        off=-length/2+(j+.5)*length/count
                        panel(off,4.55,.32,.72,'lab_trim',.033)
                        panel(off,4.55,.24,.62,'lab_glass',.054)
                    bays=4 if axis==0 else 8
                    for j in range(bays):
                        off=-length/2+(j+.5)*length/bays
                        # Paired entrance/loading doors on south short facade.
                        door=axis==0 and side==1
                        panel(off,1.40 if door else 2.00,
                              1.05 if door else .65,2.45 if door else 1.60,
                              'lab_door' if door else 'lab_glass',.052)
                        if door:
                            panel(off,2.80,1.34,.14,'lab_trim',.20)
                            panel(off,1.4,.027,2.4,'metal',.075)
                        else:
                            panel(off,2.00,.035,1.60,'lab_trim',.080)
                        panel(off-length/bays*.40,1.85,.16,3.35,'lab_brick_light',.045)
                else:
                    floors=b['floors'];cols=max(2,round(length/1.4))
                    for floor in range(floors):
                        for j in range(cols):
                            off=-length/2+(j+.5)*length/cols
                            # Three full-height glass strips mark the wing end.
                            if axis==0 and side==1:continue
                            hh=(floor+.55)*h/floors
                            panel(off,hh,.48,.78,'lab_trim',.035)
                            panel(off,hh,.36,.68,'lab_glass',.055)
                            panel(off,hh,.028,.68,'lab_trim',.077)
                            if (j+floor)%2==0:
                                panel(off,hh-.48,.64,.07,'lab_trim',.16)
                    if axis==0 and side==1:
                        for j in range(3):
                            off=-w/2+(j+1)*w/4
                            panel(off,h*.49,.26,h*.83,'lab_trim',.035)
                            panel(off,h*.49,.17,h*.81,'lab_glass',.055)
                            for floor in range(1,floors):
                                panel(off,floor*h/floors,.22,.045,'lab_trim',.08)
                    if axis==1:
                        panel(length*.23,.92,.82,1.78,'lab_door',.055)
                        panel(length*.23,1.91,1.1,.09,'lab_trim',.15)
        if hall:
            # Raised square glass pyramid caps, rather than rooftop equipment boxes.
            nx,nz=item['details']['skylightColumns'],item['details']['skylightRows']
            for ix in range(nx):
                for iz in range(nz):
                    xx=x-w*.35+ix*w*.70/(nx-1)
                    zz=z-d*.40+iz*d*.80/(nz-1)
                    size=.58
                    box(group,xx,zz,h+.21,size+.12,size+.12,.18,'lab_brick_light')
                    box(group,xx,zz,h+.32,size+.18,size+.18,.06,'lab_trim')
                    a=size/2;base=h+.36;peak=base+.20
                    mesh(group,[(xx-a,zz-a,base),(xx+a,zz-a,base),
                                (xx+a,zz+a,base),(xx-a,zz+a,base),(xx,zz,peak)],
                               [(0,1,4),(1,2,4),(2,3,4),(3,0,4)],'lab_glass')


def yifu_teaching(group,item):
    """Two linked teaching ranges: dense brick fenestration, glazed ends and atrium."""
    south=item['details']['part']=='south'
    main=next(b for b in item['blocks'] if b['role']=='teaching-range')
    x,z,w,d=dimensions(main);h=main['elevation'];floors=main['floors'];base=1.75
    # Podium stays within the collision footprint, including the recessed end glazing.
    box(group,x,z,base/2,w,d,base,'yifu_brick')
    if south:
        box(group,x,z-.22,(h+base)/2,w,d-.44,h-base,'yifu_brick')
    else:
        # Two setbacks remain visible in both the upper mass and roof outline.
        box(group,x,z+.85,(h+base)/2,w,d-1.7,h-base,'yifu_brick')
        box(group,x-.275,z-d/2+1.275,(h+base)/2,w-.55,.85,h-base,'yifu_brick')
        box(group,x-.55,z-d/2+.425,(h+base)/2,w-1.1,.85,h-base,'yifu_brick')
    outline=[(x-w/2,z-d/2)]
    if south:
        outline += [(x+w/2,z-d/2)]
    else:
        outline += [(x+w/2-1.1,z-d/2),(x+w/2-1.1,z-d/2+.85),
                    (x+w/2-.55,z-d/2+.85),(x+w/2-.55,z-d/2+1.7),
                    (x+w/2,z-d/2+1.7)]
    outline += [(x+w/2,z+d/2),(x-w/2,z+d/2)]
    slab(group,outline,h+.12,'yifu_roof')
    for a,b in zip(outline,outline[1:]+outline[:1]):
        dx,dz=abs(b[0]-a[0]),abs(b[1]-a[1])
        box(group,(a[0]+b[0])/2,(a[1]+b[1])/2,h+.18,
            dx+.08 if dx else .08,dz+.08 if dz else .08,.28,'yifu_brick')
    # Shallow roof pavers and one restrained service core, as visible in the reference.
    for j in range(1,int(d/.85)):
        inset=1.1 if not south and j*.85<1.7 else 0
        box(group,x-inset/2,z-d/2+j*.85,h+.124,w-.15-inset,.010,.006,'yifu_frame')
    for j in range(1,int(w/.85)):
        inset=1.7 if not south and j*.85>w-1.1 else 0
        box(group,x-w/2+j*.85,z+inset/2,h+.124,.010,d-.15-inset,.006,'yifu_frame')
    box(group,x-.6,z+(-d*.13 if south else d*.30),h+.45,1.65,2.0,.75,'yifu_roof')
    # Both long sides use small recessed paired windows without generic white floor bands.
    cols=20 if south else 21
    for side in (-1,1):
        xx=x+side*(w/2+.02)
        for floor in range(floors):
            hh=(floor+.55)*h/floors
            for j in range(cols):
                zz=z-d/2+(j+.5)*d/cols
                box(group,xx,zz,hh,.025,.57,.86,'yifu_reveal')
                box(group,xx+side*.014,zz,hh,.020,.50,.80,'yifu_frame')
                box(group,xx+side*.032,zz,hh,.028,.42,.72,'yifu_glass')
                box(group,xx+side*.041,zz,hh,.02,.027,.74,'yifu_frame')
                box(group,xx+side*.044,zz,hh,.02,.44,.024,'yifu_frame')
            # Narrow darker belt at the base of the upper teaching floors.
            if floor==1:
                box(group,xx+side*.025,z,hh+.66,.025,d-.15,.13,'yifu_reveal')
        # Shallow horizontal recess in the lower facade and a small glazed entry.
        box(group,xx+side*.025,z-d*.12,base+.42,.025,d*.40,.22,'yifu_glass_dark')
        box(group,xx+side*.032,z-d*.12,base+.28,.025,d*.42,.06,'yifu_stone')
        if south:
            for j in range(5):
                zz=z+d*.28+j*.65
                box(group,xx+side*.026,zz,.9,.025,.27,1.28,'yifu_reveal')
    # Exposed end elevations: a tall glazed stair/lobby, subdivided by floor spandrels.
    end=z+d/2-.28 if south else z-d/2+.09
    outward=1 if south else -1
    glass_width=w*.66 if south else w*.28
    glass_x=x if south else x+w*.27
    if not south:
        glass_width=1.05;glass_x=x+w/2-.55;end=z-d/2+.12
        box(group,glass_x,z-d/2+.84,(h+base)/2,1.05,1.52,h-base,'yifu_glass')
    box(group,glass_x,end,base+(h-base)*.48,glass_width,.065,(h-base)*.91,'yifu_glass')
    for j in range(8 if south else 4):
        xx=glass_x-glass_width/2+(j+.5)*glass_width/(8 if south else 4)
        box(group,xx,end+outward*.05,(h+base)/2,.035,.045,h-base,'yifu_frame')
    for floor in range(1,floors):
        hh=floor*h/floors
        box(group,glass_x,end+outward*.08,hh,glass_width+.08,.10,.08,'yifu_frame')
    if south:
        # Vertical louver screen and thin projecting landings on the southern end.
        for j in range(13):
            box(group,x+.6+j*.055,end+outward*.13,(h+base)/2,.022,.07,h-base,'yifu_glass_dark')
        for floor in range(1,floors):
            box(group,x-w*.19,end+outward*.12,floor*h/floors,w*.35,.18,.09,'yifu_stone')
        box(group,x,end+.05,.82,w*.80,.09,1.55,'yifu_glass')
        for j in range(9):
            box(group,x-w*.36+j*w*.09,end+.12,.82,.045,.035,1.55,'yifu_frame')
        # Three entrance steps fit entirely inside the podium footprint.
        for j in range(3):
            box(group,x,z+d/2-.08-j*.10,.055+j*.035,w*.83,.20,.08,'yifu_stone')
    else:
        # Continue the blue corner glazing onto the east return, inside the envelope.
        box(group,x+w/2-.05,z-d/2+.84,(h+base)/2,.06,1.4,h-base-.15,'yifu_glass')
        for j in range(5):
            box(group,x+w/2-.01,z-d/2+.2+j*.28,(h+base)/2,.025,.025,h-base,'yifu_frame')
        for floor in range(1,floors):
            box(group,x+w/2-.01,z-d/2+.84,floor*h/floors,.025,1.4,.04,'yifu_frame')
    if not south:return
    atrium=next(b for b in item['blocks'] if b['role']=='glass-atrium')
    ax,az,aw,ad=dimensions(atrium);ah=atrium['elevation']
    box(group,ax,az,.10,aw,ad,.20,'yifu_stone')
    # Opaque tinted panels allow the hall to read clearly with the existing renderer.
    for side in (-1,1):
        box(group,ax+side*(aw/2-.04),az,ah/2,.07,ad,ah,'yifu_glass')
        for j in range(7):
            box(group,ax+side*aw/2,az-ad/2+j*ad/6,ah/2,.045,.035,ah,'yifu_frame')
        for j in range(1,12):
            box(group,ax+side*aw/2,az,j*ah/12,.045,ad,.035,'yifu_frame')
    box(group,ax,az,ah+.06,aw,ad,.12,'yifu_roof')
    # White open pergola: free space below every beam, no solid substitute roof.
    top=h+1.28
    for side in (-1,1):
        for endsign in (-1,1):
            box(group,ax+side*(aw/2-.10),az+endsign*(ad/2-.10),
                (ah+top)/2,.11,.11,top-ah,'yifu_pergola')
        box(group,ax+side*(aw/2-.10),az,top,.13,ad,.13,'yifu_pergola')
        box(group,ax,az+side*(ad/2-.1),top,aw,.13,.13,'yifu_pergola')
    for j in range(15):
        box(group,ax-aw/2+.12+j*(aw-.24)/14,az,top+.03,.07,ad-.14,.10,'yifu_pergola')
    for j in range(4):
        box(group,ax,az-ad/2+.12+j*(ad-.24)/3,top-.035,aw-.1,.055,.07,'yifu_pergola')
    # Glazed entrance canopy sits in the forecourt recess, clear of the side road.
    porch=next(b for b in item['blocks'] if b['role']=='entrance-porch')
    px,pz,pw,pd=dimensions(porch);ph=porch['elevation']
    box(group,px,pz,.06,pw,pd,.12,'yifu_stone')
    box(group,px,pz,ph,pw,pd,.09,'yifu_glass')
    for side in (-1,1):
        box(group,px,pz+side*pd/2,ph+.03,pw,.08,.09,'yifu_pergola')
        box(group,px+pw/2-.06,pz+side*(pd/2-.06),ph/2,.08,.08,ph,'yifu_pergola')
    box(group,px+pw/2-.03,pz,.55,.04,pd,1.0,'yifu_glass')

def mechanical_engineering(group,item):
    blocks={b['role']:b for b in item['blocks']}
    cx,cz,cw,cd=dimensions(item['forecourt'])
    rectangle(group,cx,cz,cw,cd,.018,'paving')
    for i in range(1,19):
        stripe(group,(cx-cw/2,cz-cd/2+i),(cx+cw/2,cz-cd/2+i),.025,.020,'eng_dark')
    def facade(b,main=False):
        x,z,w,d=dimensions(b);h=b['elevation'];floors=b['floors']
        box(group,x,z,.13,w+.1,d+.1,.26,'eng_dark')
        # White vertical piers frame paired cyan windows on the long teaching wing.
        for axis in (0,1):
            length=w if axis==0 else d
            cols=max(2,round(length/(2.3 if main and axis==1 else .95)))
            for side in (-1,1):
                def panel(offset,hh,ww,ht,mat,depth=.035):
                    if main:
                        if axis==1 and ww==length and hh>h-1.5:
                            ww-=3.8;offset=-1.9
                        lower=(axis==0 and side==1) or (axis==1 and offset>d/2-3.8)
                        top=h-1.5 if lower else h
                        if hh-ht/2>=top:return
                        if hh+ht/2>top:
                            bottom=hh-ht/2;ht=top-bottom;hh=(top+bottom)/2
                    box(group,x+offset if axis==0 else x+side*(w/2+depth),
                        z+side*(d/2+depth) if axis==0 else z+offset,hh,
                        ww if axis==0 else .035,.035 if axis==0 else ww,ht,mat)
                for floor in range(floors):
                    hh=(floor+.56)*h/floors
                    for col in range(cols):
                        off=-length/2+(col+.5)*length/cols
                        ww=min(1.18 if main and axis==1 else .49,length/cols*.72)
                        if main and axis==1:
                            if floor in (2,5,8):
                                panel(off,hh+.16,length/cols-.22,.30,'eng_glass')
                            for pair in (-1,1):
                                panel(off+pair*.39,hh-.08,.46,.58,'eng_glass',.055)
                                panel(off+pair*.39,hh-.39,.50,.065,'eng_trim',.07)
                        else:
                            panel(off,hh,ww,.66,'eng_glass')
                            panel(off,hh,.025,.66,'eng_trim',.06)
                    if main and axis==1 and floor in (2,5,8):
                        panel(0,(floor+1)*h/floors-.13,length,.07,'eng_trim',.05)
                if main and axis==1:
                    for col in range(cols+1):
                        panel(-length/2+col*length/cols,h/2,.115,h+.1,'eng_trim',.075)
        # Thin coping remains inside the established plot margin.
        for side in (-1,1):
            box(group,x+side*(w/2-.045),z-(1.9 if main else 0),h+.11,
                .09,d-(3.8 if main else 0),.23,'eng_trim')
            endh=h-1.5 if main and side==1 else h
            box(group,x,z+side*(d/2-.045),endh+.11,w,.09,.23,'eng_trim')
    main=blocks['engineering-main'];x,z,w,d=dimensions(main);h=main['elevation']
    # Lower southern roof terrace, with a slatted pergola set below the glazed ridge.
    terrace=3.8
    box(group,x,z-terrace/2,h/2,w,d-terrace,h,'eng_brick')
    box(group,x,z+d/2-terrace/2,(h-1.5)/2,w,terrace,h-1.5,'eng_brick')
    facade(main,True)
    box(group,x-.95,z-.9,h+.32,1.25,d-5.6,.64,'eng_roof')
    # A real sloping glass plane and raised mullions, rather than a flat roof decal.
    xa,xb=x-.23,x+w/2-.10;za,zb=z-d/2+.18,z+d/2-terrace-.16
    high,low=h+1.35,h+.08
    mesh(group,[(xa,za,high),(xb,za,low),(xb,zb,low),(xa,zb,high)],[(0,1,2,3)],'eng_roofglass')
    def beam(a,b,width,mat='eng_trim'):
        direction=Vector(b)-Vector(a);direction.normalize()
        side=direction.cross(Vector((0,0,1)))
        if side.length<.01:side=Vector((1,0,0))
        side.normalize();up=direction.cross(side).normalized()
        vertices=[tuple(Vector(p)+side*i*width/2+up*j*width/2)
                  for p in (a,b) for i,j in [(-1,-1),(1,-1),(1,1),(-1,1)]]
        mesh(group,vertices,[(0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],mat)
    for i in range(5):
        t=i/4;xx=xa+(xb-xa)*t;hh=high+(low-high)*t+.035
        beam((xx,za,hh),(xx,zb,hh),.045)
    for i in range(20):
        zz=za+(zb-za)*i/19
        beam((xa,zz,high+.035),(xb,zz,low+.035),.045)
    tz=z+d/2-terrace/2
    box(group,x,tz,h-1.44,w-.2,terrace-.1,.12,'eng_roof')
    for side in (-1,1):
        box(group,x+side*(w/2-.16),tz,h-.72,.10,terrace-.3,1.3,'eng_trim')
    for i in range(14):
        box(group,x,tz-terrace/2+.25+i*(terrace-.5)/13,h-.09,w-.3,.055,.08,'eng_trim')
    box(group,x-1.0,z-1,h+1.08,1.1,2.4,1.5,'eng_roof')
    # End-wall stacked sunshades/balconies stay within the plot footprint.
    for floor in range(1,10):
        hh=floor*h/11
        box(group,x+.6,z+d/2+.09,hh,.65,.17,.14,'eng_trim')
    back=blocks['engineering-return'];bx,bz,bw,bd=dimensions(back);bh=back['elevation']
    box(group,bx,bz,bh/2,bw,bd,bh,'eng_brick');facade(back)
    box(group,bx,bz,bh+.04,bw-.18,bd-.18,.12,'eng_roof')
    box(group,bx-2.6,bz,bh+1.25,3.3,bd-.3,2.5,'eng_brick')
    box(group,bx-2.6,bz,bh+2.53,3.3,bd-.3,.08,'eng_roof')
    # Glazed stair tower projects into the courtyard; its footprint is a collider.
    stair=blocks['glass-stair'];sx,sz,sw,sd=dimensions(stair);sh=stair['elevation']
    box(group,sx,sz,sh/2,sw,sd,sh,'eng_glass')
    for i in range(21):
        box(group,sx,sz+sd/2+.025,(i+.5)*sh/21,sw+.06,.055,.045,'eng_trim')
    for i in range(5):
        box(group,sx-sw/2+i*sw/4,sz+sd/2+.035,sh/2,.035,.055,sh,'eng_trim')
    for side in (-1,1):
        for i in range(11):
            box(group,sx+side*(sw/2+.02),sz,i*sh/10,.05,sd,.045,'eng_trim')
        for i in range(4):
            box(group,sx+side*(sw/2+.025),sz-sd/2+i*sd/3,sh/2,.055,.035,sh,'eng_trim')
    box(group,sx,sz,sh+.11,sw+.1,sd+.1,.22,'eng_trim')
    # Small eaves next to the stair tower echo the repeated end-wall balconies.
    for i in range(1,10):
        box(group,bx+bw/2-.35,bz+bd/2+.12,i*bh/10,.6,.25,.15,'eng_trim')
    pavilion=blocks['entrance-pavilion'];px,pz,pw,pd=dimensions(pavilion);ph=pavilion['elevation']
    box(group,px,pz,ph/2,pw,pd,ph,'eng_brick')
    box(group,px,pz,.12,pw+.1,pd+.1,.24,'eng_dark')
    for axis in (0,1):
        length=pw if axis==0 else pd
        for side in (-1,1):
            for i in range(5):
                off=-length/2+(i+.5)*length/5
                box(group,px+off if axis==0 else px+side*(pw/2+.03),
                    pz+side*(pd/2+.03) if axis==0 else pz+off,1.7,
                    .62 if axis==0 else .05,.05 if axis==0 else .62,1.65,'eng_glass')
            for off in (-length/2+.12,0,length/2-.12):
                box(group,px+off if axis==0 else px+side*(pw/2+.04),
                    pz+side*(pd/2+.04) if axis==0 else pz+off,ph/2,
                    .18 if axis==0 else .12,.12 if axis==0 else .18,ph,'eng_trim')
    box(group,px,pz,ph-.55,pw+.15,pd+.15,.24,'eng_trim')
    # Four distinct hip faces with standing seams converge on a short ridge.
    ex,ez=pw/2+.10,pd/2+.10;rise=1.85;ridge=.5
    verts=[(px-ex,pz-ez,ph),(px+ex,pz-ez,ph),(px+ex,pz+ez,ph),(px-ex,pz+ez,ph),
           (px-ridge,pz,ph+rise),(px+ridge,pz,ph+rise)]
    mesh(group,verts,[(0,1,5,4),(1,2,5),(2,3,4,5),(3,0,4)],'eng_roof')
    for sign in (-1,1):
        for i in range(1,17):
            q=(i/17*2-1)
            beam((px+q*ex,pz+sign*ez,ph+.025),(px+q*ridge,pz,ph+rise+.025),.035)
    for a,b in [(0,4),(1,5),(2,5),(3,4),(4,5)]:beam(verts[a],verts[b],.07)
    link=blocks['entrance-link'];lx,lz,lw,ld=dimensions(link)
    box(group,lx,lz,link['elevation'],lw,ld,.10,'eng_glass')

def electrical_engineering(group,item):
    # Per-building material batches retain hundreds of recessed windows in five meshes.
    for b in item['blocks']:
        x,z,w,d=dimensions(b);h=b['elevation'];role=b['role']
        if role=='yifu-connection':
            box(group,x,z,h/2,w,d,h,'elec_wall')
            box(group,x,z,h+.05,w,d,.10,'elec_roof')
            for side in (-1,1):
                box(group,x,z+side*(d/2-.05),h+.17,w,.10,.24,'elec_wall')
                for floor in range(b['floors']):
                    hh=.95+floor*(h-1.4)/b['floors']
                    for col in range(10):
                        xx=x-w/2+(col+.5)*w/10
                        box(group,xx,z+side*(d/2+.025),hh,.43,.05,.65,'elec_dark')
                        box(group,xx,z+side*(d/2+.058),hh+.02,.35,.025,.53,'elec_glass')
                        box(group,xx,z+side*(d/2+.085),hh-.35,.54,.16,.09,'elec_wall')
            continue
        box(group,x,z,h/2,w,d,h,'elec_wall')
        box(group,x,z,.12,w+.08,d+.08,.24,'elec_dark')
        box(group,x,z,h+.035,w-.14,d-.14,.07,'elec_roof')
        for side in (-1,1):
            box(group,x+side*(w/2-.05),z,h+.16,.10,d,.26,'elec_trim')
            # Repeated pale window reveals and shallow sills give the slab its rhythm.
            columns=max(3,round(d/.73))
            for floor in range(8):
                hh=.88+floor*(h-1.4)/8
                box(group,x+side*(w/2+.025),z,hh-.34,.07,d-.22,.075,'elec_trim')
                for col in range(columns):
                    zz=z-d/2+(col+.5)*d/columns;ww=min(.48,d/columns-.17)
                    box(group,x+side*(w/2+.028),zz,hh,.06,ww,.55,'elec_dark')
                    box(group,x+side*(w/2+.064),zz,hh+.015,.027,ww-.055,.47,'elec_glass')
                    box(group,x+side*(w/2+.085),zz,hh-.29,.17,ww+.08,.075,'elec_trim')
                    box(group,x+side*(w/2+.082),zz,hh+.025,.04,.026,.48,'elec_trim')
        # Only expose exterior end walls, keeping the abutting end joints clean.
        if role!='electrical-range':
            side=1 if role=='electrical-south-end' else -1
            zz=z+side*d/2
            box(group,x,z+side*(d/2-.05),h+.16,w,.10,.26,'elec_trim')
            for xx in (x-w/2+.48,x+w/2-.48):
                box(group,xx,zz+side*.035,h/2,.25,.07,h-.35,'elec_trim')
            for floor in range(8):
                hh=.88+floor*(h-1.4)/8
                for xx in (x-w/2+.95,x+w/2-.95):
                    box(group,xx,zz+side*.055,hh,.40,.06,.63,'elec_glass')
                    box(group,xx,zz+side*.085,hh-.34,.50,.15,.07,'elec_trim')
            # Roof boxes rise from the end cap rather than floating above the joint.
            bx=x+(.65 if side==-1 else -.65);bz=z-side*.16
            box(group,bx,bz,h+.53,2.4,1.7,1.06,'elec_wall')
            box(group,bx,bz,h+1.08,2.48,1.78,.08,'elec_roof')
            for i in range(5):
                box(group,bx+.65,bz+side*.86,h+.28+i*.09,.58,.035,.035,'elec_dark')
    # Recessed west-side entry and low steps lie within the model's open side strip.
    main=item['blocks'][0];x,z,w,d=dimensions(main)
    box(group,x-w/2-.04,z+2.1,.84,.06,1.05,1.42,'elec_glass')
    box(group,x-w/2-.32,z+2.1,1.72,.7,1.4,.10,'elec_trim')
    for i in range(3):
        box(group,x-w/2-.16-i*.14,z+2.1,.055*(3-i),.28,1.3,.11*(3-i),'elec_trim')

for item in L['buildings']:
    prefix='District_'+item['id'].replace('-','')
    style=item['style']
    if style=='electrical-engineering':
        electrical_engineering(prefix,item)
        continue
    if style=='mechanical-engineering':
        mechanical_engineering(prefix,item)
        continue
    if style=='yifu-teaching':
        yifu_teaching(prefix,item)
        continue
    if style=='mechanical-lab':
        mechanical_laboratory(prefix,item)
        continue
    wall={'brick':'brick','brick-gable':'brick','terracotta':'red','colonnade':'white',
          'white-bands':'white','yellow-grid':'yellow','library':'yellow','red-grid':'red',
          'red-white':'red','red-lab':'red','service':'white','blue-hall':'blue','white-grid':'white'}[style]
    for index,b in enumerate(item['blocks']):
        x,z,w,d=dimensions(b);h=b['elevation'];floors=b['floors']
        box(prefix,x,z,h/2,w,d,h,wall)
        box(prefix,x,z,.15,w+.12,d+.12,.3,'gray')
        pitched=style in ('terracotta','colonnade') or (style=='brick-gable' and b['role']=='west-wing')
        if pitched:roof(prefix,x,z,w,d,h,'terracotta')
        else:
            box(prefix,x,z,h+.075,w+.16,d+.16,.15,'darkroof' if style.startswith('brick') else 'gray')
            # Copings visibly define the roof edge and distinct building silhouettes.
            for side in (-1,1):
                box(prefix,x+side*w/2,z,h+.20,.10,d+.16,.24,'cream')
                box(prefix,x,z+side*d/2,h+.20,w+.16,.10,.24,'cream')
        if style=='blue-hall':
            # Large pale blue hall: ribbed metal walls and a shallow roof ridge.
            roof(prefix,x,z,w,d,h+.15,'blue')
            for axis in (0,1):
                length=d if axis==0 else w
                for side in (-1,1):
                    for j in range(int(length/.5)+1):
                        value=-length/2+j*.5
                        box(prefix,x+side*(w/2+.025) if axis==0 else x+value,
                            z+value if axis==0 else z+side*(d/2+.025),h/2,
                            .035 if axis==0 else .045,.045 if axis==0 else .035,h-.1,'frame')
            continue
        # Pane surfaces and frame strips provide true relief with a bounded mesh
        # count. Both long and short facades are detailed, including hidden sides.
        for axis in (0,1):
            length=w if axis==0 else d
            cols=max(2,round(length/(1.05 if style!='library' else .92)))
            for side in (-1,1):
                def panel(offset,hh,ww,ht,mat,depth=.028):
                    xx=x+offset if axis==0 else x+side*(w/2+depth)
                    zz=z+side*(d/2+depth) if axis==0 else z+offset
                    box(prefix,xx,zz,hh,ww if axis==0 else .035,.035 if axis==0 else ww,ht,mat)
                for floor in range(floors):
                    hh=(floor+.58)*h/floors
                    if style in ('white-bands','library'):
                        panel(0,hh,length-.32,.58,'blueglass')
                    else:
                        for col in range(cols):
                            offset=-length/2+(col+.5)*length/cols
                            ww=min(.65,length/cols*.69)
                            panel(offset,hh,ww+.12,.87,'cream',.032)
                            panel(offset,hh,ww,.73,'glass',.060)
                            panel(offset,hh,.035,.74,'frame',.083)
                    panel(0,(floor+1)*h/floors-.08,length,.075,
                          'white' if style in ('red-white','white-bands') else 'cream',.045)
                if style in ('library','white-bands','red-white'):
                    for col in range(cols+1):
                        panel(-length/2+col*length/cols,h/2,.12 if style=='red-white' else .05,h-.15,'cream',.074)
        if style=='colonnade':
            # White pilasters and blue recessed glazing below long terracotta roofs.
            for side in (-1,1):
                for j in range(max(3,round(d/.95))+1):
                    zz=z-d/2+j*d/max(3,round(d/.95))
                    box(prefix,x+side*(w/2+.13),zz,1.25,.20,.18,2.5,'white')
        if not pitched:
            if style=='red-lab':
                for ix in range(5):
                    for iz in range(6):
                        box(prefix,x-w*.36+ix*w*.18,z-d*.38+iz*d*.15,h+.34,.4,.48,.35,'metal')
                        box(prefix,x-w*.36+ix*w*.18,z-d*.38+iz*d*.15,h+.54,.45,.53,.06,'glass')
            else:
                for sign in (-1,1):
                    box(prefix,x+sign*w*.26,z,h+.55,max(.6,w*.14),max(.65,d*.14),.7,'cream')
                    box(prefix,x+sign*w*.26,z,h+.94,max(.7,w*.15),max(.7,d*.15),.10,'gray')
        # Recessed blue doorway and a thin canopy do not enlarge the collision box.
        if b['role'] in ('range','main'):
            box(prefix,x-w/2-.04,z,.92,.035,1.15,1.84,'glass')
            box(prefix,x-w/2-.20,z,2.02,.50,1.5,.10,'metal')
            for j in range(3):box(prefix,x-w/2-.15-j*.12,z,.12-j*.025,.25,1.7,.1,'paving')
    if item['shape'] in ('court','u'):
        x,z=item['center']['x']/U,item['center']['y']/U
        rectangle('District_Landscape_courtyard',x,z,4.5,6,.015,'lawn')
        for side in (-1,1):box('District_Landscape_planters',x+side*1.95,z+2,.15,.45,1.5,.30,'cream')

# Benches and lamp columns are low-detail street furniture, separate from walls.
for i,lamp in enumerate(L['lamps']):
    x,z=lamp['x']/U,lamp['y']/U
    box('District_Landscape_lamps',x-.9,z,1.8,.065,.065,3.6,'metal')
    box('District_Landscape_lamps',x-.65,z,3.6,.55,.08,.06,'metal')
    box('District_Landscape_lamps',x-.42,z,3.53,.32,.22,.10,'lamp')
for i,t in enumerate(L['trees']):
    x,z=t['x']/U,t['y']/U
    if i%5==0:
        box('District_Landscape_benches',x+.6,z,.45,.42,1.15,.12,'brick')
        for sign in (-1,1):box('District_Landscape_benches',x+.6,z+sign*.45,.23,.30,.08,.40,'metal')

objects=[]
for (group,mat),(verts,faces) in batches.items():
    data=bpy.data.meshes.new(group+'_'+mat)
    data.from_pydata(verts,[],faces);data.materials.append(materials[mat]);data.update()
    obj=bpy.data.objects.new(group+'_'+mat,data);bpy.context.collection.objects.link(obj)
    obj['reconstructedFrom']=('reference/yifu-electrical-connection-redbrick.png' if group=='District_sportsredcourt' else
                              'reference/mechanical-engineering-labelled.png' if group=='District_sportstallcourt' else
                              'reference/mechanical-lab-facade.png'
                              if group=='District_sportsfrontlab' else
                              'reference/yifu-teaching-labelled.png' if group in
                              ('District_sportsredsouth','District_sportsrednorth') else
                              'reference/selected-region.png')
    objects.append(obj)
# Save source and export only scene geometry, with no lights/cameras/textures needed.
bpy.ops.wm.save_as_mainfile(filepath=str(SOURCE/'teaching-sports.blend'))
bpy.ops.object.select_all(action='DESELECT')
for obj in objects:obj.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(OUT/'teaching-sports.glb'),export_format='GLB',
                         use_selection=True,export_yup=True,export_apply=True)
triangles=0
for obj in objects:
    obj.data.calc_loop_triangles();triangles+=len(obj.data.loop_triangles)
report={'buildings':len(L['buildings']),'courts':len(L['courts']),'lanes':L['track']['lanes'],
        'meshes':len(objects),'triangles':triangles,'bytes':(OUT/'teaching-sports.glb').stat().st_size,
        'externalDependencies':[],'generator':'scripts/build_teaching_sports.py'}
(OUT/'asset-report.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf-8')
print(json.dumps(report))

if any(flag in sys.argv for flag in ('--render','--engineering-render','--electrical-render','--connection-render')):
    # Source previews render the same geometry; runtime trees are added here as
    # render-only low-poly crowns and excluded from the shipping GLB.
    for t in L['trees']:
        x,z=t['x']/U,t['y']/U
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1,radius=.85,location=(x,-z,2.1))
        obj=bpy.context.object;obj.scale=(1,1,1.35);obj.data.materials.append(materials['lawn'])
    scene=bpy.context.scene;scene.render.engine='CYCLES';scene.cycles.samples=24
    scene.render.threads_mode='FIXED';scene.render.threads=4
    scene.render.resolution_x=1600;scene.render.resolution_y=720;scene.render.resolution_percentage=100
    scene.world.color=(.30,.34,.40)
    bpy.ops.object.light_add(type='SUN',location=(15,-10,65))
    sun=bpy.context.object;sun.data.energy=2.0;sun.data.angle=.12;sun.rotation_euler=(.40,-.5,-.6)
    bpy.ops.object.light_add(type='AREA',location=(90,-70,90))
    fill=bpy.context.object;fill.data.energy=2600;fill.data.shape='DISK';fill.data.size=90
    bpy.ops.object.camera_add();cam=bpy.context.object;cam.data.type='ORTHO';scene.camera=cam
    def render(name,target,yaw,pitch,scale):
        target=Vector((target[0],-target[1],target[2]));ya=math.radians(yaw);pa=math.radians(pitch)
        cam.location=target+Vector((math.sin(ya)*math.cos(pa),-math.cos(ya)*math.cos(pa),math.sin(pa)))*200
        cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler()
        cam.data.ortho_scale=scale;scene.render.filepath=str(ART/name)
        bpy.ops.render.render(write_still=True)
    if '--electrical-render' in sys.argv or '--connection-render' in sys.argv:
        scene.render.resolution_x=1200;scene.render.resolution_y=900
        fill.location=(108,-90,45);fill.data.energy=13000;fill.data.size=35
        fill.rotation_euler=(Vector((90,-67,5))-fill.location).to_track_quat('-Z','Y').to_euler()
        image_prefix='redbrick-connection' if '--connection-render' in sys.argv else 'electrical-engineering'
        render(image_prefix+'-closeup.png',(88,65,5.6),45,35.264,40)
        for obj in objects:
            if obj.name.startswith('District_') and not obj.name.startswith((
                'District_sportsredcourt_', 'District_Ground_', 'District_Road_',
                'District_Sports_', 'District_Landscape_')):
                obj.hide_render=True
        render(image_prefix+'-detail.png',(88,65,5.6),45,35.264,40)
        sys.exit(0)
    if '--engineering-render' in sys.argv:
        scene.render.resolution_x=1440;scene.render.resolution_y=1080
        fill.location=(115,-75,50);fill.data.energy=16000;fill.data.size=40
        fill.rotation_euler=(Vector((95,-44,8))-fill.location).to_track_quat('-Z','Y').to_euler()
        render('mechanical-engineering-closeup.png',(95,43,8),45,35.264,47)
        for obj in objects:
            if obj.name.startswith('District_') and not obj.name.startswith((
                'District_sportstallcourt_', 'District_Ground_', 'District_Road_',
                'District_Sports_', 'District_Landscape_')):
                obj.hide_render=True
        render('mechanical-engineering-detail.png',(95,43,8),45,35.264,47)
        sys.exit(0)
    ov=L['overview'];target=(ov['target']['x']/U,ov['target']['y']/U,3)
    render('model-overview.png',target,45,35.264,218)
    render('model-west.png',(22,118,4),45,40,110)
    render('model-sports.png',(88,47,5),45,40,130)
    lab=next(b for b in L['buildings'] if b['id']=='sports-front-lab')
    center=lab['center']
    scene.render.resolution_x=1440;scene.render.resolution_y=1080
    render('mechanical-lab-closeup.png',(center['x']/U,center['y']/U,3.3),45,35.264,38)

    render('yifu-teaching-closeup.png',(76.7,56,5.5),45,35.264,51)
    # Additional inspection render only: expose atrium and forecourt hidden by neighbours.
    for obj in objects:
        if obj.name.startswith('District_') and not obj.name.startswith((
            'District_sportsredsouth_', 'District_sportsrednorth_',
            'District_Ground_', 'District_Road_', 'District_Sports_', 'District_Landscape_')):
            obj.hide_render=True
    render('yifu-teaching-detail.png',(76.7,56,5.5),45,35.264,51)
