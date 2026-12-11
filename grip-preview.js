// Explicit preview opt-in. Production Worker may ignore the capability until
// it is updated; never assume success from the query alone in an online room.
export function grip2Requested(location = globalThis.location) {
  return Boolean(location && new URLSearchParams(location.search).get('grip2') === '1');
}
