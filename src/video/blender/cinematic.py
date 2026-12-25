"""Procedural stylized character preview. Run from repository root with Blender.
Optional -- --still renders only frame 48. No API calls or lesson overwrite.
"""
import bpy
import math
import sys
import json
from pathlib import Path
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
s=bpy.context.scene
s.render.engine='BLENDER_EEVEE'
s.render.resolution_x=1280
s.render.resolution_y=720
s.render.resolution_percentage=100
s.render.fps=24
s.frame_start=1
s.frame_end=120

def material(name, color, rough=.45, metal=0):
    m=bpy.data.materials.new(name)
    m.use_nodes=True
    p=m.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value=(*color,1)
    p.inputs['Roughness'].default_value=rough
    p.inputs['Metallic'].default_value=metal
    return m

skin1=material('Asha skin',(.58,.30,.17))
skin2=material('Rohan skin',(.43,.21,.105))
hair=material('Espresso hair',(.025,.014,.01),.3)
teal=material('Teal cotton',(.018,.32,.28),.75)
gold=material('Gold trim',(.8,.45,.09),.32,.65)
blue=material('Indigo denim',(.045,.13,.34),.7)
cream=material('Ivory cotton',(.85,.78,.62),.8)
dark=material('Charcoal',(.035,.05,.07))
white=material('Eye whites',(.92,.89,.83),.25)
iris=material('Brown iris',(.16,.065,.022),.25)
black=material('Pupil',(.006,.004,.003),.2)
lip=material('Warm lips',(.34,.085,.065))
wood=material('Oak',(.38,.20,.085),.7)
wall=material('Studio sage',(.14,.28,.27),.8)
board=material('Board',(.025,.065,.075),.7)

def finish(o,name,m):
    o.name=name
    o.data.materials.append(m)
    if o.type=='MESH':
        for p in o.data.polygons:p.use_smooth=True
    return o

def ball(name,loc,scale,m):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=40,ring_count=24,location=loc)
    o=finish(bpy.context.object,name,m)
    o.scale=scale
    return o

def box(name,loc,scale,m,bevel=.05):
    bpy.ops.mesh.primitive_cube_add(size=1,location=loc)
    o=bpy.context.object
    o.dimensions=scale
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    finish(o,name,m)
    b=o.modifiers.new('Rounded edges','BEVEL');b.width=bevel;b.segments=4
    o.modifiers.new('Normals','WEIGHTED_NORMAL')
    return o

def tube(name,points,r,m):
    c=bpy.data.curves.new(name,'CURVE');c.dimensions='3D';c.bevel_depth=r;c.bevel_resolution=4
    sp=c.splines.new('BEZIER');sp.bezier_points.add(len(points)-1)
    for p,co in zip(sp.bezier_points,points):
        p.co=co;p.handle_left_type='AUTO';p.handle_right_type='AUTO'
    o=bpy.data.objects.new(name,c);bpy.context.collection.objects.link(o);c.materials.append(m)
    return o

def parent(o,p):
    # Evaluate pending location, rotation and scale before parenting.
    bpy.context.view_layer.update()
    o.parent=p
    o.matrix_parent_inverse=p.matrix_world.inverted()
    bpy.context.view_layer.update()

def pivot(name,loc):
    o=bpy.data.objects.new(name,None);bpy.context.collection.objects.link(o);o.location=loc
    bpy.context.view_layer.update()
    return o

def character(name,x,female):
    sk=skin1 if female else skin2
    cloth=teal if female else blue
    head=pivot(name+' head control',(x,0,2.10))
    def face(n,loc,scale,m):
        o=ball(name+' '+n,(x+loc[0],loc[1],loc[2]),scale,m);parent(o,head);return o
    ball(name+' neck',(x,0,1.82),(.13,.13,.22),sk)
    ball(name+' tailored top',(x,0,1.40),(.37,.23,.53),cloth)
    ball(name+' lower top',(x,0,1.08),(.34,.23,.29),cloth)
    if female:
        tube(name+' neckline',[(x-.16,-.20,1.76),(x,-.245,1.58),(x+.16,-.20,1.76)],.018,gold)
        tube(name+' placket',[(x,-.24,1.58),(x,-.235,1.19)],.012,gold)
    else:
        for d in (-1,1):
            tube(name+' collar',[(x+d*.19,-.14,1.78),(x+d*.10,-.23,1.62),(x,-.23,1.71)],.045,cream)
    for d in (-1,1):
        ball(name+' leg',(x+d*.16,0,.55),(.135,.15,.47),cream if female else dark)
        ball(name+' sneaker',(x+d*.16,-.08,.12),(.16,.24,.105),dark)
        ball(name+' sole',(x+d*.16,-.08,.055),(.165,.245,.045),cream)
    face('face',(0,0,2.23),(.39,.32,.46),sk)
    face('chin',(0,-.045,2.03),(.29,.26,.25),sk)
    face('nose',(0,-.325,2.22),(.075,.095,.105),sk)
    face('hair cap',(0,.065,2.49),(.405,.33,.245),hair)
    if female:
        face('back hair',(0,.22,2.23),(.39,.20,.46),hair)
        face('bun',(.22,.26,2.45),(.23,.20,.23),hair)
    for d in (-1,1):
        face('ear',(d*.37,0,2.23),(.09,.075,.13),sk)
        if female:face('earring',(d*.39,-.04,2.10),(.045,.035,.055),gold)
        face('eye socket',(d*.145,-.275,2.32),(.112,.065,.085),hair)
        face('eye',(d*.145,-.305,2.32),(.103,.055,.073),white)
        face('iris',(d*.145,-.352,2.32),(.050,.018,.052),iris)
        face('pupil',(d*.145,-.368,2.32),(.025,.012,.032),black)
        face('catchlight',(d*.145-.014,-.38,2.34),(.012,.008,.012),white)
        brow=tube(name+' brow',[(x+d*.145-.08,-.295,2.43),(x+d*.145,-.32,2.455),(x+d*.145+.08,-.295,2.43)],.023,hair);parent(brow,head)
    for i in range(5):
        strand=ball(name+' swept fringe',(x-.22+i*.09,-.16,2.53+i*.015),(.115,.18,.16),hair)
        strand.rotation_euler.y=-.5;parent(strand,head)
    mouth=face('mouth',(0,-.30,2.075),(.105,.035,.028),lip)
    smile=tube(name+' smile',[(x-.11,-.30,2.09),(x,-.337,2.055),(x+.11,-.30,2.09)],.012,lip);parent(smile,head)
    arms=[]
    for d in (-1,1):
        shoulder=pivot(name+' shoulder',(x+d*.32,0,1.67))
        upper=ball(name+' sleeve',(x+d*.40,0,1.46),(.135,.145,.28),cloth);parent(upper,shoulder)
        elbow=pivot(name+' elbow',(x+d*.43,0,1.24));parent(elbow,shoulder)
        fore=ball(name+' forearm',(x+d*.44,-.025,1.04),(.10,.105,.23),sk);parent(fore,elbow)
        hand=ball(name+' palm',(x+d*.44,-.045,.82),(.105,.065,.12),sk);parent(hand,elbow)
        for i in range(4):
            f=ball(name+' finger',(x+d*.44+(i-1.5)*.043,-.055,.73),(.025,.035,.075),sk);parent(f,elbow)
        thumb=ball(name+' thumb',(x+d*.44-d*.10,-.06,.83),(.035,.045,.07),sk);parent(thumb,elbow)
        arms.append((shoulder,elbow,d))
    return head,mouth,arms

a=character('Asha',-1.12,True)
r=character('Rohan',1.12,False)
args=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
timeline=json.loads(Path(args[args.index('--timeline')+1]).read_text()) if '--timeline' in args else None
if timeline:
    s.frame_end=len(timeline['frames'])
for f in range(1,s.frame_end+1):
    for (h,m,arms),speaker in [(a,'tutor'),(r,'learner')]:
        entry=timeline['frames'][f-1] if timeline else None
        active=entry['speaker']==speaker if entry else (f<61 if speaker=='tutor' else f>=61)
        h.rotation_euler.y=.035*math.sin(f*.09)
        h.rotation_euler.x=.035*math.sin(f*.12) if active else 0
        h.keyframe_insert(data_path='rotation_euler',frame=f)
        m.scale.z=.028*(1+2.5*entry['level']) if active and entry else (.028*(1+1.5*abs(math.sin(f*.5))) if active else .028)
        m.keyframe_insert(data_path='scale',frame=f)
        for sh,el,d in arms:
            sh.rotation_euler.y=-d*(.22+.18*math.sin(f*.11)) if active else -d*.06
            el.rotation_euler.x=-.65-.25*math.sin(f*.13) if active else -.12
            sh.keyframe_insert(data_path='rotation_euler',frame=f)
            el.keyframe_insert(data_path='rotation_euler',frame=f)

box('Floor',(0,0,-.12),(18,18,.2),wood)
box('Back wall',(0,2.6,2.2),(12,.2,5),wall)
box('Teaching board frame',(0,2.35,2.25),(4.9,.18,2.4),wood)
box('Teaching board',(0,2.23,2.25),(4.65,.08,2.15),board)
def label(body,loc,size):
    bpy.ops.object.text_add(location=loc,rotation=(math.pi/2,0,0))
    o=bpy.context.object;o.data.body=body;o.data.size=size;o.data.align_x='CENTER';o.data.materials.append(cream)
label('SKILLTUTOR AI',(0,2.16,3.05),.25)
label('Learn by doing',(0,2.16,2.73),.17)
for x in (-.45,.45):
    tube('Thirds vertical',[(x,2.15,1.55),(x,2.15,2.48)],.012,cream)
for z in (1.86,2.17):
    tube('Thirds horizontal',[(-1.35,2.15,z),(1.35,2.15,z)],.012,cream)

def aim(o,p):o.rotation_euler=(Vector(p)-o.location).to_track_quat('-Z','Y').to_euler()
bpy.ops.object.camera_add(location=(0,-7.5,2.65))
s.camera=bpy.context.object;aim(s.camera,(0,0,1.52));s.camera.data.lens=43
for loc,power,size,color in [((-4,-4,6),1100,5,(1,.83,.68)),((4,-3,4),750,4,(.68,.82,1)),((0,1.5,5),1000,3,(1,.78,.5))]:
    bpy.ops.object.light_add(type='AREA',location=loc)
    o=bpy.context.object;o.data.energy=power;o.data.shape='DISK';o.data.size=size;o.data.color=color;aim(o,(0,0,1.5))
s.world=bpy.data.worlds.new('Studio ambient');s.world.use_nodes=True
s.world.node_tree.nodes.get('Background').inputs[0].default_value=(.22,.27,.34,1)
s.world.node_tree.nodes.get('Background').inputs[1].default_value=.35
out=Path(args[args.index('--out')+1] if '--out' in args else 'build/blender-cinematic').resolve();out.mkdir(parents=True,exist_ok=True)
s.render.image_settings.file_format='PNG'
s.frame_set(48)
s.render.filepath=str(out/'frame-')
bpy.ops.wm.save_as_mainfile(filepath=str(out/'cinematic.blend'))
if '--still' in sys.argv:
    s.render.filepath=str(out/'still.png');bpy.ops.render.render(write_still=True)
else:
    bpy.ops.render.render(animation=True)
