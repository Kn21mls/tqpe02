import {pairedRoomLeaf} from './doors.js';

export function closeNetworkRoomDoors(doors) {
  for (const hinge of new Set(doors.values())) {
    hinge.rotation.y = 0;
    hinge.updateMatrix();
    hinge.updateMatrixWorld(true);
  }
}

// The game can legitimately traverse this paired portal after opening it.
// Use one actual mirrored open pose solely for the reachability graph, not
// visibility or swept body collision. All other closed leaves remain solid.
export function withRC07PortalOpen(doors, build) {
  const leaves = [...new Set(doors.values())].filter(pairedRoomLeaf);
  if (leaves.length !== 2 || pairedRoomLeaf(leaves[0]) !== leaves[1]) {
    throw new Error('RC07 paired navigation portal is missing');
  }
  const angles = leaves.map(hinge => hinge.rotation.y);
  try {
    leaves.forEach((hinge,index) => {
      hinge.rotation.y = (index ? -1 : 1) * Math.PI / 2;
      hinge.updateMatrix();
      hinge.updateMatrixWorld(true);
    });
    return build();
  } finally {
    leaves.forEach((hinge,index) => {
      hinge.rotation.y = angles[index];
      hinge.updateMatrix();
      hinge.updateMatrixWorld(true);
    });
  }
}
