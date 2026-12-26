"""Preview externally supplied rigged human GLB assets; no network or API calls."""
import bpy
import sys
import math
from pathlib import Path
from mathutils import Vector

args=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
if len(args)!=2:
    raise SystemExit("Usage: Blender --background --python rigged_preview.py -- asha.glb rohan.glb")
paths=[Path(p).resolve() for p in args]
for p in paths:
    if not p.is_file(): raise FileNotFoundError(p)
bpy.ops.wm.read_factory_settings(use_empty=True)
s=bpy.context.scene
s.render.engine='BLENDER_EEVEE'
s.render.resolution_x=1280
s.render.resolution_y=720
s.render.resolution_percentage=100
def load(path,name,x):
    before=set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(path))
    objects=set(bpy.data.objects)-before
    meshes=[o for o in objects if o.type=='MESH']
    rigs=[o for o in objects if o.type=='ARMATURE']
    if not meshes or not rigs or not any(m.type=='ARMATURE' and m.object in rigs for o in meshes for m in o.modifiers):
        raise ValueError(f'{name}: asset must contain a skinned mesh and armature')
    bpy.context.view_layer.update()
    points=[o.matrix_world@Vector(v) for o in meshes for v in o.bound_box]
    lo=Vector(tuple(min(v[i] for v in points) for i in range(3)))
    hi=Vector(tuple(max(v[i] for v in points) for i in range(3)))
    if hi.z-lo.z<1e-6: raise ValueError('Invalid asset height')
    root=bpy.data.objects.new(name+' placement',None)
    s.collection.objects.link(root)
    for o in objects:
        if o.parent not in objects:
            w=o.matrix_world.copy()
            o.parent=root
            o.matrix_world=w
    factor=2.65/(hi.z-lo.z)
    root.scale=(factor,)*3
    root.location=(x-factor*(lo.x+hi.x)/2,-factor*(lo.y+hi.y)/2,-factor*lo.z)
    shapes=sorted({k.name for o in meshes if o.data.shape_keys for k in o.data.shape_keys.key_blocks})
    print(name,'bones:',sum(len(o.data.bones) for o in rigs),'facial/morph keys:',shapes,flush=True)
load(paths[0],'Asha',-1.05)
load(paths[1],'Rohan',1.05)
def material(name,color):
    m=bpy.data.materials.new(name);m.diffuse_color=(*color,1);return m
def cube(name,loc,scale,color):
    bpy.ops.mesh.primitive_cube_add(size=1,location=loc)
    o=bpy.context.object;o.name=name;o.dimensions=scale;o.data.materials.append(material(name,color))
cube('Floor',(0,0,-.12),(16,16,.2),(.38,.25,.15))
cube('Studio wall',(0,2.5,2.5),(12,.2,5),(.14,.28,.27))
def aim(o,p): o.rotation_euler=(Vector(p)-o.location).to_track_quat('-Z','Y').to_euler()
bpy.ops.object.camera_add(location=(0,-8,2.3))
s.camera=bpy.context.object;s.camera.data.lens=42;aim(s.camera,(0,0,1.4))
for loc,power,size in [((-4,-4,6),1100,5),((4,-3,4),750,4),((0,1.5,5),900,3)]:
    bpy.ops.object.light_add(type='AREA',location=loc)
    o=bpy.context.object;o.data.energy=power;o.data.size=size;aim(o,(0,0,1.5))
s.world=bpy.data.worlds.new('Ambient');s.world.use_nodes=True
s.world.node_tree.nodes.get('Background').inputs[1].default_value=.4
out=Path('build/rigged-preview').resolve();out.mkdir(parents=True,exist_ok=True)
s.render.image_settings.file_format='PNG';s.render.filepath=str(out/'still.png')
bpy.ops.wm.save_as_mainfile(filepath=str(out/'studio.blend'))
bpy.ops.render.render(write_still=True)
