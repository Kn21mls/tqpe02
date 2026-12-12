import {lightSchoolMaterial} from './school-field.js';
import {Group, Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {clone} from 'three/addons/utils/SkeletonUtils.js';

let pendingModel;
export function prepareHallMonitor() {
  pendingModel ??= new GLTFLoader().loadAsync('characters/hall-monitor-v1.glb')
    .then(({scene}) => scene)
    .catch(error => { pendingModel = null; throw error; });
  return pendingModel;
}

const pitchAxis = new Vector3(1, 0, 0);

export function createHallMonitor(template, {firstPerson = false} = {}) {
  const root = new Group();
  const model = clone(template);
  model.rotation.y = Math.PI;
  model.scale.setScalar(.94);
  root.add(model);

  const skeletons = new Set();
  const bones = new Map();
  model.traverse(object => {
    if (firstPerson && /^Monitor(?:[ |_-])+[a-z]/i.test(object.name) && /[ |_-](head|neck)$/i.test(object.name)) object.visible = false;
    if (object.isSkinnedMesh) { skeletons.add(object.skeleton); lightSchoolMaterial(object.material); }
    if (object.isBone) bones.set(object.userData.name ?? object.name, {bone: object, rest: object.quaternion.clone()});
  });
  function bend(name, angle) {
    const joint = bones.get(name);
    if (joint) joint.bone.quaternion.copy(joint.rest).multiply(rotation.setFromAxisAngle(pitchAxis, angle));
  }
  // One alternating gait for the posed skeleton, with a wider stride during pursuit.
  const rotation = root.quaternion.clone();
  let phase = 0;
  return {
    root,
    walk(dt, distance, angle, running = false) {
      const turn = Math.atan2(Math.sin(angle - root.rotation.y), Math.cos(angle - root.rotation.y));
      root.rotation.y += turn * (1 - Math.exp(-dt * (running ? 24 : 11)));
      phase = (phase + distance * (running ? 8 : 6.5)) % (2 * Math.PI);
      const strength = distance > 0 ? (running ? .31 : .16) : .04;
      const swing = Math.sin(phase) * strength;
      model.position.y = Math.abs(Math.cos(phase)) * strength * .095;
      bend('head', -.075 - Math.abs(swing) * .22);
      bend('chest', running ? -.073 : .013);
      for (const [side, sign] of [['L', 1], ['R', -1]]) {
        bend('upper_arm.' + side, sign * swing);
        bend('forearm.' + side, -sign * swing * .37);
        bend('thigh.' + side, -sign * swing * .86);
        bend('shin.' + side, Math.max(0, sign * swing) * .61);
      }
    },
    capture(target, reach, locker = false) {
      root.rotation.y = Math.atan2(root.position.x - target.x, root.position.z - target.z);
      model.position.y = -(locker ? .26 : .08) * reach;
      bend('head', -.20 * reach);
      bend('chest', (locker ? .54 : .33) * reach);
      for (const side of ['L', 'R']) {
        bend('upper_arm.' + side, -(side === 'R' ? 1.38 : 1.08) * reach);
        bend('forearm.' + side, -.46 * reach);
        bend('thigh.' + side, -.32 * reach);
        bend('shin.' + side, .43 * reach);
      }
      root.updateMatrixWorld(true);
    },
    focus(point) {
      const head = bones.get('head')?.bone;
      if (head) return head.getWorldPosition(point);
      return point.copy(root.position).add(new Vector3(0, 1.65, 0));
    },
    dispose() {
      for (const skeleton of skeletons) skeleton.dispose();
    }
  };
}
