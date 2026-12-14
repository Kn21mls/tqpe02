// Playback is a representation of recorded game events, not captured audio.
// Fixed, centred cue flavours preserve the analogue texture but cannot
// reveal a world source, player identity or real microphone audio.
const cueProfiles = Object.freeze({
  'review-start': {length:.22, gain:.12, cutoff:2100, hz:433, drop:46, decay:24, grit:.45},
  'review-end': {length:.155, gain:.09, cutoff:1650, hz:260, drop:62, decay:32, grit:.48},
  'review-door': {length:.105, gain:.062, cutoff:1290, hz:588, drop:210, decay:52, grit:.52},
  'review-landing': {length:.12, gain:.068, cutoff:760, hz:131, drop:44, decay:46, grit:.24},
});
export const operatorCueProfile = kind => Object.hasOwn(cueProfiles,kind) ? cueProfiles[kind] : null;

// Public round feedback has its own timbres, not private world positions.
const roundProfiles = Object.freeze({
  'chaos-score': {length:.154, gain:.10, cutoff:1800, hz:612, drop:-365, decay:25, grit:.28},
  'seek-start': {length:.13, gain:.074, cutoff:940, hz:226, drop:64, decay:26, grit:.33},
  'round-end': {length:.22, gain:.088, cutoff:1330, hz:412, drop:355, decay:19, grit:.23},
});
export const roundFeedbackProfile = kind => Object.hasOwn(roundProfiles,kind) ? roundProfiles[kind] : null;

export function fillOperatorCue(samples, rate, kind, random = Math.random) {
  const q = operatorCueProfile(kind) ?? roundFeedbackProfile(kind);
  if (!q || !Number.isFinite(rate) || rate <= 0) return false;
  let grit=0;
  for (let i=0; i<samples.length; i++) {
    const t=i/rate;
    if (t >= q.length) { samples[i]=0; continue; }
    const fade=Math.min(1,t*95,(q.length-t)*38);
    grit = .70*grit + .30*(random()*2-1);
    const click=Math.sin(2*Math.PI*(q.hz*t-.5*q.drop*t*t))*Math.exp(-q.decay*t)*.46;
    const texture=grit*q.grit*Math.exp(-7.4*t);
    // The recorded landing adds a tiny rough sole transient, not a bass
    // boost. It stays intelligible above the 100 Hz ballast on small speakers.
    const sole = kind === 'review-landing' && t < .024
      ? .24 * Math.sin(2*Math.PI*438*t) * Math.sin(Math.PI*t/.024) * (1.42+grit)
      : 0;
    samples[i]=fade*(click+texture+sole);
  }
  return true;
}
