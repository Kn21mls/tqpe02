// Two rigid links on each authored rig. This only poses the bones: it never
// moves the camera, the collider, or the furniture.
import {MathUtils, Matrix4, Quaternion, Vector3} from 'three';

const validPoint = p => (Array.isArray(p) || ArrayBuffer.isView(p)) &&
  p.length === 3 && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]);

// Packed pupil v1/v2: the hand mesh is centred 95 mm down its +Y
// bone, with about 26 mm depth along +Z. These offsets affect pixels
// only; the gameplay contact stays exactly at the original ray hit.
const palmCenter = .095;
const settledHandAngle = MathUtils.degToRad(110);

export function createGripArmIK(root) {
  const bones = new Map();
  let fingered = false;
  root.traverse(b => {
    if (b.isBone) bones.set(b.name.replace(/[._](?=[LR]$)/, ''), b);
    if (b.isSkinnedMesh && b.material.name === 'features') fingered = true;
  });
  const arms = [1, -1].map(sign => {
    const side = sign > 0 ? 'L' : 'R';
    const upper = bones.get('upper_arm' + side), lower = bones.get('forearm' + side);
    const hand = bones.get('hand' + side);
    return upper && lower?.parent === upper && hand?.parent === lower
      ? {upper, lower, hand, sign, u: new Quaternion(), l: new Quaternion(), h: new Quaternion(), faceSign: 0, scale: hand.scale.clone()} : null;
  });
  if (arms.some(arm => !arm)) return null;

  const contact = new Vector3(), aim = new Vector3(), tangent = new Vector3(), normal = new Vector3();
  const realBrace = new Vector3(), contactNormal = new Vector3(), braceNormal = new Vector3();
  const outward = new Vector3(), fingers = new Vector3(), handX = new Vector3(), handZ = new Vector3();
  const up = new Vector3(), forward = new Vector3(), rootPosition = new Vector3();
  const wristContact = new Vector3(), otherFace = new Quaternion();
  const handBasis = new Matrix4(), handRotation = new Quaternion(), animatedHand = new Quaternion();
  const local = new Vector3(), shoulder = new Vector3(), elbow = new Vector3(), wrist = new Vector3();
  const direction = new Vector3(), pole = new Vector3(), worldElbow = new Vector3();
  const axis = new Vector3(), desired = new Vector3(), side = new Vector3();
  const parentRotation = new Quaternion(), original = new Quaternion(), swing = new Quaternion();
  const rootRotation = new Quaternion();
  let device = false, applied = false, weight = 0, previousId = null, primary = 1, measuredBrace = false, braceWeight = 0;

  function readNormal(target, value) {
    if (!validPoint(value)) return target.set(0, 0, 0);
    target.fromArray(value);
    return target.lengthSq() > .25 ? target.normalize() : target.set(0, 0, 0);
  }

  function restore() {
    if (!applied) return;
    for (const {upper, lower, hand, u, l, h, scale} of arms) {
      upper.quaternion.copy(u);
      lower.quaternion.copy(l);
      hand.quaternion.copy(h);
      if (device) hand.scale.copy(scale);
    }
    device = applied = false;
  }

  // Shortest swing toward the destination, preserving the authored axial roll.
  function orient(bone, from, to, destination, blend) {
    axis.subVectors(to, from).normalize();
    desired.subVectors(destination, from).normalize();
    if (desired.lengthSq() < .01 || axis.lengthSq() < .01) return;
    bone.parent.getWorldQuaternion(parentRotation).invert();
    axis.applyQuaternion(parentRotation);
    desired.applyQuaternion(parentRotation);
    swing.setFromUnitVectors(axis, desired);
    original.copy(bone.quaternion);
    bone.quaternion.premultiply(swing);
    bone.quaternion.slerp(original, 1 - blend);
    bone.updateWorldMatrix(false, true);
  }

  function fitPalm(surfaceNormal, sign, maxReach) {
    if (surfaceNormal.lengthSq() < .5) return 0;
    outward.copy(surfaceNormal);
    up.set(0, 1, 0).applyQuaternion(rootRotation);
    forward.set(0, 0, -1).applyQuaternion(rootRotation);
    // A regular wall brace opens upwards; a top brace rests away from the
    // body. The blend is continuous on rounded/tilting pieces.
    const top = MathUtils.smoothstep(outward.dot(up), .28, .84);
    root.getWorldPosition(rootPosition);
    // Low rail and chair grips can point down, so reaching towards the top
    // of a surface doesn't force a fully extended arm to bend backwards.
    const height = fingers.subVectors(aim, rootPosition).dot(up);
    const lift = MathUtils.smoothstep(height, 1.03, 1.14);
    const pitch = Math.PI * (1 - lift);
    fingers.copy(up).multiplyScalar(Math.cos(pitch))
      .addScaledVector(side, Math.sin(pitch) * sign).lerp(forward, top);
    fingers.addScaledVector(outward, -fingers.dot(outward)).normalize();
    if (fingers.lengthSq() < .5) return 0;
    const clearance = fingered ? .037 : MathUtils.lerp(.036, .023, top);
    wristContact.copy(aim).addScaledVector(outward, clearance).addScaledVector(fingers, -palmCenter);
    // Slightly overreaching still benefits from turning the hand onto the
    // face; fade rather than snap back to the wrist-only pose at full reach.
    const amount = 1 - MathUtils.smoothstep(wristContact.distanceTo(shoulder), maxReach + .024, maxReach + .105);
    aim.lerp(wristContact, amount);
    return amount;
  }

  function orientPalm(arm, blend) {
    const {hand} = arm;
    hand.getWorldQuaternion(animatedHand);
    if (fingered) {
      // V3 thumbs point towards the body. The thin axis is X in hand space.
      handX.copy(outward).multiplyScalar(arm.sign);
      handZ.crossVectors(handX, fingers).normalize();
      handRotation.setFromRotationMatrix(handBasis.makeBasis(handX, fingers, handZ));
    } else {
      handZ.copy(outward);
      handX.crossVectors(fingers, handZ).normalize();
      handRotation.setFromRotationMatrix(handBasis.makeBasis(handX, fingers, handZ));
      // The legacy v2 pupil has symmetric mitten geometry, no finger/palm rig.
      // Use the nearer thin face, but keep that choice while grip persists
      // so arm motion cannot cause a one-frame 180-degree flip.
      if (!arm.faceSign) {
        otherFace.setFromRotationMatrix(handBasis.makeBasis(handX.negate(), fingers, handZ.negate()));
        arm.faceSign = animatedHand.angleTo(handRotation) <= animatedHand.angleTo(otherFace) ? 1 : -1;
        handX.negate();
        handZ.negate();
      }
      if (arm.faceSign < 0)
        handRotation.setFromRotationMatrix(handBasis.makeBasis(handX.negate(), fingers, handZ.negate()));
    }
    hand.parent.getWorldQuaternion(parentRotation).invert();
    handRotation.premultiply(parentRotation);
    const angle = hand.quaternion.angleTo(handRotation);
    hand.quaternion.slerp(handRotation, fingered ? blend : blend * Math.min(1, settledHandAngle / Math.max(angle, .001)));
    hand.updateWorldMatrix(false, true);
  }

  function solve(arm, effort, blend, surfaceNormal) {
    const {upper, lower, hand, sign} = arm;
    upper.getWorldPosition(shoulder);
    lower.getWorldPosition(elbow);
    hand.getWorldPosition(wrist);
    const a = shoulder.distanceTo(elbow), b = elbow.distanceTo(wrist);
    if (a < .05 || b < .05) return;
    const fit = fitPalm(surfaceNormal, sign, a + b - .012);
    direction.subVectors(aim, shoulder);
    const range = direction.length();
    if (range < .001) return;
    direction.multiplyScalar(1 / range);
    const reach = MathUtils.clamp(range, Math.abs(a - b) + .012, a + b - .012);
    aim.copy(shoulder).addScaledVector(direction, reach);
    const h = (a * a - b * b + reach * reach) / (2 * reach);
    // Elbows bend down and slightly out, with a wider base under load.
    pole.set(sign * (.33 + .20 * effort), -.93, .22).applyQuaternion(rootRotation);
    pole.addScaledVector(direction, -pole.dot(direction));
    if (pole.lengthSq() < .025) {
      pole.set(sign, 0, 0).applyQuaternion(rootRotation);
      pole.addScaledVector(direction, -pole.dot(direction));
    }
    pole.normalize();
    worldElbow.copy(shoulder).addScaledVector(direction, h)
      .addScaledVector(pole, Math.sqrt(Math.max(0, a * a - h * h)));
    orient(upper, shoulder, elbow, worldElbow, blend);
    // The lower limb follows the blended real elbow, not the ideal location.
    lower.getWorldPosition(elbow);
    hand.getWorldPosition(wrist);
    orient(lower, elbow, wrist, aim, blend);
    if (fit > 0) orientPalm(arm, blend * fit);
  }

  return {
    restore,
    reset() { restore(); weight = braceWeight = 0; previousId = null; },
    // The phone carries articulated fingers. Drive the authored sleeves to
    // both wrists and restore the original mitten bones before the next mix.
    poseDevice(positive, negative) {
      restore();
      root.getWorldQuaternion(rootRotation);
      for (const arm of arms) {
        arm.u.copy(arm.upper.quaternion);
        arm.l.copy(arm.lower.quaternion);
        arm.h.copy(arm.hand.quaternion);
        arm.scale.copy(arm.hand.scale);
        aim.copy(arm.sign > 0 ? positive : negative);
        solve(arm, 0, 1, normal.set(0,0,0));
        arm.hand.scale.multiplyScalar(.01);
      }
      device = applied = true;
    },
    pose(grip, dt) {
      restore();
      let active = validPoint(grip?.world), braceFound = false;
      if (active) {
        local.fromArray(grip.world);
        root.worldToLocal(local);
        // Don't pull the arms behind the body or twist them while facing away.
        active = local.z < -.075;
        if (active) {
          contact.fromArray(grip.world);
          root.getWorldQuaternion(rootRotation);
          side.set(1, 0, 0).applyQuaternion(rootRotation);
          tangent.copy(side);
          if (validPoint(grip.normal)) {
            normal.fromArray(grip.normal).normalize();
            tangent.addScaledVector(normal, -tangent.dot(normal));
            if (tangent.lengthSq() < .04) tangent.crossVectors(normal, pole.set(0, 1, 0));
            if (tangent.dot(side) < 0) tangent.negate();
          }
          tangent.normalize();
          if (grip.id !== previousId) {
            primary = local.x < 0 ? -1 : 1;
            braceWeight = 0;
            braceNormal.set(0, 0, 0);
            for (const arm of arms) arm.faceSign = 0;
          }
          previousId = grip.id;
          measuredBrace = Boolean(grip.brace);
          // Old/remote contacts have no measured surface. Keep their
          // existing wrist-target fallback rather than invent a palm plane.
          readNormal(contactNormal, grip.braceNormals ? grip.normal : null);
          const other = primary > 0 ? grip.brace?.right : grip.brace?.left;
          braceFound = validPoint(other);
          if (braceFound) {
            realBrace.fromArray(other);
            readNormal(braceNormal, primary > 0 ? grip.braceNormals?.right : grip.braceNormals?.left);
          }
        }
      }
      const step = Number.isFinite(dt) ? MathUtils.clamp(dt, 0, .05) : 0;
      weight = MathUtils.damp(weight, Number(active), active ? 24 : 20, step);
      // A measured edge can lose its support in one update. Ease only the
      // offhand away from the last measured point; the active lead remains locked.
      braceWeight = measuredBrace
        ? MathUtils.damp(braceWeight, Number(braceFound), braceFound ? 24 : 20, step) : 0;
      if (weight < .015) {
        weight = braceWeight = 0;
        previousId = null;
        return false;
      }
      const effort = active && Number.isFinite(grip.effort) ? MathUtils.clamp(grip.effort, 0, 1) : 0;
      for (const arm of arms) {
        arm.u.copy(arm.upper.quaternion);
        arm.l.copy(arm.lower.quaternion);
        arm.h.copy(arm.hand.quaternion);
        // Only an actual measured brace may override the offhand when a
        // geometry probe is available. Legacy remote hints retain their fallback.
        aim.copy(contact);
        let blend = weight, surfaceNormal = contactNormal;
        if (arm.sign !== primary) {
          if (measuredBrace) {
            if (braceWeight < .015) continue;
            aim.copy(realBrace);
            surfaceNormal = braceNormal;
            blend *= braceWeight;
          } else aim.addScaledVector(tangent, arm.sign * .18);
        }
        solve(arm, effort, blend, surfaceNormal);
      }
      applied = true;
      return true;
    },
  };
}
