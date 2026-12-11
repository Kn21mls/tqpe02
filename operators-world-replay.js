import {Group, Mesh, MeshBasicMaterial, PerspectiveCamera, SphereGeometry} from 'three';

// Clip review reuses the school scene. This isolated layer must not change
// live player pose, collision, door state, media permissions or map assets.
export function createOperatorsWorldReplay(scene) {
  const camera = new PerspectiveCamera();
  const markers = new Group();
  const geometry = new SphereGeometry(.10, 8, 6);
  const actorMaterial = new MeshBasicMaterial({color:0x9fbac4, depthTest:true});
  const eventMaterial = new MeshBasicMaterial({color:0xe7a757, depthTest:true});
  const actors = Array.from({length:3}, () => new Mesh(geometry, actorMaterial));
  const event = new Mesh(geometry, eventMaterial);
  const panel = [...actors, event];
  markers.add(...panel);
  markers.visible = false;
  scene.add(markers);
  let pose;

  return {
    setFrame(frame) {
      pose = frame?.camera;
      markers.visible = !!pose;
      if (!frame) return;
      for (const [index, mesh] of actors.entries()) {
        const actor = frame.actors[index]?.[1];
        mesh.visible = !!actor;
        if (actor) mesh.position.fromArray(actor);
      }
      const latest = frame.events.at(-1);
      event.visible = !!latest && frame.at - latest.at <= 750;
      if (event.visible) event.position.fromArray(latest.position);
    },
    view(live) {
      if (!pose) return null;
      camera.copy(live, false);
      camera.position.fromArray(pose);
      camera.rotation.set(pose[4] ?? 0, pose[3], 0, 'YXZ');
      camera.updateMatrixWorld();
      return camera;
    },
    dispose() {
      scene.remove(markers);
      geometry.dispose();
      actorMaterial.dispose();
      eventMaterial.dispose();
      pose = null;
    },
  };
}
