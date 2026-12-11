// Keep listener-local shoe reflections separate from remote hearing and its
// established room mix. One small shared two-tap line; no new samples or voices.
const tailProfiles = Object.freeze({
  corridor: [[.049,.042],[.086,.020]],
  room: [[.021,.085],[.043,.039]],
});

export function localGroundOptIn(hostname, search) {
  return ['localhost','127.0.0.1','[::1]'].includes(hostname) &&
    new URLSearchParams(search).get('localFootstepSpace') === '1';
}

export function localGroundRoom(cardinal, diagonal) {
  // Require all directions to be bounded. A locker corridor can appear
  // enclosed on cardinal rays alone, as it runs diagonal to school axes.
  return cardinal.every(Boolean) && diagonal().every(Boolean);
}

export function createLocalGroundReflections(context, bus, insideRoom) {
  const input = context.createBiquadFilter();
  input.type = 'lowpass';
  input.frequency.value = 1240;
  const taps = Array.from({length:2}, () => {
    const delay = context.createDelay(.10), output = context.createGain();
    input.connect(delay).connect(output).connect(bus);
    return {delay,output};
  });
  function apply(value, smooth) {
    tailProfiles[value ? 'room' : 'corridor'].forEach(([seconds,weight],i) => {
      const {delay,output} = taps[i];
      if (smooth) {
        delay.delayTime.setTargetAtTime(seconds,context.currentTime,.10);
        output.gain.setTargetAtTime(weight,context.currentTime,.10);
      } else {
        delay.delayTime.value = seconds;
        output.gain.value = weight;
      }
    });
  }
  apply(insideRoom,false);
  return {input, setRoom:value=>apply(value,true)};
}
