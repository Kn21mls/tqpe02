// Optical and recording limits belong to the device, never to a client request.
export const phone = Object.freeze({
  id: 'phone', verticalFov: 60, aspect: 2, clipMs: 24_000, maxClips: 6,
});

export function lensContains(camera, point, device = phone) {
  const dx = point[0]-camera[0], dy = point[1]-camera[1], dz = point[2]-camera[2];
  const sy = Math.sin(camera[3]), cy = Math.cos(camera[3]);
  const sp = Math.sin(camera[4]), cp = Math.cos(camera[4]);
  const horizontal = -sy*dx - cy*dz;
  const depth = cp*horizontal + sp*dy;
  const height = depth * Math.tan(device.verticalFov * Math.PI/360);
  // The central subject cone still applies inside the optical rectangle.
  return depth >= Math.hypot(dx,dy,dz)*Math.cos(Math.PI/5) &&
    Math.abs(cp*dy - sp*horizontal) <= height && Math.abs(cy*dx - sy*dz) <= height*device.aspect;
}

export function finderProfile(quality, mobile, slow, close) {
  const economy = quality === 'potato' || slow;
  const small = mobile || quality === 'low';
  const width = economy ? 320 : small ? 480 : 768;
  const fps = slow ? 9 : economy ? 15 : small ? 20 : 30;
  return {width:close ? width : Math.min(384,width), fps:close ? fps : Math.min(12,fps)};
}
