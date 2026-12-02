import {AmbientLight, Color, DirectionalLight, Group, PerspectiveCamera, Scene, Vector3, MathUtils} from 'three';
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

export function createHallMonitor(template) {
  const root = new Group();
  const model = clone(template);
  model.rotation.y = Math.PI;
  model.scale.setScalar(.94);
  root.add(model);

  const skeletons = new Set();
  const bones = new Map();
  model.traverse(object => {
    if (object.isSkinnedMesh) skeletons.add(object.skeleton);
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
    lunging(progress) {
      const reach = MathUtils.smoothstep(progress, 0, .45);
      model.position.z = -.07 * reach;
      bend('chest', -.07 - .18 * reach);
      bend('head', -.10 - .19 * reach);
      bend('upper_arm.L', -.22 * reach);
      bend('upper_arm.R', -.22 * reach);
    },
    dispose() {
      for (const skeleton of skeletons) skeleton.dispose();
    }
  };
}

export const monitorScareDuration = .8;

export function createMonitorScare(template) {
  const scene = new Scene();
  scene.background = new Color(0x090a0b);
  const model = createHallMonitor(template);
  // Frame the front of the creature with controllable light independent of the school map.
  model.root.rotation.y = Math.PI;
  scene.add(model.root, new AmbientLight(0xb6cbd5, 1.1));
  const key = new DirectionalLight(0xd4e5e9, 2.6);
  key.position.set(-1.5, 3, 2.5);
  const rim = new DirectionalLight(0xd9704c, 1.6);
  rim.position.set(2, 1, -2);
  scene.add(key, rim);
  const camera = new PerspectiveCamera(58, 1, .05, 10);
  return {
    render(renderer, aspect, progress) {
      const surge = MathUtils.smoothstep(progress, .04, .52);
      model.lunging(surge);
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      camera.position.set(.085 * (1 - surge), 1.58 + surge * .13, 2.26 - surge * 1.02);
      camera.lookAt(0, 1.43 + surge * .19, .40);
      renderer.render(scene, camera);
    },
    dispose: () => model.dispose(),
  };
}
