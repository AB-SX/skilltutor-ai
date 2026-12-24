"""Five-second silent 3D prototype; does not overwrite lesson videos."""
import bpy
import math
from mathutils import Vector
from pathlib import Path

bpy.ops.wm.read_factory_settings(use_empty=True)
s = bpy.context.scene
s.render.engine = 'BLENDER_EEVEE'
s.render.resolution_x = 1280
s.render.resolution_y = 720
s.render.resolution_percentage = 100
s.render.fps = 24
s.frame_start = 1
s.frame_end = 120

def mat(name, rgb):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*rgb, 1)
    return m

skin = mat('Warm skin', (.55,.29,.16))
hair = mat('Hair', (.045,.025,.02))
white = mat('Eyes', (.95,.95,.95))
dark = mat('Pupils', (.02,.02,.02))
teal = mat('Asha teal', (.025,.48,.42))
blue = mat('Rohan blue', (.08,.24,.65))
pants = mat('Trousers', (.10,.13,.19))
floor = mat('Studio floor', (.42,.52,.58))

def ball(name, loc, scale, material):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=16, location=loc)
    o = bpy.context.object
    o.name = name
    o.scale = scale
    o.data.materials.append(material)
    for p in o.data.polygons:
        p.use_smooth = True
    return o

def character(name, x, shirt):
    ball(name+' torso',(x,0,1.35),(.43,.26,.58),shirt)
    ball(name+' head',(x,0,2.13),(.34,.29,.39),skin)
    ball(name+' hair',(x,.035,2.37),(.35,.29,.20),hair)
    for side in (-1,1):
        ball(name+' eye',(x+side*.12,-.263,2.19),(.075,.045,.065),white)
        ball(name+' pupil',(x+side*.12,-.302,2.19),(.031,.018,.035),dark)
        ball(name+' leg',(x+side*.19,0,.57),(.15,.17,.51),pants)
        ball(name+' shoe',(x+side*.19,-.09,.13),(.17,.26,.12),hair)
    mouth=ball(name+' mouth',(x,-.276,1.99),(.10,.025,.035),dark)
    arms=[]
    for side in (-1,1):
        bpy.ops.object.empty_add(location=(x+side*.37,0,1.66))
        pivot=bpy.context.object
        arm=ball(name+' arm',(0,0,0),(.13,.14,.36),shirt)
        arm.parent=pivot
        arm.location=(side*.10,0,-.28)
        hand=ball(name+' hand',(0,0,0),(.12,.12,.15),skin)
        hand.parent=pivot
        hand.location=(side*.10,0,-.64)
        arms.append(pivot)
    return mouth, arms

asha, aa=character('Asha',-1.15,teal)
rohan, ra=character('Rohan',1.15,blue)
for frame in range(1,121,3):
    for mouth, arms, active in [(asha,aa,frame<61),(rohan,ra,frame>=61)]:
        mouth.scale.z=.035*(1+1.8*abs(math.sin(frame*.48))) if active else .035
        mouth.keyframe_insert(data_path='scale',frame=frame)
        for i, arm in enumerate(arms):
            arm.rotation_euler.y=(1 if i==0 else -1)*(.22+.35*math.sin(frame*.12)) if active else 0
            arm.keyframe_insert(data_path='rotation_euler',frame=frame)

bpy.ops.mesh.primitive_plane_add(size=200)
bpy.context.object.data.materials.append(floor)

def aim(obj, point):
    obj.rotation_euler=(Vector(point)-obj.location).to_track_quat('-Z','Y').to_euler()

bpy.ops.object.camera_add(location=(0,-7,3.1))
s.camera=bpy.context.object
aim(s.camera,(0,0,1.35))
s.camera.data.lens=42
for loc,power,size in [((-4,-4,6),1000,5),((4,-2,4),650,4),((0,3,5),850,3)]:
    bpy.ops.object.light_add(type='AREA',location=loc)
    light=bpy.context.object
    light.data.energy=power
    light.data.shape='DISK'
    light.data.size=size
    aim(light,(0,0,1.3))
s.world=bpy.data.worlds.new('Studio')
s.world.color=(.25,.25,.25)
out=Path('build/blender-prototype').resolve()
out.mkdir(parents=True,exist_ok=True)
s.render.image_settings.file_format='PNG'
s.render.filepath=str(out/'frame-')
bpy.ops.wm.save_as_mainfile(filepath=str(out/'prototype.blend'))
bpy.ops.render.render(animation=True)
