// Mechanical contact, not a rising two-note HUD cue. A stiff catch drags
// briefly before striking a thin sheet; a spring switch only snaps back.
export function panelContactPCM(kind, sampleRate) {
  const lid = kind === 'lid';
  const data = new Float32Array(Math.ceil((lid ? .39 : .095) * sampleRate));
  const tau = 2 * Math.PI;
  const pole = hz => 1 - Math.exp(-tau * hz / sampleRate);
  const scale = Math.min(2.8, Math.sqrt(sampleRate / 12000));
  const fast = pole(1930), slow = pole(260);
  let seed = lid ? 24913 : 62821, grain = 0, body = 0;
  function contact(s, weight, metal) {
    if (s < 0) return 0;
    const phase = tau * s;
    const attack = Math.min(1, 2650 * s);
    const hit = (grain - body) * .83 * Math.exp(-s * (metal ? 105 : 180));
    const shell = metal
      ? .72 * body + .21 * Math.sin(phase * 218) + .13 * Math.sin(phase * 713) + .08 * Math.sin(phase * 1613)
      : .51 * body + .15 * Math.sin(phase * 698) + .083 * Math.sin(phase * 1721);
    return weight * attack * (hit + shell * Math.exp(-s * (metal ? 33 : 107)));
  }
  for (let i = 0; i < data.length; i++) {
    const t = i / sampleRate;
    // The two filtered copies share one local source; no gameplay RNG.
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    grain += fast * (scale * (seed / 2147483648 - 1) - grain);
    body += slow * (grain - body);
    const rub = lid && t < .127 ? Math.sin(Math.PI * t / .127) * (.061 * grain + .22 * body) : 0;
    const hit = contact(t, lid ? .73 : .94, false) + contact(t - (lid ? .103 : .016), lid ? 1.12 : .51, lid);
    data[i] = (lid ? .70 : .56) * Math.tanh((lid ? 1.77 : 2.36) * (rub + hit)) * Math.min(1, (data.length - 1 - i) / (sampleRate * .009));
  }
  return data;
}
