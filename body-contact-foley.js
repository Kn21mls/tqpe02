// A quiet brush of cloth gives the existing deep thump a midrange attack.
// These Butterworth sections run only when deriving a clip, not on playback.
function filterContact(samples, rate, hz, highpass = false) {
  const k = Math.tan(Math.PI * hz / rate);
  const norm = 1 / (1 + Math.SQRT2 * k + k * k);
  const b0 = highpass ? norm : norm * k * k;
  const b1 = (highpass ? -2 : 2) * b0;
  const a1 = 2 * (k * k - 1) * norm;
  const a2 = (1 - Math.SQRT2 * k + k * k) * norm;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < samples.length; ++i) {
    const x = samples[i];
    const y = b0 * (x + x2) + b1 * x1 - a1 * y1 - a2 * y2;
    samples[i] = y;
    x2 = x1; x1 = x;
    y2 = y1; y1 = y;
  }
}

export function createBodyContact(context, thump, sleeve) {
  const rate = thump.sampleRate;
  const start = Math.round(.060 * rate);
  const length = Math.round(.048 * rate);
  const offset = Math.round(.034 * rate);
  // Own both arrays. Other impacts and throws share these two atlas slots.
  const cloth = sleeve.getChannelData(0).slice(start, start + length);
  filterContact(cloth, rate, 350, true);
  filterContact(cloth, rate, 850);
  filterContact(cloth, rate, 990);
  let peak = 1e-5, power = 1e-10;
  for (let i = 0; i < length; ++i) {
    cloth[i] *= Math.sin(Math.PI * i / (length - 1)) ** 2;
    peak = Math.max(peak, Math.abs(cloth[i]));
    power += cloth[i] * cloth[i];
  }

  // Bound both the energy and peaks of the added layer. The original attack
  // and tail keep their levels, and the mixer still sees just one voice.
  const gain = Math.min(.165 / peak, .024 / Math.sqrt(power / length));
  const result = context.createBuffer(1, thump.length, rate);
  const data = result.getChannelData(0);
  data.set(thump.getChannelData(0));
  for (let i = 0; i < length; ++i) data[offset + i] += cloth[i] * gain;
  return result;
}
