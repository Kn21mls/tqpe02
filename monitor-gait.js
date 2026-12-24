import {Vector3} from 'three';

// The Hall Monitor walks on his hands. A palm that carries weight is nailed
// to one spot of the floor; the body travels over it. Distance drives the
// cycle, so no pace can make a hand skate. Pure numbers: no scene, no bones.
const mix = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const smooth = t => t * t * (3 - 2 * t);
const settle = (from, to, dt, rate) => mix(from, to, 1 - Math.exp(-dt * rate));

export const lensHeight = 1.40;     // his eyes over the floor; the body itself stays tall
const home = .48, poised = .64, spread = .37;   // palms under way, at rest, and aside
const crawl = {cycle: 2.1, duty: .5, offset: .5}, bound = {cycle: 2.9, duty: .36, offset: .34};

export function createMonitorGait(ground = (_x, y) => y) {
  const hands = [-1, 1].map(side => ({side, at: new Vector3(), from: new Vector3(), goal: new Vector3(), down: true, lift: 0, start: 0, time: -1}));
  const heading = new Vector3(), right = new Vector3(), travel = new Vector3(0, 0, -1), rest = new Vector3();
  let phase = 0, pace = 0, rush = 0, still = 1, ready = false, fall = 0, turn = 0, lastSide = 1;
  const body = {hands, dip: 0, roll: 0, sway: 0, twist: 0, landed: 0};

  const restOf = (hand, feet, reach) => rest.copy(feet).addScaledVector(heading, reach).addScaledVector(right, hand.side * spread);
  function land(hand, force) {
    hand.down = true;
    hand.time = -1;
    hand.lift = 0;
    hand.at.copy(hand.goal);
    fall -= force;
    body.landed = Math.max(body.landed, force / 1.9);
    lastSide = hand.side;
  }
  function raise(hand, start) {
    hand.down = false;
    hand.start = start;
    hand.from.copy(hand.at);
  }
  function carry(hand, u, height, throwing = 0) {
    // Peel off, swing past the shoulder, throw the arm out ahead of the gaze
    // and drop it back under the body with weight.
    hand.at.lerpVectors(hand.from, hand.goal, smooth(clamp(u * 1.06)));
    hand.at.addScaledVector(travel, throwing * Math.sin(Math.PI * clamp(u) ** 1.7));
    hand.lift = Math.sin(Math.PI * clamp(u) ** 1.25);
    hand.at.y += hand.lift * height;
  }
  return Object.assign(body, {
    reset() { ready = false; },
    update(dt, feet, yaw, dx, dz, {rushing = false, room = 9} = {}) {
      const distance = Math.hypot(dx, dz);
      heading.set(-Math.sin(yaw), 0, -Math.cos(yaw));
      right.set(Math.cos(yaw), 0, -Math.sin(yaw));
      body.landed = 0;
      if (!ready || Math.abs(hands[0].at.x - feet.x) + Math.abs(hands[0].at.z - feet.z) > 5) {
        for (const hand of hands) {
          hand.at.copy(restOf(hand, feet, poised));
          hand.at.y = ground(hand.at.x, feet.y, hand.at.z);
          hand.down = true; hand.time = -1; hand.lift = 0;
        }
        ready = true; pace = phase = fall = 0;
        body.dip = body.roll = body.sway = body.twist = 0;
      }
      pace = settle(pace, dt > 0 ? distance / dt : 0, dt, 5);
      rush = settle(rush, rushing ? 1 : 0, dt, 5);
      const moving = distance > .0005, ahead = Math.min(moving ? home : poised, Math.max(.3, room - (moving ? .55 : .25)));
      if (moving) {
        if (still > .1) {
          // Off a standstill the hand that rested longest goes first.
          const first = lastSide < 0 ? 1 : 0;
          phase = crawl.duty - (first ? crawl.offset : 0);
        }
        still = 0;
        travel.lerp(rest.set(dx / distance, 0, dz / distance), 1 - Math.exp(-dt * 14)).normalize();
        const cycle = mix(mix(1.25, crawl.cycle, clamp(pace / 3.3)), bound.cycle, rush);
        const duty = mix(crawl.duty, bound.duty, rush), offset = mix(crawl.offset, bound.offset, rush);
        phase = (phase + distance / cycle) % 1;
        const half = Math.min(duty * cycle / 2, Math.max(.2, room - ahead - .1));
        hands.forEach((hand, i) => {
          const p = (phase + i * offset + 1) % 1;
          if (p < duty) {
            if (!hand.down) land(hand, mix(1.5, 1.9, rush) * clamp(pace / 3));
            return;
          }
          if (hand.down) raise(hand, p);
          hand.time = -1;
          const u = (p - hand.start) / Math.max(.02, 1 - hand.start);
          hand.goal.copy(restOf(hand, feet, ahead)).addScaledVector(travel, half + (1 - p) * cycle);
          hand.goal.y = ground(hand.goal.x, feet.y, hand.goal.z);
          carry(hand, u, mix(.72, .80, rush), Math.min(mix(.42, .5, rush), Math.max(0, room - ahead - half - .1)) * clamp(pace / 2));
        });
      } else {
        still += dt;
        // At rest only re-place a palm the turning body has left behind.
        for (const hand of [...hands].sort((a, b) => (a.side === lastSide) - (b.side === lastSide))) {
          const other = hands[hand === hands[0] ? 1 : 0];
          const away = Math.hypot(restOf(hand, feet, ahead).x - hand.at.x, rest.z - hand.at.z);
          if (hand.down) {
            if (still < .05 || !other.down || away < (still < .8 ? .2 : .32)) continue;
            raise(hand, 0);
          }
          if (hand.time < 0) { hand.from.copy(hand.at); hand.time = 0; }
          hand.time += dt / .34;
          hand.goal.copy(restOf(hand, feet, ahead));
          hand.goal.y = ground(hand.goal.x, feet.y, hand.goal.z);
          if (hand.time >= 1) land(hand, .5);
          else carry(hand, hand.time, .16);
        }
      }
      // Weight: every contact drops the body onto that arm, a stiff spring
      // lifts it again; shoulders roll and turn over the loaded side.
      const load = (hands[1].down ? 1 : 0) - (hands[0].down ? 1 : 0), active = clamp(pace / 1.5);
      for (let left = Math.min(dt, .1); left > 0; left -= 1 / 120) {
        const h = Math.min(left, 1 / 120);
        fall += (-190 * body.dip - 19 * fall) * h;
        body.dip += fall * h;
        turn += (-120 * (body.roll - load * active) - 17 * turn) * h;
        body.roll += turn * h;
      }
      body.sway = body.roll * .045;
      body.twist = settle(body.twist, (hands[0].down ? 0 : 1) * active - (hands[1].down ? 0 : 1) * active, dt, 9);
      return body;
    }
  });
}
