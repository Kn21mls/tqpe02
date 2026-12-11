// Diagnostic camera only: the authored player spawn, pose and physics never move.
export const perfRouteId = 'school-six-views-v1';
const order = ['atrium', 'glass-gallery', 'lounge', 'physics-room', 'information-centre', 'ground-floor'];
export function perfRouteCoverage(renderedViews) {
  const rendered = new Set(renderedViews);
  const missingViewIds = order.filter(id => !rendered.has(id));
  return {completeCoverage: missingViewIds.length === 0, missingViewIds};
}
const sliceMs = 4000;
export const perfRouteLength = order.length * sliceMs;

export function createPerfRoute(spawns) {
  const views = order.map(id => spawns.find(spot => spot.id === id));
  if (views.some(spot => !spot)) return null;
  return elapsed => {
    if (!(elapsed >= 0 && elapsed < perfRouteLength)) return null;
    const index = Math.floor(elapsed / sliceMs), local = (elapsed % sliceMs) / sliceMs;
    const {id, position, direction} = views[index];
    const [x, y, z] = direction;
    return {
      id, position, pitch: Math.asin(Math.max(-1, Math.min(1, y))),
      yaw: Math.atan2(-x, -z) + (local - .5) * Math.PI / 2,
    };
  };
}
