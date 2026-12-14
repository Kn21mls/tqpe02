// RC07's legacy foot/eye rays miss furniture edges and horizontal rail bars.
export function playerSweepHeights(eye, flight) {
  return flight
    ? [.07, .22, .40, .57, .72, .78, .92, 1.05, 1.08, 1.18, 1.33, 1.48, eye + .055].filter(y => y <= eye + .055)
    : [.10, .72, .78, eye * .56, 1.03, 1.08, 1.12, eye + .055].filter(y => y <= eye + .055);
}

// A five-point footprint for horizontal surfaces with diagonal samples for edges.
// The padding is measured from the actual head/feet, not the camera pivot.
export function makeFlightClearance(probe, up, down, radius, hit) {
  const diag = radius * Math.SQRT1_2;
  const offsets = [[0,0], [radius,0], [-radius,0], [0,radius], [0,-radius],
    [diag,diag], [-diag,diag], [diag,-diag], [-diag,-diag]];
  return (position, eye, delta) => {
    if (!delta || !Number.isFinite(delta)) return 0;
    const rising = delta > 0;
    const skin = rising ? .12 : .035;
    const start = rising ? position.y : position.y - eye + skin;
    const padding = rising ? skin : skin * 2;
    let allowed = Math.abs(delta);
    for (const [x,z] of offsets) {
      probe.set(position.x + x, start, position.z + z);
      const contact = hit(probe, rising ? up : down, allowed + padding);
      if (!contact) continue;
      const distance = Number.isFinite(contact.distance) ? contact.distance : 0;
      allowed = Math.min(allowed, Math.max(0, distance - padding));
      if (!allowed) break;
    }
    return rising ? allowed : -allowed;
  };
}
