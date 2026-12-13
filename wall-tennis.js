const maxScore = 999;
const flightLimit = 8;

// Observed solver normals are not necessarily oriented toward the ball. A true
// reflection reverses the normal component in either orientation; a grazing touch does not.
export function tennisContact(normal, before, after) {
  if (normal.x * normal.x + normal.y * normal.y + normal.z * normal.z < .9) return null;
  if (Math.abs(normal.y) >= .72) return before.y < -.6 && after.y > before.y + .5 ? 'ground' : null;
  if (Math.abs(normal.y) > .3) return null;
  const enter = before.x * normal.x + before.y * normal.y + before.z * normal.z;
  const exit = after.x * normal.x + after.y * normal.y + after.z * normal.z;
  return Math.abs(enter) > 1 && enter * exit < -.25 ? 'wall' : null;
}

export function createWallTennis(onStatus, onVolley) {
  let phase = 'idle', streak = 0, elapsed = 0, floorBounces = 0, floorTouched = false;
  let handTime = 0;
  function show() { onStatus?.({streak, phase}); }
  function reset(nextPhase) {
    handTime = 0;
    streak = 0;
    phase = nextPhase;
    onVolley?.('reset');
    show();
  }
  return {
    select() { reset('ready'); },
    launch() {
      handTime = 0;
      phase = 'flight';
      elapsed = floorBounces = 0;
      floorTouched = false;
      onVolley?.('launch');
      show();
    },
    // A separate click raises a hand briefly. It can precede the rebound,
    // but retrieval still needs a real reflection and a reachable ball.
    tracking() { return phase === 'flight' || phase === 'returned'; },
    reach() {
      if (!this.tracking()) return false;
      handTime = .48;
      return true;
    },
    readyToCatch() { return phase === 'returned' && handTime > 0; },
    cancelReach() { handTime = 0; },
    tick(dt) {
      handTime = Math.max(0, handTime - dt);
      if (phase !== 'flight' && phase !== 'returned') return false;
      if ((elapsed += dt) >= flightLimit) { reset('miss'); return false; }
      return true;
    },
    noteFloor() { floorTouched = true; },
    impact(kind) {
      if (phase !== 'flight' && phase !== 'returned') return;
      if (kind === 'ground') floorTouched = true;
      if (kind === 'wall' && phase === 'flight') {
        phase = 'returned';
        streak = Math.min(maxScore, streak + 1);
        show();
      } else if (kind === 'ground' && (phase === 'flight' || ++floorBounces > 1)) reset('miss');
    },
    retrieve() {
      handTime = 0;
      if (phase === 'flight') reset('ready');
      else if (phase !== 'ready') {
        if (phase === 'returned') onVolley?.(floorTouched ? 'reset' : 'clean');
        phase = 'ready'; show();
      }
    },
    drop() { reset('ready'); },
    discard() { reset('idle'); },
  };
}
