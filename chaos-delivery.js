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

const stairOrders = permutations.flatMap(order=>Array.from({length:4},(_,i)=>[
  ...order.slice(0,i),'stairs',...order.slice(i),
]));

export function chaosBag(code, round, previous, deliveriesReady, stairsReady = false) {
  if (!deliveriesReady) return {kind: round % 2 ? 'classic' : 'relay'};
  if (round <= 3) return {kind: ['classic', 'relay', 'delivery'][round - 1]};
  if (round === 4 && stairsReady) return {kind:'stairs'};
  const start = stairsReady ? 5 : 4;
  const size = stairsReady ? 4 : 3;
  const index = (round - start) % size;
  if (index && previous?.bag?.length===size) return {kind: previous.bag[index], bag: previous.bag};
  const seed = [...code].reduce((n, c) => Math.imul(n ^ c.charCodeAt(0), 16777619), 2166136261);
  const orders = (stairsReady ? stairOrders : permutations).filter(order => order[index] !== previous?.kind);
  const bag = orders[mix(seed ^ Math.floor((round - start) / size)) % orders.length];
  return {kind: bag[index], bag};
}
