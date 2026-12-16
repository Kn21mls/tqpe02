import {roomBeatPCM} from './room-beat-foley.js';

// Exterior wash, window transmission (Hz), first wall return (ms), reflectivity.
// Curtains and lockers absorb transients. Long, hard rooms send them back late.
const rooms = {
  corridor:  [.022,  550, 39, .32],
  classroom: [.014,  365, 18, .17],
  305:       [.011,  290, 16, .12],
  gallery:   [.029, 1020, 47, .35],
  atrium:    [.024,  820, 72, .38],
  gym:       [.018,  530, 86, .46],
  hall:      [.012,  310, 63, .21],
  canteen:   [.021,  720, 44, .40],
  locker:    [.009,  260, 12, .14],
  entry:     [.034, 1350, 27, .26],
  stairs:    [.025,  650, 51, .36],
};
const profile = zone => Object.hasOwn(rooms, zone) ? rooms[zone] : rooms.corridor;
const clamp = (n, low = 0, high = 1) => Number.isFinite(n) ? Math.max(low, Math.min(high, n)) : 0;
const levels = {relay: .205, drag: .145, bell: .096, footfall: .195};
const rate = 12000; // Low-passed distant sounds can use one modest source rate.

// Two correlated channels of passing street wash under a slow crosswind. Use
// band-limited random pressure, not another harmonic on the lamp oscillator.
// Spread synthesis across visible gameplay frames. No long startup task,
// idle callbacks or timers that could outlive a match.
function* street(context) {
  const count = 19 * rate;
  const buffer = context.createBuffer(2, count, rate);
  const left = buffer.getChannelData(0), right = buffer.getChannelData(1);
  let seed = 3187, road = 0, sub = 0, a = 0, b = 0;
  function noise() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2147483648 - 1;
  }
  for (let block = 0; block < count; block += 32) {
    if (block && block % 4096 === 0) yield;
    const t = block / rate;
    const rise = (t - 10) / 2.3;
    const pass = .74 / (1 + rise * rise);
    const wind = .22 + .035 * Math.sin(t * 1.32) + .04 * Math.sin(t * .71);
    const l = wind + pass / (1 + (rise + .7) ** 2);
    const r = wind + pass / (1 + (rise - .7) ** 2);
    for (let i = block; i < block + 32 && i < count; i++) {
      const seam = Math.min(1, i / 120, (count - 1 - i) / 120);
      road += .084 * (noise() - road);
      sub += .023 * (road - sub);
      a += .37 * (noise() - a);
      b += .37 * (noise() - b);
      const rumble = (road - sub) * (.44 + pass);
      left[i] = seam * (rumble + a * l);
      right[i] = seam * (rumble + b * r);
    }
  }
  return buffer;
}

// Original dry contacts. Keep the familiar heel/scuff and relay timbres,
// but use their own room returns, never the footsteps/effects mixer send.
export function afterHoursPCM(kind, zone) {
  const [, , delay, wet] = profile(zone);
  const dry = kind === 'footfall' || kind === 'relay'
    ? roomBeatPCM(kind === 'footfall' ? 'step' : 'after', rate)
    : new Float32Array(kind === 'bell' ? 1.72 * rate : .83 * rate);
  if (kind === 'bell' || kind === 'drag') {
    let seed = 908, grain = 0;
    for (let i = 0; i < dry.length; i++) {
      const t = i / rate, x = 2 * Math.PI * t;
      if (kind === 'bell') {
        // The decaying edge of a bell through glass, two nearly beating modes.
        const tail = Math.exp(-2.8 * t) * Math.min(1, t * 19);
        dry[i] = tail * (.36 * Math.sin(x * 528) + .18 * Math.sin(x * 530.6)
          + .19 * Math.sin(x * 847) * Math.exp(-3 * t));
      } else {
        // A rubber chair glide catches, shifts weight, then slips free.
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        grain += .32 * (seed / 2147483648 - 1 - grain);
        const pressure = Math.sin(Math.PI * i / dry.length) ** 2;
        const slip = .6 + .25 * Math.sin(x * (12 + t * 9)) + .15 * Math.sin(x * 39);
        dry[i] = pressure * slip * (.72 * grain + .24 * Math.sin(x * (189 - 43 * t) + .6 * Math.sin(17 * x)));
      }
      dry[i] *= Math.min(1, (dry.length - 1 - i) / (.06 * rate));
    }
  }
  // Bake two soft, irregular reflections once per cue, no second convolver.
  const first = Math.round(rate * delay / 1000), second = Math.round(first * 2.31);
  const data = new Float32Array(dry.length + second);
  data.set(dry);
  let damped = 0;
  for (let i = 0; i < dry.length; i++) {
    damped += .41 * (dry[i] - damped);
    data[i + first] += wet * damped;
    data[i + second] -= wet * .52 * damped;
  }
  return data;
}

export function createAfterHoursAudio(context, bus, voices, setHush) {
  const prepare = street(context);
  let air, wash, room, voice, lastMode, lastPhase, quiet = 0, nextUpdate = 0;
  function start(zone) {
    const source = context.createBufferSource();
    source.loop = true;
    source.buffer = wash;
    const filter = context.createBiquadFilter(), gain = context.createGain();
    filter.type = 'lowpass';
    filter.frequency.value = profile(zone)[1];
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(bus);
    source.start();
    air = {source, filter, gain};
  }
  function silence() {
    if (voice) {
      voice.gain.gain.setTargetAtTime(0, context.currentTime, .012);
      voice.source.stop(context.currentTime + .066);
      voice = null;
    }
    if (quiet) {
      quiet = 0;
      setHush(0);
      room = null;
    }
  }
  function stop() {
    silence();
    if (!air) return;
    air.source.stop();
    air.source.disconnect();
    air.gain.disconnect();
    air.filter.disconnect();
    room = air = null;
  }
  function strike({zone, kind}) {
    voices.play(false, () => {
      const data = afterHoursPCM(kind, zone);
      const source = context.createBufferSource(), filter = context.createBiquadFilter(), gain = context.createGain();
      source.buffer = context.createBuffer(1, data.length, rate);
      source.buffer.getChannelData(0).set(data);
      filter.type = 'lowpass';
      gain.gain.value = 0;
      const pan = context.createStereoPanner?.();
      source.connect(filter).connect(gain);
      if (pan) gain.connect(pan).connect(bus);
      else gain.connect(bus);
      voice = {source, filter, gain, pan, until: context.currentTime + data.length / rate};
      return {source, nodes: pan ? [source, filter, gain, pan] : [source, filter, gain]};
    });
  }
  function update(frame, intensity) {
    const {zone, mode, phase, kind, pan, distance, occluded} = frame;
    if (lastMode !== mode) { silence(); lastMode = mode; lastPhase = null; }
    const signal = phase === 'signal' && lastPhase !== phase;
    lastPhase = phase;
    if (!frame.active) { stop(); return; }
    wash ??= prepare.next().value;
    if (!air && wash) start(zone);
    const allowed = mode === 'free' || mode === 'operators' || mode === 'hunt' ||
      (mode === 'seek' && kind === 'relay');
    const amount = allowed && Object.hasOwn(levels, kind) ? clamp(frame.strength) * intensity : 0;
    if (!amount || phase === 'idle' || (phase === 'hush' && voice)) silence();
    const now = context.currentTime;
    const next = profile(zone);
    // A noticeable dip in the steady lamp can precede a very quiet cue.
    const loss = phase === 'hush' || phase === 'signal' ? Math.sqrt(amount) : 0;
    if (room !== next || Math.abs(loss - quiet) > .04 || (!loss && quiet)) {
      const time = room === next ? (loss ? .18 : .63) : .48;
      air?.gain.gain.setTargetAtTime(next[0] * (1 - .88 * loss), now, time);
      if (room !== next) air?.filter.frequency.setTargetAtTime(next[1], now, time);
      if (loss !== quiet) setHush(loss);
      room = air ? next : null;
      quiet = loss;
    }
    if (signal && amount) {
      strike(frame);
      nextUpdate = now;
    }
    if (voice && now >= voice.until) voice = null;
    if (!voice || now < nextUpdate) return;
    nextUpdate = now + .05;
    const d = clamp(distance, 0, 45);
    const volume = levels[kind] * amount * (occluded ? .48 : 1) / (1 + d * .068);
    voice.gain.gain.setTargetAtTime(volume, now, signal ? .002 : .045);
    const hz = occluded ? 570 : 3200 - d * 46;
    const direction = clamp(pan, -.93, .93);
    // The first contact should already be on the correct side of the wall.
    if (signal) {
      voice.filter.frequency.value = hz;
      if (voice.pan) voice.pan.pan.value = direction;
    } else {
      voice.filter.frequency.setTargetAtTime(hz, now, .027);
      voice.pan?.pan.setTargetAtTime(direction, now, .037);
    }
  }
  return {update, stop, silence, get busy() { return Boolean(quiet || voice); }};
}
