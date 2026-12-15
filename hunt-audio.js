// A non-directional pressure track. It never reads player coordinates and
// never feeds a noise event back into the Warden's hearing or the network.
export function soloHuntSignal(hunt, outcome) {
  if (hunt.capturing || outcome === 'caught') return 'caught';
  if (outcome === 'survived') return 'won';
  if (outcome === 'unfinished') return 'lost';
  if (hunt.mode === 'chase') return 'chase';
  if (hunt.mode === 'check' || hunt.mode === 'search') return 'search';
  return 'quiet';
}

// LAN/Worker have a human hunter, NOT a chase detector. Use only the local
// role's authorised events, never poses, distances, attack guesses or hearsay.
export function networkHuntSignal(game, caught) {
  if (!game || !['round', 'final'].includes(game.phase)) return null;
  const student = game.role === 'student';
  if (!student && game.role !== 'monitor') return null;
  if (student && (caught || game.capture)) return 'caught';
  if (game.phase === 'final') {
    if (game.winner !== 'monster' && game.winner !== 'students') return null;
    return (game.winner === 'students') === student ? 'won' : 'lost';
  }
  if (student && game.marked) return 'marked';
  if (!student && game.attackAt != null) return 'strike';
  return 'quiet';
}

// All sources are finite, centred and routed through the existing school
// mixer. No new context, free-running clock, raw recording or autoplay.
export function createHuntAudio({output, intensity, random = Math.random}) {
  const voices = new Set();
  let air, heart, owner, phase = null, started = 0, closeUntil = 0;
  let touchesLeft = 0, restUntil = 0;
  let nextPulse = Infinity, nextAlarm = 0, nextAir = Infinity, nextStrike = 0;

  function disconnect(voice) {
    voices.delete(voice);
    voice.source.onended = null;
    voice.source.disconnect();
    voice.filter?.disconnect();
    voice.level.disconnect();
  }

  function stop() {
    for (const voice of voices) {
      voice.source.stop();
      disconnect(voice);
    }
    phase = null;
    touchesLeft = restUntil = 0;
    closeUntil = nextAlarm = nextStrike = 0;
    nextPulse = nextAir = Infinity;
  }

  // A short dry carrier, shaped by different moving formants for each cue.
  // The private generator never burns the session's random stream for PCM.
  function carrier(context) {
    if (air) return air;
    const buffer = context.createBuffer(1, 32768, 22050);
    const samples = buffer.getChannelData(0);
    let seed = 39131;
    for (let i = 0; i < samples.length; ++i) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      samples[i] = seed / 2147483648 - 1;
    }
    return air = buffer;
  }

  // Two separately damped, felt-lined contacts. Their first few milliseconds
  // retain a dry upper partial for small speakers; neither rings like a note.
  function heartbeat(context) {
    if (heart) return heart;
    const rate = 22050;
    heart = context.createBuffer(1, Math.ceil(rate * .36), rate);
    const samples = heart.getChannelData(0);
    const fibres = carrier(context).getChannelData(0);
    function touch(t, pitch, grain) {
      if (t < 0) return 0;
      const angle = 2 * Math.PI * (pitch * t + .60 * (1 - Math.exp(-t * 84)));
      const body = .74 * Math.sin(angle) + .21 * Math.sin(2.13 * angle);
      return (1 - Math.exp(-t * 280)) * Math.exp(-t * 19)
        * (body + .18 * grain * Math.exp(-t * 75));
    }
    for (let i = 0; i < samples.length; ++i) {
      const t = i / rate;
      samples[i] = (touch(t, 69, fibres[i]) + .62 * touch(t - .122, 86, fibres[i]))
        * Math.min(1, (samples.length - 1 - i) / 440);
    }
    return heart;
  }

  function play(route, kind, pitch, end, peak, attack, duration) {
    const pulse = kind === 'pulse';
    // Leave room for a confirmed capture during the discovery accent.
    if (voices.size >= (pulse ? 2 : 3) || peak <= 0) return;
    const {context, destination} = route;
    const now = context.currentTime;
    const level = context.createGain();
    const noise = kind === 'air';
    const source = noise || pulse ? context.createBufferSource() : context.createOscillator();
    const filter = noise ? context.createBiquadFilter() : null;
    const tilt = .956 + .088 * random();
    if (pulse) {
      source.buffer = heartbeat(context);
      source.playbackRate.value = tilt;
      source.connect(level);
    } else if (noise) {
      source.buffer = carrier(context);
      source.playbackRate.value = Math.min(1.4, 1.43 / duration) * tilt;
      filter.type = 'bandpass';
      filter.Q.value = 1.24;
      source.connect(filter).connect(level);
    } else {
      source.type = 'triangle';
      source.connect(level);
    }
    if (!pulse) {
      const frequency = (filter || source).frequency;
      frequency.setValueAtTime(tilt * pitch, now);
      frequency.exponentialRampToValueAtTime(tilt * end, now + duration);
    }
    const volume = peak * (.89 + .11 * random());
    level.gain.setValueAtTime(0, now);
    level.gain.linearRampToValueAtTime(volume, now + attack);
    if (pulse) level.gain.setValueAtTime(volume, now + duration - .07);
    else level.gain.exponentialRampToValueAtTime(volume * .003, now + duration);
    level.gain.linearRampToValueAtTime(0, now + duration + .012);
    level.connect(destination);
    const voice = {source, filter, level};
    voices.add(voice);
    source.onended = () => disconnect(voice);
    source.start(now);
    source.stop(now + duration + .02);
  }

  function update(signal, calm = false) {
    const amount = intensity();
    const route = signal && amount > 0 && output('threat');
    if (!route) {
      if (phase !== null || voices.size) stop();
      return;
    }
    const {context} = route;
    if (owner !== context) {
      stop();
      owner = context;
      air = heart = null;
    }
    const now = context.currentTime;
    const gain = Math.min(1, amount) * (calm ? .32 : 1);
    if (signal !== phase) {
      const from = phase;
      phase = signal;
      started = now;
      closeUntil = restUntil = touchesLeft = 0;
      nextAir = nextPulse = Infinity;
      if (phase === 'chase') {
        touchesLeft = calm ? 1 : 3;
        nextPulse = now + .28;
        // No discovery sting on reconnect, resume or mid-chase unmute.
        if (from && !calm && now >= nextAlarm) {
          nextAlarm = now + 8;
          nextPulse = now + .72;
          play(route, 'air', 1480, 355, .106 * gain, .12, .68);
          play(route, 'bow', 233, 85, .036 * gain, .16, .87);
        }
      } else if (phase === 'search' || phase === 'quiet') {
        if (from === 'chase') play(route, 'air', 930, 260, .114 * gain, .22, 2.05);
        // A remote distraction or an unseen patrol choice is not a player
        // perception. Only release the tension of an actual pursuit.
        if (phase === 'search' && from === 'chase') nextAir = now + 1.3 + random() * 2.7;
      } else if (from && phase === 'caught' && !calm) {
        // The existing contact thump is diegetic. Only its receding breath
        // belongs here. A final result must not retrigger the capture.
        play(route, 'air', 370, 980, .094 * gain, .23, 1.18);
      } else if (from && phase === 'won') {
        play(route, 'air', 590, 1820, .078 * gain, .14, 1.58);
      } else if (from && phase === 'lost') {
        play(route, 'bow', 125, 73, .05 * gain, .22, 1.40);
      } else if (from && phase === 'marked') {
        play(route, 'air', 2450, 1140, .067 * gain, .024, .32);
      } else if (from && phase === 'strike' && now >= nextStrike && !calm) {
        nextStrike = now + 1.5;
        play(route, 'air', 1080, 270, .115 * gain, .037, .32);
      }
    }
    // Leave room to hear the real feet and route: an initial short cluster,
    // then at most two extra contacts *after* a newly audible close step.
    // A long chase alone cannot run a perpetual heartbeat loop.
    if (phase === 'chase' && !calm && !touchesLeft && now >= restUntil && now < closeUntil) {
      touchesLeft = 2;
      nextPulse = now + .22;
    }
    if (now >= nextPulse) {
      // Escalate on pursuit duration and recently audible clear footsteps,
      // not on the monitor's private destination or unseen distance.
      const pressure = Math.min(1, (now - started) / 8) * .63 + (now < closeUntil ? .37 : 0);
      nextPulse = now + .85 - .31 * pressure + .09 * random();
      play(route, 'pulse', null, null, (.056 + pressure * .047) * gain, .003, .385);
      if (--touchesLeft <= 0) {
        nextPulse = Infinity;
        restUntil = now + 4.8;
      }
    }
    if (now >= nextAir) {
      // A single wordless rustle; the rest of a search is left empty.
      nextAir = Infinity;
      if (!calm) play(route, 'air', 1270, 2070, .053 * gain, .32, 1.7);
    }
  }
  return {update, stop, nearStep() {
    if (owner && phase === 'chase') closeUntil = owner.currentTime + 1.12;
  }};
}
