import {Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Vector3, WebGLRenderTarget} from 'three';
import {phone} from './operator-device.js';

// This is an optical output for the existing world replay, never a second
// simulation. Keep the physical screen dark between projections and rematches.
// A missing or mismatched sidecar stays on the original direct replay route.
export function createOperatorsProjection(scene, review, seatId, economy) {
  const seat = review?.seats.find(item => item.id === seatId);
  if (!seat || review?.roomId !== 'room.305' || review.screen?.id !== 'screen.305.board') return null;
  const {screen} = review;
  const center = new Vector3().fromArray(screen.position);
  const normal = new Vector3().fromArray(screen.direction).normalize();
  const viewer = new PerspectiveCamera(30, 1, .04, 55);
  viewer.position.fromArray(seat.position);
  viewer.position.y += .75; // validated seated eye, not the chair base
  viewer.rotation.order = 'YXZ';
  viewer.lookAt(center);
  const straight = viewer.rotation.clone();
  viewer.updateMatrixWorld(true);
  const span = Math.min(screen.width, screen.height * phone.aspect);
  const resolution = economy ? 320 : 512;
  const texture = new WebGLRenderTarget(resolution, resolution / phone.aspect);
  const surface = new Mesh(new PlaneGeometry(span, span / phone.aspect),
    new MeshBasicMaterial({map:texture.texture}));
  surface.position.copy(center).addScaledVector(normal,.006);
  surface.quaternion.setFromUnitVectors(new Vector3(0,0,1),normal);
  surface.visible = false;
  scene.add(surface);
  let views = 0, lastTime = -Infinity, lastClip;
  return {
    get frames() { return views; },
    project(renderer, lens, frame, renderTape, renderClass, gaze) {
      // Local to the seat. Looking away must not pan the recorded lens or
      // broadcast a new actor pose to the other audience members.
      viewer.rotation.set(straight.x + (gaze?.pitch ?? 0), straight.y + (gaze?.yaw ?? 0), 0, 'YXZ');
      viewer.updateMatrixWorld(true);
      viewer.aspect = lens.aspect;
      const distance = viewer.position.distanceTo(center);
      // Keep room context around the uncropped 2:1 tape image, including
      // on landscape touch screens. Black bars are the original unlit LCD.
      const height = Math.max(screen.height*1.6, span*1.7/viewer.aspect);
      viewer.fov = 360 / Math.PI * Math.atan(height / (2*distance));
      viewer.updateProjectionMatrix();
      if (!frame) {
        lastClip = undefined;
        lastTime = -Infinity;
        renderClass(viewer);
        return;
      }
      if (frame.clipId !== lastClip || frame.at < lastTime || (frame.end && frame.at !== lastTime) ||
          frame.at-lastTime >= 1000 / (economy ? 12 : 20)) {
        const target = renderer.getRenderTarget(), clear = renderer.autoClear;
        const shadowUpdate = renderer.shadowMap.autoUpdate;
        try {
          renderer.autoClear = true;
          renderer.shadowMap.autoUpdate = false;
          renderer.setRenderTarget(texture);
          lens.aspect = phone.aspect;
          lens.fov = phone.verticalFov;
          lens.zoom = 1;
          lens.updateProjectionMatrix();
          renderTape(lens);
          lastClip = frame.clipId;
          lastTime = frame.at;
          views++;
        } finally {
          renderer.setRenderTarget(target);
          renderer.shadowMap.autoUpdate = shadowUpdate;
          renderer.autoClear = clear;
        }
      }
      surface.visible = true;
      try { renderClass(viewer); }
      finally { surface.visible = false; }
    },
    dispose() {
      scene.remove(surface);
      texture.dispose();
      surface.geometry.dispose();
      surface.material.dispose();
    },
  };
}
