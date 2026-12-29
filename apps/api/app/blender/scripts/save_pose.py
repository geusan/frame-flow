"""Import a self-contained mannequin GLB and preserve its camera framing."""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
import struct
import sys

import bpy
from mathutils import Vector


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--width", type=int, required=True)
    parser.add_argument("--height", type=int, required=True)
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    if not 1 <= min(args.width, args.height) <= max(args.width, args.height) <= 4096:
        raise ValueError("Invalid pose resolution")
    source = Path.cwd() / "pose.glb"
    with source.open("rb") as f:
        magic, version, size, length, tag = struct.unpack("<4sIIII", f.read(20))
        if (magic != b"glTF" or version != 2 or size != source.stat().st_size or size > 12 * 1024**2
                or length > size - 20 or tag != 0x4E4F534A):
            raise ValueError("Invalid GLB")
        doc = json.loads(f.read(length))
    if (len(doc["buffers"]) != 1 or "uri" in doc["buffers"][0] or doc.get("images")
            or doc.get("extensionsUsed") or len(doc["cameras"]) != 1):
        raise ValueError("Expected a self-contained pose and one camera")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(source))
    scene = bpy.context.scene
    if not any(o.type == "MESH" for o in scene.objects):
        raise ValueError("No pose geometry")
    camera, = [o for o in scene.objects if o.type == "CAMERA"]
    scene.camera = camera
    scene.render.resolution_x = args.width
    scene.render.resolution_y = args.height
    scene.render.resolution_percentage = 100
    scene.render.filepath = "//pose.png"
    camera.data.sensor_fit = "VERTICAL"
    camera.data.display_size = .06
    definition = doc["cameras"][0]
    if definition["type"] == "perspective":
        camera.data.lens = camera.data.sensor_height / (2 * math.tan(definition["perspective"]["yfov"] / 2))
    else:
        camera.data.ortho_scale = 2 * definition["orthographic"]["ymag"]
    scene.world = bpy.data.worlds.new("Studio")
    scene.world.color = (.06, .07, .1)
    for name, position, energy in [("Key", (-2, -2, 3), 160), ("Fill", (2, -1, 2), 80), ("Rim", (1, 2, 3), 120)]:
        lamp = bpy.data.lights.new(name, "AREA")
        lamp.energy, lamp.size = energy, 2
        obj = bpy.data.objects.new(name, lamp)
        scene.collection.objects.link(obj)
        obj.location = position
        obj.rotation_euler = (Vector((0, 0, 1)) - obj.location).to_track_quat("-Z", "Y").to_euler()
    bpy.ops.object.select_all(action="DESELECT")
    for area in bpy.context.screen.areas:
        if area.type == "VIEW_3D":
            area.spaces.active.overlay.show_overlays = False
            area.spaces.active.region_3d.view_perspective = "CAMERA"
    bpy.ops.wm.save_as_mainfile(filepath=str(Path.cwd() / "pose.blend"), compress=True)


if __name__ == "__main__":
    main()
