import {Quaternion, Vector3} from 'three';

const unit = value => Math.max(0, Math.min(1, value));
const pitch = new Vector3(1, 0, 0);

// A 55 cm tag is shorter than the bent v1 rig's 82 cm face overhang.
// Repose only the five upper-body joints for the victim's draw. A camera
// dolly could put the lens through a wall or out of a closed locker.
export function createCaptureFraming(root, bones) {
  const joints = ['chest', 'neck', 'head', 'upper_arm.L', 'upper_arm.R']
    .map(name => bones.get(name)?.bone);
  if (joints.some(joint => !joint)) return (_eye, _reach, draw) => draw();
  const [chest, neck, head, left, right] = joints;
  const saved = joints.map(joint => joint.quaternion.clone());
  const counter = new Quaternion();
  const pieces = [], culling = [];
  root.traverse(node => { if (node.isSkinnedMesh) pieces.push(node); });

  return (eye, reach, draw) => {
    const x = eye.x - root.position.x, z = eye.z - root.position.z;
    const height = eye.y - root.position.y;
    const distance = Math.hypot(x, z);
    // Deliberately scoped to the checked contact envelope. Never guess a
    // look direction for coincident poses or re-pose a departing actor.
    if (!(distance >= .54 && distance <= 1.08 && height >= .47 && height <= 1.9) ||
        x * Math.sin(root.rotation.y) + z * Math.cos(root.rotation.y) > -.98 * distance) return draw();

    const close = unit((1.04 - distance) / .49);
    const upright = (.91 * chest.rotation.x + .205) * close;
    const bow = .94 * close;
    const lookDown = .68 + 1.26 * Math.min(1.05, Math.max(0, 1.62 - height));
    const spread = .20 * reach;
    for (let i = 0; i < joints.length; i++) saved[i].copy(joints[i].quaternion);
    for (let i = 0; i < pieces.length; i++) culling[i] = pieces[i].frustumCulled;
    try {
      // Three caches skinned bounds from an earlier pose. In this close-up
      // that can reject the mouth and teeth while the face is on screen.
      for (const piece of pieces) piece.frustumCulled = false;
      // Unfold the torso but keep the neck craned toward the player. Preserve
      // the authored reaching stroke and let the forearms frame the lens.
      chest.rotateX(-upright);
      neck.rotateX(bow);
      head.rotateX(upright * lookDown - bow);
      // Undo the pitch in the chest's axes, not the arms' splayed local
      // axes. The hands must stay within the original stance in doorways.
      counter.setFromAxisAngle(pitch, upright);
      left.quaternion.premultiply(counter);
      right.quaternion.premultiply(counter);
      left.rotateZ(-spread);
      right.rotateZ(spread);
      root.updateMatrixWorld(true);
      return draw();
    } finally {
      for (let i = 0; i < pieces.length; i++) pieces[i].frustumCulled = culling[i];
      for (let i = 0; i < joints.length; i++) joints[i].quaternion.copy(saved[i]);
      root.updateMatrixWorld(true);
    }
  };
}
