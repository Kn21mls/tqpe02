# Executed by build_student.py (shares its namespace): clips, previews and glTF export.
import math
from mathutils import Euler, Vector

bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="POSE")
for pb in rig.pose.bones:
    pb.rotation_mode = "XYZ"

# What a rotation about a bone's local X or Z does to its tip: find the signs once, so the clip
# data below can say "swing forward" and "swing outward" in degrees.
def tip(pb):
    bpy.context.view_layer.update()
    return rig.matrix_world @ pb.tail


AXIS = {}
for pb in rig.pose.bones:
    base = tip(pb)
    sign = {}
    for kind, axis in (("fwd", 0), ("out", 2)):
        pb.rotation_euler = Euler([math.radians(10) if i == axis else 0 for i in range(3)])
        moved = tip(pb) - base
        pb.rotation_euler = Euler((0, 0, 0))
        if kind == "fwd":
            sign[kind] = (0, 1.0 if moved.y > 0 else -1.0)
        else:
            side = 1.0 if pb.name.endswith(".L") else -1.0 if pb.name.endswith(".R") else 1.0
            sign[kind] = (2, (1.0 if moved.x * side > 0 else -1.0))
    AXIS[pb.name] = sign
bpy.context.view_layer.update()


def pose(frame, spec):
    """spec: {bone: {fwd, out, twist (degrees), up/side (legacy local metres, hips), height (world vertical metres, hips)}}. Every bone is keyed in every
    clip, so a crossfade in the game never inherits a stray pose from the clip before."""
    for pb in rig.pose.bones:
        values = spec.get(pb.name, {})
        e = [0.0, 0.0, 0.0]
        for kind in ("fwd", "out"):
            if kind in values:
                axis, sign = AXIS[pb.name][kind]
                e[axis] += math.radians(values[kind]) * sign
        if "twist" in values:
            e[1] += math.radians(values["twist"])
        pb.rotation_euler = Euler(e)
        pb.keyframe_insert("rotation_euler", frame=frame)
        if pb.name == "hips":
            pb.location = Vector((values.get("side", 0), 0, values.get("up", 0)))
            # New anchored poses specify their vertical displacement in world metres.
            pb.location += pb.bone.matrix_local.to_3x3().inverted() @ Vector((0, 0, values.get("height", 0)))
            pb.keyframe_insert("location", frame=frame)


def reset_pose():
    for pb in rig.pose.bones:
        pb.rotation_euler = Euler((0, 0, 0))
        pb.location = Vector((0, 0, 0))


ACTIONS = {}


def clip(name, frames, build, loop=True):
    reset_pose()
    action = bpy.data.actions.new(name)
    rig.animation_data_create()
    rig.animation_data.action = action
    for frame, spec in build(frames):
        pose(frame, spec)
    action.use_fake_user = True
    if loop:
        for fcurve in action.fcurves if hasattr(action, "fcurves") else []:
            fcurve.modifiers.new("CYCLES")
    ACTIONS[name] = (action, frames)


def sides(spec_l, spec_r=None):
    return spec_l


def lerp(a, b, t):
    return a + (b - a) * t


def step_cycle(amp, knee, arm, elbow, bob, lean, frames, crouch=0.0):
    keys = []
    count = 8
    for k in range(count + 1):
        frame = round(frames * k / count)
        th = 2 * math.pi * k / count
        spec = {"hips": {"up": bob * math.cos(2 * th) * .5 - crouch * .30, "fwd": lean + crouch * 14}, "spine": {"fwd": lean * .6 + crouch * 10, "twist": 4 * math.sin(th) * (arm / 25)},
                "chest": {"twist": -6 * math.sin(th) * (arm / 25), "fwd": lean * .4}, "head": {"fwd": -lean * .8 - crouch * 8}}
        for side, s in (("L", 1), ("R", -1)):
            swing = s * math.sin(th)
            flex = max(0, s * math.cos(th))
            spec[f"thigh.{side}"] = {"fwd": amp * swing + crouch * 62, "out": 2}
            spec[f"shin.{side}"] = {"fwd": -(knee * flex + 6) - crouch * 105}
            spec[f"foot.{side}"] = {"fwd": -(amp * swing * .35) + (knee * flex) * .35 + crouch * 42}
            spec[f"upper_arm.{side}"] = {"fwd": -arm * swing + 4 + crouch * 14, "out": 5}
            spec[f"forearm.{side}"] = {"fwd": elbow + arm * .35 * (1 + s * math.sin(th) * -1) * .5}
        keys.append((frame, spec))
    return keys


def idle_spec(breath=0.0, extra=None):
    spec = {"hips": {"up": 0}, "chest": {"fwd": 1.2 * breath}, "head": {"fwd": -1.0 * breath}}
    for side in "LR":
        spec[f"upper_arm.{side}"] = {"fwd": 3, "out": 6}
        spec[f"forearm.{side}"] = {"fwd": 10 + 2 * breath}
        spec[f"thigh.{side}"] = {"fwd": 0, "out": 2}
    if extra:
        for k, v in extra.items():
            spec.setdefault(k, {}).update(v)
    return spec


clip("idle", 72, lambda n: [(0, idle_spec(0)), (36, idle_spec(1)), (72, idle_spec(0))])
clip("walk", 24, lambda n: step_cycle(30, 38, 20, 16, .035, 3, n))
clip("run", 16, lambda n: step_cycle(48, 80, 52, 78, .07, 14, n))
clip("crouch_idle", 72, lambda n: [(0, idle_spec(0, {"hips": {"up": -.30, "fwd": 14}, "thigh.L": {"fwd": 62}, "thigh.R": {"fwd": 62}, "shin.L": {"fwd": -105}, "shin.R": {"fwd": -105}, "foot.L": {"fwd": 42}, "foot.R": {"fwd": 42}, "spine": {"fwd": 12}, "head": {"fwd": -14}})),
                                    (36, idle_spec(1, {"hips": {"up": -.31, "fwd": 14}, "thigh.L": {"fwd": 62}, "thigh.R": {"fwd": 62}, "shin.L": {"fwd": -105}, "shin.R": {"fwd": -105}, "foot.L": {"fwd": 42}, "foot.R": {"fwd": 42}, "spine": {"fwd": 12}, "head": {"fwd": -14}})),
                                    (72, idle_spec(0, {"hips": {"up": -.30, "fwd": 14}, "thigh.L": {"fwd": 62}, "thigh.R": {"fwd": 62}, "shin.L": {"fwd": -105}, "shin.R": {"fwd": -105}, "foot.L": {"fwd": 42}, "foot.R": {"fwd": 42}, "spine": {"fwd": 12}, "head": {"fwd": -14}}))])
clip("crouch_walk", 32, lambda n: step_cycle(16, 22, 10, 22, .015, 6, n, crouch=1.0))


def air(strength):
    return {"hips": {"up": .02 * strength, "fwd": 4 * strength}, "thigh.L": {"fwd": 38 * strength}, "thigh.R": {"fwd": 14 * strength},
            "shin.L": {"fwd": -70 * strength}, "shin.R": {"fwd": -40 * strength}, "foot.L": {"fwd": 20 * strength}, "foot.R": {"fwd": 10 * strength},
            "upper_arm.L": {"fwd": 30 * strength, "out": 38 * strength}, "upper_arm.R": {"fwd": 30 * strength, "out": 38 * strength},
            "forearm.L": {"fwd": 30 * strength}, "forearm.R": {"fwd": 30 * strength}, "head": {"fwd": -4 * strength}}


clip("jump", 14, lambda n: [(0, {**idle_spec(0), "hips": {"up": -.16, "fwd": 10}, "thigh.L": {"fwd": 40}, "thigh.R": {"fwd": 40}, "shin.L": {"fwd": -78}, "shin.R": {"fwd": -78}}), (5, air(.5)), (14, air(1))], loop=False)
clip("land", 12, lambda n: [(0, air(.8)), (3, idle_spec(0, {"hips": {"up": -.2, "fwd": 12}, "thigh.L": {"fwd": 50}, "thigh.R": {"fwd": 50}, "shin.L": {"fwd": -88}, "shin.R": {"fwd": -88}, "foot.L": {"fwd": 30}, "foot.R": {"fwd": 30}, "upper_arm.L": {"fwd": 28, "out": 14}, "upper_arm.R": {"fwd": 28, "out": 14}})), (12, idle_spec(0))], loop=False)


def carry_spec(breath):
    spec = idle_spec(breath)
    for side in "LR":
        spec[f"upper_arm.{side}"] = {"fwd": 62, "out": -12}
        spec[f"forearm.{side}"] = {"fwd": 78}
        spec[f"hand.{side}"] = {"fwd": 0}
    spec["spine"] = {"fwd": -3}
    return spec


clip("carry", 72, lambda n: [(0, carry_spec(0)), (36, carry_spec(1)), (72, carry_spec(0))])
clip("reach", 14, lambda n: [(0, idle_spec(0)), (5, idle_spec(0, {"upper_arm.R": {"fwd": 88, "out": 4}, "forearm.R": {"fwd": 12}, "spine": {"fwd": 8, "twist": -6}, "chest": {"twist": -8}})), (14, idle_spec(0))], loop=False)
clip("wave", 48, lambda n: [(f, idle_spec(0, {"upper_arm.R": {"fwd": 40, "out": 120}, "forearm.R": {"fwd": 20, "out": 0, "twist": 0}, "head": {"out": 0}, "hand.R": {"out": 28 * math.sin(2 * math.pi * f / 12)}})) for f in range(0, 49, 6)])
clip("clap", 24, lambda n: [(f, idle_spec(0, {"upper_arm.L": {"fwd": 70, "out": -18 + 20 * math.sin(2 * math.pi * f / 12)}, "upper_arm.R": {"fwd": 70, "out": -18 + 20 * math.sin(2 * math.pi * f / 12)},
                                              "forearm.L": {"fwd": 78}, "forearm.R": {"fwd": 78}, "spine": {"fwd": 4}})) for f in range(0, 25, 3)])


def dance_a(frames):
    keys = []
    for k in range(9):
        th = 2 * math.pi * k / 8
        beat, alt = math.sin(th), math.cos(th)
        spec = {"hips": {"up": .03 * abs(beat) - .01, "side": .03 * beat}, "spine": {"twist": 10 * beat}, "chest": {"twist": -12 * beat, "fwd": 4},
                "head": {"out": 0}}
        for side, s in (("L", 1), ("R", -1)):
            spec[f"thigh.{side}"] = {"fwd": 26 * s * beat, "out": 6 + 8 * max(0, s * alt)}
            spec[f"shin.{side}"] = {"fwd": -34 * max(0, s * alt)}
            spec[f"upper_arm.{side}"] = {"fwd": 46 * -s * beat + 20, "out": 20}
            spec[f"forearm.{side}"] = {"fwd": 70}
        keys.append((round(frames * k / 8), spec))
    return keys


def dance_b(frames):
    keys = []
    for k in range(9):
        th = 2 * math.pi * k / 8
        beat, alt = math.sin(th), math.cos(th)
        spec = {"hips": {"up": .02 * abs(alt) - .02, "side": .06 * beat}, "spine": {"out": 8 * beat}, "chest": {"out": -10 * beat}, "head": {"out": 6 * beat}}
        for side, s in (("L", 1), ("R", -1)):
            spec[f"thigh.{side}"] = {"fwd": 10, "out": 16 + 14 * max(0, s * beat)}
            spec[f"shin.{side}"] = {"fwd": -16}
            spec[f"upper_arm.{side}"] = {"fwd": 80, "out": 40 + 36 * (alt if s > 0 else -alt)}
            spec[f"forearm.{side}"] = {"fwd": 40 + 30 * (beat if s > 0 else -beat)}
        keys.append((round(frames * k / 8), spec))
    return keys


clip("dance_a", 32, dance_a)
clip("dance_b", 32, dance_b)


def seated_spec(breath=0):
    spec = idle_spec(breath, {"hips": {"height": -.43}, "spine": {"fwd": 5}, "head": {"fwd": -3}})
    for side in "LR":
        spec.update({f"thigh.{side}": {"fwd": 86, "out": 5},
                     f"shin.{side}": {"fwd": -87},
                     f"upper_arm.{side}": {"fwd": 25, "out": 9},
                     f"forearm.{side}": {"fwd": 48 + breath}})
    return spec


def down_spec(twist=0):
    return idle_spec(0, {"hips": {"height": -.77, "fwd": -68, "twist": twist},
                         "spine": {"fwd": -10}, "head": {"fwd": 12},
                         "thigh.L": {"fwd": 18, "out": 7}, "thigh.R": {"fwd": 26, "out": 8},
                         "shin.L": {"fwd": -8}, "shin.R": {"fwd": -15},
                         "upper_arm.L": {"fwd": 7, "out": 31}, "upper_arm.R": {"fwd": 18, "out": 45},
                         "forearm.L": {"fwd": 29}, "forearm.R": {"fwd": 27}})


def brace_spec():
    return idle_spec(0, {"hips": {"height": -.34, "fwd": 11}, "spine": {"fwd": 16},
                         "thigh.L": {"fwd": 55}, "thigh.R": {"fwd": 48},
                         "shin.L": {"fwd": -103}, "shin.R": {"fwd": -91},
                         "foot.L": {"fwd": 33}, "foot.R": {"fwd": 30},
                         "upper_arm.L": {"fwd": 37, "out": 10}, "upper_arm.R": {"fwd": 44, "out": 13},
                         "forearm.L": {"fwd": 35}, "forearm.R": {"fwd": 28}})


clip("sit", 48, lambda n: [(0, seated_spec()), (24, seated_spec(1)), (48, seated_spec())])
clip("fall", 18, lambda n: [(0, idle_spec()), (5, brace_spec()), (13, down_spec(-5)), (18, down_spec())], loop=False)
clip("getup", 22, lambda n: [(0, down_spec()), (7, seated_spec()), (14, brace_spec()), (22, idle_spec())], loop=False)
reset_pose()
bpy.ops.object.mode_set(mode="OBJECT")

# one NLA track per action, so the exporter writes each as its own clip
rig.animation_data.action = None
for name, (action, frames) in ACTIONS.items():
    track = rig.animation_data.nla_tracks.new()
    track.name = name
    strip = track.strips.new(name, 0, action)
    strip.name = name

# ---- pose previews
for name, frame in (("walk", 3), ("walk", 9), ("run", 4), ("crouch_idle", 0), ("carry", 0), ("jump", 14), ("dance_a", 6), ("dance_b", 6), ("wave", 6), ("clap", 3)) if PREVIEW else ():
    for track in rig.animation_data.nla_tracks:
        track.mute = track.name != name
    scene.frame_set(frame)
    bpy.context.view_layer.update()
    shoot(f"pose_{name}_{frame}.png", "quarter", (300, 460))
for track in rig.animation_data.nla_tracks:
    track.mute = False

# ---- export
bpy.ops.object.select_all(action="DESELECT")
rig.select_set(True); body.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.ops.export_scene.gltf(filepath=str(OUT / "student.glb"), export_format="GLB", use_selection=True, export_animations=True,
                          export_animation_mode="NLA_TRACKS", export_skins=True, export_yup=True, export_apply=False,
                          export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_force_sampling=True, export_frame_range=False)
print("clips:", sorted(ACTIONS), "axis hips:", AXIS["hips"], "thigh:", AXIS["thigh.L"], "arm:", AXIS["upper_arm.R"])
