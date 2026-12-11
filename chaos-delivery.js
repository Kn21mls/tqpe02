export const deliveryCrates = Object.freeze({blue: 'chaos-crate:blue', red: 'chaos-crate:red'});
export const deliveryTeam = id => id === deliveryCrates.blue ? 'blue' : id === deliveryCrates.red ? 'red' : null;

function mix(seed) {
  let x = seed >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x21f0aaad);
  x = Math.imul(x ^ (x >>> 15), 0x735a2d97);
  return (x ^ (x >>> 15)) >>> 0;
}
const permutations = [
  ['classic','relay','delivery'], ['classic','delivery','relay'],
  ['relay','classic','delivery'], ['relay','delivery','classic'],
  ['delivery','classic','relay'], ['delivery','relay','classic'],
];

export function chaosBag(code, round, previous, deliveriesReady) {
  if (!deliveriesReady) return {kind: round % 2 ? 'classic' : 'relay'};
  if (round <= 3) return {kind: ['classic', 'relay', 'delivery'][round - 1]};
  const index = (round - 4) % 3;
  if (index && previous?.bag) return {kind: previous.bag[index], bag: previous.bag};
  const seed = [...code].reduce((n, c) => Math.imul(n ^ c.charCodeAt(0), 16777619), 2166136261);
  const orders = permutations.filter(order => order[index] !== previous?.kind);
  const bag = orders[mix(seed ^ Math.floor((round - 4) / 3)) % orders.length];
  return {kind: bag[index], bag};
}
