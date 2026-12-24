import {lightSchoolMaterial} from './school-field.js';
import {createContactShadow} from './contact-shadow.js';
import {createCaptureFraming} from './capture-framing.js';
import {Group, Matrix4, Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
import {loadModel} from './rc07-transfer.js';

let pendingModel;
export function prepareHallMonitor() {
  pendingModel ??= loadModel(new GLTFLoader(), 'characters/hall-monitor-v1.glb')
    .then(({scene}) => scene)
    .catch(error => { pendingModel = null; throw error; });
  return pendingModel;
}

const pitchAxis = new Vector3(1, 0, 0), upAxis = new Vector3(0, 1, 0);

export function createHallMonitor(template, {firstPerson = false} = {}) {
  const root = new Group();
  const model = clone(template);
  model.rotation.y = Math.PI;
  model.scale.setScalar(.94);
  root.add(model);

  const skeletons = new Set(), surfaces = new Map();
  const bones = new Map();
  model.traverse(object => {
    // Head and ribs would fill the lens. He goes on his hands: from his own
    // eyes there are no legs either.
    if (firstPerson && /^Monitor(?:[ |_-])+[a-z]/i.test(object.name) &&
        /[ |_-](head|neck|chest|(?:thigh|shin)[._]?[LR])$/i.test(object.name)) object.visible = false;
    if (object.isSkinnedMesh) {
      skeletons.add(object.skeleton);
      // His own arms fill the frame edge; stale bounds must not drop them.
      if (firstPerson) object.frustumCulled = false;
      const source = object.material;
      if (!surfaces.has(source)) {
        const material = source.clone();
        // Several small uniform inserts have a valid base color and an
        // empty COLOR_0 layer from Blender. Never multiply those by black.
        const colors = object.geometry.getAttribute('color');
        if (colors && material.vertexColors && material.color.getHex() !== 0xffffff) {
          let painted = false;
          for (let i=0; i<colors.count && !painted; i++)
            painted = colors.getX(i)+colors.getY(i)+colors.getZ(i)>0;
          if (!painted) material.vertexColors = false;
        }
        // Broad ceiling and side return for the deep unlit stairwells, in the
        // school's own warm light. The field pass sinks it with the lamps.
        // Keep the actual skin mottling, cloth grain and occluded recesses.
        material.customProgramCacheKey = () => 'monitor-bounce-v2';
        material.onBeforeCompile = shader => {
          shader.fragmentShader = shader.fragmentShader.replace('#include <aomap_fragment>', `
            vec3 monitorN = inverseTransformDirection(normal,viewMatrix);
            float lift = .045 + .15 * max(dot(monitorN,vec3(.47,.82,-.32)),0.);
            reflectedLight.indirectDiffuse += material.diffuseColor * vec3(1.,.92,.76) * lift;
            #include <aomap_fragment>`);
        };
        lightSchoolMaterial(material);
        surfaces.set(source,material);
      }
      object.material = surfaces.get(source);
    }
    if (object.isBone) bones.set(object.userData.name ?? object.name, {bone: object, rest: object.quaternion.clone()});
  });
  function bend(name, angle) {
    const joint = bones.get(name);
    if (joint) joint.bone.quaternion.copy(joint.rest).multiply(rotation.setFromAxisAngle(pitchAxis, angle));
  }
  // One alternating gait for the posed skeleton, with a wider stride during pursuit.
  const rotation = root.quaternion.clone();
  let phase = 0, breath = 0, effort = 0, glance = 0;
  let frameCapture, captureReach = 0;
  // His own view: the arms are the legs. Each palm is given by the gait, the
  // shoulders hang just under the lens and two rigid links bridge them.
  const shoulder = new Vector3(), palm = new Vector3(), line = new Vector3(), pole = new Vector3(), elbow = new Vector3();
  const lensAt = new Vector3(), fingers = new Vector3(), back = new Vector3(), thumb = new Vector3();
  const parent = root.quaternion.clone(), wanted = root.quaternion.clone(), basis = new Matrix4();
  function point(bone, from, to) {
    // Shortest swing of the bone's own axis; its authored roll survives.
    bone.getWorldQuaternion(wanted);
    line.copy(upAxis).applyQuaternion(wanted);
    wanted.premultiply(rotation.setFromUnitVectors(line, pole.subVectors(to, from).normalize()));
    bone.quaternion.copy(bone.parent.getWorldQuaternion(parent).invert().multiply(wanted));
    bone.updateWorldMatrix(false, true);
  }
  function crawl(gait, lens, {gaze = 0, breathing = 0, strike = 0} = {}) {
    const yaw = root.rotation.y;
    model.position.set(0, 0, 0);
    bend('chest', .10 - Math.min(0, gaze) * .1 + breathing * .012);
    bones.get('chest')?.bone.rotateY(gait.twist * .13);
    bones.get('chest')?.bone.rotateZ(-gait.roll * .05);
    root.updateMatrixWorld(true);
    const left = bones.get('upper_arm.L')?.bone, other = bones.get('upper_arm.R')?.bone;
    if (!left || !other) return;
    // Hang the ribs under the lens, wherever the posed spine has put them.
    left.getWorldPosition(shoulder).lerp(other.getWorldPosition(palm), .5);
    lensAt.set(lens.x - Math.sin(yaw) * .10, lens.y - .17 + breathing * .006, lens.z - Math.cos(yaw) * .10).sub(shoulder);
    model.position.copy(lensAt.applyAxisAngle(upAxis, -yaw));
    root.updateMatrixWorld(true);
    for (const hand of gait.hands) {
      const name = hand.side < 0 ? 'L' : 'R', outX = Math.cos(yaw) * hand.side, outZ = -Math.sin(yaw) * hand.side;
      const upper = bones.get('upper_arm.' + name).bone, lower = bones.get('forearm.' + name).bone, wrist = bones.get('hand.' + name).bone;
      const a = lower.position.length() * .94, b = wrist.position.length() * .94;
      upper.getWorldPosition(shoulder);
      palm.copy(hand.at);
      palm.y += .075;
      if (strike) {
        // Both hands leave the floor and close on whoever is ahead.
        line.set(lens.x - Math.sin(yaw) * 1.12 + outX * .17, lens.y - .2, lens.z - Math.cos(yaw) * 1.12 + outZ * .17);
        palm.lerp(line, strike);
      }
      line.subVectors(palm, shoulder);
      const reach = Math.min(line.length(), (a + b) * .985);
      line.normalize();
      palm.copy(shoulder).addScaledVector(line, reach);
      // Elbows ride high and wide, like the legs of something that hunts low.
      // Folding for the reach, they open sideways instead of crossing the gaze.
      const fold = Math.max(0, Math.min(1, (1.28 - reach) / .5)), out = .30 + fold * .75, up = .85 - fold * .35;
      elbow.set(outX * out - Math.sin(yaw) * .7, up, outZ * out - Math.cos(yaw) * .7);
      elbow.addScaledVector(line, -elbow.dot(line)).normalize();
      const along = (a * a - b * b + reach * reach) / (2 * reach), high = Math.sqrt(Math.max(0, a * a - along * along));
      elbow.multiplyScalar(high).add(shoulder).addScaledVector(line, along);
      point(upper, shoulder, elbow);
      point(lower, elbow, palm);
      // A loaded palm lies flat, fingers ahead and a little out. In the air
      // the wrist drops and the claws trail, then open before the contact.
      const hang = (hand.down ? 0 : hand.lift) * (1 - strike), tip = -.10 - hang * .75 + strike * .75;
      fingers.set(-Math.sin(yaw) + outX * .16, tip, -Math.cos(yaw) + outZ * .16).normalize();
      back.set(0, 1, 0).addScaledVector(fingers, -fingers.y).normalize();
      thumb.crossVectors(fingers, back);
      wanted.setFromRotationMatrix(basis.makeBasis(thumb, fingers, back));
      wrist.quaternion.copy(lower.getWorldQuaternion(parent).invert().multiply(wanted));
    }
    const step = Math.max(...gait.hands.map(hand => Math.abs((hand.down ? hand.at : hand.goal).y - root.position.y)));
    shadow?.settle(Math.max(0, 1 - step * 9));
  }
  // Where the palms and soles touch, in the authored pose.
  root.updateMatrixWorld(true);
  const touch = (name, x, y, z) => {
    const bone = bones.get(name)?.bone;
    return bone && {bone, at: bone.worldToLocal(model.localToWorld(new Vector3(x, y, z)))};
  };
  const spots = [
    {...touch('hips', 0, .03, .1), wide: .78, long: .98, weight: .62, always: true},
    {...touch('hand.L', .69, .03, .74), wide: .36, long: .43},
    {...touch('hand.R', -.69, .03, .74), wide: .36, long: .43},
    {...touch('shin.L', .29, .03, -.52), wide: .24, long: .31},
    {...touch('shin.R', -.29, .03, -.52), wide: .24, long: .31},
  ].filter((spot, i) => spot.bone && (!firstPerson || i === 1 || i === 2));
  const shadow = spots.length ? createContactShadow(root, spots) : null;
  let level = null, slope = 0;
  shadow?.settle();
  return {
    root,
    walk(dt, distance, angle, running = false) {
      captureReach = 0;
      const turn = Math.atan2(Math.sin(angle - root.rotation.y), Math.cos(angle - root.rotation.y));
      root.rotation.y += turn * (1 - Math.exp(-dt * (running ? 24 : 11)));
      phase = (phase + distance * (running ? 8 : 6.5)) % (2 * Math.PI);
      // The head acquires the new bearing before the shoulders. The long
      // forearms trail the stride, settling gradually after a stop.
      breath += dt * (running ? 2.6 : 1.37);
      const moving = distance > .0001;
      const blend = moving ? Math.min(1, distance/.1 + dt*8) : 1-Math.exp(-dt*10);
      effort += ((moving ? (running ? .31 : .16) : 0)-effort)*blend;
      const swing = Math.sin(phase)*effort;
      const trail = Math.sin(phase-.64)*effort;
      const inhale = Math.sin(breath)*.015;
      glance += (Math.max(-.35, Math.min(.35,turn))-glance)*(1-Math.exp(-dt*15));
      model.position.y = (Math.abs(Math.cos(phase))-.5)*effort*.068;
      bend('head', -.075 - Math.abs(swing)*.16 - inhale*.33);
      bend('neck', -.035 + inhale*.46);
      bend('chest', .013-effort*.28 + inhale);
      bones.get('neck')?.bone.rotateY(glance*.78);
      bones.get('chest')?.bone.rotateY(-swing*.31+glance*.18);
      bones.get('head')?.bone.rotateZ(-glance*.17+trail*.08);
      for (const [side, sign] of [['L', 1], ['R', -1]]) {
        bend('upper_arm.' + side, sign * swing);
        bend('forearm.' + side, -sign * trail * .43-.038);
        bend('hand.' + side, sign*Math.sin(phase-1.1)*effort*.26);
        bend('thigh.' + side, -sign * swing * .86);
        bend('shin.' + side, Math.max(0, sign * swing) * .61);
      }
      if (moving) slope += (Math.min(1, Math.abs(root.position.y - (level ?? root.position.y)) / distance * 4) - slope) * (1 - Math.exp(-dt * 9));
      level = root.position.y;
      shadow?.settle(1 - slope);
    },
    crawl,
    capture(target, reach, locker = false) {
      captureReach = reach;
      root.rotation.y = Math.atan2(root.position.x - target.x, root.position.z - target.z);
      model.position.y = -(locker ? .26 : .08) * reach;
      bend('head', -.20 * reach);
      bend('neck',0);
      bend('chest', (locker ? .54 : .33) * reach);
      for (const side of ['L', 'R']) {
        bend('upper_arm.' + side, -(side === 'R' ? 1.38 : 1.08) * reach);
        bend('forearm.' + side, -.46 * reach);
        bend('hand.' + side,0);
        bend('thigh.' + side, -.32 * reach);
        bend('shin.' + side, .43 * reach);
      }
      root.updateMatrixWorld(true);
      shadow?.settle(1 - slope);
    },
    withCaptureFraming(eye, draw) {
      frameCapture ??= createCaptureFraming(root, bones);
      return frameCapture(eye, captureReach, draw);
    },
    focus(point) {
      const head = bones.get('head')?.bone;
      if (head) return head.getWorldPosition(point);
      return point.copy(root.position).add(new Vector3(0, 1.65, 0));
    },
    dispose() {
      shadow?.dispose();
      for (const material of surfaces.values()) material.dispose();
      for (const skeleton of skeletons) skeleton.dispose();
    }
  };
}
