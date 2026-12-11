import {AnimationClip, Quaternion, QuaternionKeyframeTrack, Vector3, VectorKeyframeTrack} from 'three';

const support = .625;
const travel = .50; // metres of sole travel per supported half-step
const steps = 32;
const groundedPelvis = new WeakSet();

export function isGroundedCrouch(clip) {
  return Boolean(clip?.tracks.some(track => groundedPelvis.has(track)));
}

export function crouchRate(duration, speed) {
  return Math.min(2.4, Math.max(.08, speed * support * duration / travel));
}

// An analytical two-link solve baked once per loaded rig. The root remains at
// the physical foot anchor. No per-frame bone solver or floor raycasts.
export function withGroundedCrouch(scene, clips) {
  const joints = new Map();
  scene.traverse(node => { if (node.isBone) joints.set(node.userData.name, node); });
  const hips = joints.get('hips');
  const legs = ['L', 'R'].map(side => ['thigh', 'shin', 'foot'].map(part => joints.get(`${part}.${side}`)));
  if (!hips || legs.some(leg => leg.some(item => !item))) return clips;
  scene.updateMatrixWorld(true);
  const world = new Vector3(), bind = new Quaternion();
  const identity = new Quaternion();
  // Only the shipped v2 skeleton at its known dimensions: keep unknown rigs
  // and clips unmodified rather than guessing their axes, bind floor or scale.
  if (hips.getWorldPosition(world).distanceTo(new Vector3(0, .95, 0)) > .001 ||
      hips.getWorldQuaternion(bind).angleTo(identity) > .001 ||
      legs.some(([thigh, shin, foot], i) => thigh.parent !== hips || shin.parent !== thigh ||
        foot.parent !== shin || thigh.position.distanceTo(new Vector3(i ? -.095 : .095, -.02, 0)) > .001 ||
        shin.position.distanceTo(new Vector3(0, .43, 0)) > .001 ||
        foot.position.distanceTo(new Vector3(0, .41, 0)) > .001 ||
        foot.getWorldPosition(world).distanceTo(new Vector3(i ? -.095 : .095, .09, 0)) > .001)) return clips;

  const base = legs.map(leg => leg.map(joint => joint.getWorldQuaternion(new Quaternion())));
  const down = new Vector3(0, -1, 0), forward = new Vector3(0, 0, -1);
  const hip = new Vector3(), anchor = new Vector3(), dir = new Vector3(), pole = new Vector3(), knee = new Vector3(), ankle = new Vector3();
  const qHip = new Quaternion(), qThigh = new Quaternion(), qShin = new Quaternion(), q = new Quaternion();
  return clips.map(clip => {
    if (clip.name !== 'crouch_idle' && clip.name !== 'crouch_walk') return clip;
    const stride = clip.name === 'crouch_walk';
    if (clip.duration <= 0) return clip;
    const hipsPos = clip.tracks.find(track => track.name === 'hips.position');
    const hipsRot = clip.tracks.find(track => track.name === 'hips.quaternion');
    const rotations = legs.map(leg => leg.map(joint => clip.tracks.find(track => track.name === `${joint.name}.quaternion`)));
    if (!hipsPos || !hipsRot || rotations.some(leg => leg.some(track => !track))) return clip;
    const sampleHip = hipsRot.createInterpolant();
    const times = [], positions = [];
    const rotationsOut = legs.map(() => [[], [], []]);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, time = t * clip.duration;
      const shift = stride ? Math.sin(2 * Math.PI * (t + .0625)) : 0;
      hip.set(shift * .019, .625 - (stride ? .010 : .004) * (1 - Math.cos(4 * Math.PI * t)),
        stride ? .122 : .138);
      qHip.fromArray(sampleHip.evaluate(time));
      times.push(time);
      positions.push(...hip);
      legs.forEach(([thigh], side) => {
        const phase = (t + side * .5) % 1;
        const swing = stride ? Math.max(0, (phase - support) / (1 - support)) : 0;
        const ease = swing * swing * (3 - 2 * swing);
        // Supported shoe travels back at a constant rate. The elevated return
        // path meets the planted path at the same position and velocity.
        const strideZ = stride ? travel * (phase / support - .5 - ease / support) : 0;
        ankle.set(side ? -.124 : .124, .0925 + (stride ? .102 * Math.sin(Math.PI * swing) ** 2 : 0), strideZ);
        anchor.copy(thigh.position).applyQuaternion(qHip).add(hip);
        dir.subVectors(ankle, anchor);
        const reach = dir.length();
        dir.divideScalar(reach);
        pole.copy(forward).addScaledVector(dir, -dir.dot(forward)).normalize();
        const upper = .43, lower = .41;
        const along = (upper ** 2 - lower ** 2 + reach ** 2) / (2 * reach);
        knee.copy(anchor).addScaledVector(dir, along).addScaledVector(pole, Math.sqrt(Math.max(0, upper ** 2 - along ** 2)));
        qThigh.setFromUnitVectors(down, world.subVectors(knee, anchor).normalize()).multiply(base[side][0]);
        qShin.setFromUnitVectors(down, world.subVectors(ankle, knee).normalize()).multiply(base[side][1]);
        rotationsOut[side][0].push(...q.copy(qHip).invert().multiply(qThigh));
        rotationsOut[side][1].push(...q.copy(qThigh).invert().multiply(qShin));
        rotationsOut[side][2].push(...q.copy(qShin).invert().multiply(base[side][2]));
      });
    }
    const newPelvis = new VectorKeyframeTrack(hipsPos.name, times, positions);
    groundedPelvis.add(newPelvis);
    const replacement = new Map([[hipsPos, newPelvis]]);
    rotations.forEach((leg, side) => leg.forEach((track, index) => {
      replacement.set(track, new QuaternionKeyframeTrack(track.name, times, rotationsOut[side][index]));
    }));
    return new AnimationClip(clip.name, clip.duration, clip.tracks.map(track => replacement.get(track) ?? track));
  });
}
