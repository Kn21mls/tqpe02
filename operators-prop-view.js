// Scope replay transforms to a draw. The caller yields prepared render meshes, never physics bodies.
export function withOperatorsPropView(frame,lookup,draw,touched=[]) {
  if (!frame?.propTrack && !frame?.objectIds?.length) return draw();
  const ids = new Set([...(frame.objectIds ?? []),...touched.slice(0,2)]);
  const state = new Map((frame.objects ?? []).map(([id,p,q])=>[id,{p,q}]));
  const restore = [];
  try {
    for (const id of ids) {
      const mesh = lookup(id);
      if (!mesh) continue;
      restore.push([mesh,mesh.visible,mesh.position.clone(),mesh.quaternion.clone()]);
      const pose = state.get(id);
      mesh.visible = Boolean(pose);
      if (pose) {
        mesh.position.fromArray(pose.p);
        mesh.quaternion.fromArray(pose.q);
        mesh.updateMatrixWorld(true);
      }
    }
    return draw();
  } finally {
    for (const [mesh,visible,p,q] of restore) {
      mesh.visible = visible;
      mesh.position.copy(p);
      mesh.quaternion.copy(q);
      mesh.updateMatrixWorld(true);
    }
  }
}
