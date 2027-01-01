"""Shared by the Blender scripts. The game is y-up with the nose at -z; Blender is z-up."""
import bpy, math
from mathutils import Vector

def v(p): return Vector((p[0], -p[2], p[1]))

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0

def mesh(name, verts, faces, mats=None, smooth=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    if mats: me.polygons.foreach_set('material_index', mats)
    me.polygons.foreach_set('use_smooth', [smooth] * len(me.polygons))
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob

def material(name, color, metal=0.0, rough=0.4):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    return m

def modifier(ob, kind, **kw):
    m = ob.modifiers.new(kind, kind)
    for k, x in kw.items(): setattr(m, k, x)
    return m

def apply(ob):
    """Bake the modifiers into the mesh."""
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    ob.modifiers.clear()
    ob.data = me
    return ob

def outward(ob):
    import bmesh
    bm = bmesh.new(); bm.from_mesh(ob.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data); bm.free()
    return ob

def loft(name, rings, closed=False, mats=None):
    """Skin over rings of equal length; capped at both ends unless the path is closed."""
    n = len(rings[0]); verts = [p for r in rings for p in r]; faces = []; fm = []
    count = len(rings)
    for i in range(count if closed else count - 1):
        a, b = i * n, ((i + 1) % count) * n
        for k in range(n):
            faces.append((a + k, a + (k + 1) % n, b + (k + 1) % n, b + k)); fm.append(mats[k] if mats else 0)
    if not closed:
        faces += [tuple(range(n))[::-1], tuple((count - 1) * n + k for k in range(n))]; fm += [max(mats) if mats else 0] * 2
    return outward(mesh(name, verts, faces, fm))

def join(obs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    if len(obs) > 1: bpy.ops.object.join()
    obs[0].name = name; obs[0].data.name = name
    return obs[0]

def save(glb, blend):
    import os
    bpy.ops.export_scene.gltf(filepath=os.path.abspath(glb), export_format='GLB', export_yup=True, export_texcoords=False, export_materials='NONE', export_apply=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(blend), compress=True)
