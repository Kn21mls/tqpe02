import {chaosBearing, deliveryTeam} from './chaos-delivery.js';

// The target uses ordinary depth testing: no through-wall or off-floor marker.
export function createCircuitRing(T, scene) {
  const material = new T.MeshBasicMaterial({color:0xffda72, side:T.DoubleSide});
  const shape = new T.RingGeometry(1.24,1.35,48);
  const ring = new T.Mesh(shape,material);
  ring.rotation.x = -Math.PI / 2;
  scene.add(ring);
  return {
    show({goal, kind}) {
      ring.position.fromArray(goal).y += .041;
      material.color.setHex(kind === 'toss' ? 0x9feee3 : 0xffda72);
    },
    dispose() { scene.remove(ring); shape.dispose(); material.dispose(); },
  };
}

export function circuitLabel({kind,lap}, language) {
  const ru = language !== 'en';
  return lap + '/2 · ' + (kind === 'toss' ? (ru ? 'Бросок' : 'Toss') : (ru ? 'Перехват' : 'Intercept'));
}

export function circuitStart({kind,soloBonus}, language) {
  const ru = language !== 'en';
  if (kind === 'toss') return ru ? 'Брось любой ящик в круг: +2, с 4 м: +3' : 'Toss either crate into the ring: +2, from 4 m: +3';
  if (soloBonus) return ru ? 'Вас меньше · любой ящик в круг: +2' : 'Smaller team · either crate in the ring: +2';
  return ru ? 'Любой ящик в круг: +1 · пас или перехват: +2' : 'Either crate in the ring: +1 · pass or intercept: +2';
}

export function circuitPrompt({game,held,position,yaw,touch,say}) {
  const {kind,goal,lease} = game.chaosCircuit;
  const pack = game.items?.find(c => c.id === held?.name);
  if (held && (!pack || !deliveryTeam(pack.id)))
    return {key:'',action:say('Выбери ящик испытания','Choose a trial crate')};
  const target = held ? goal : game.items?.filter(c => deliveryTeam(c.id) && !c.owner && c.state === 'idle')
    .sort((a,b) => Math.hypot(a.p[0]-position.x,a.p[2]-position.z) - Math.hypot(b.p[0]-position.x,b.p[2]-position.z))[0]?.p;
  if (!target) return {key:'',action:say('Оба ящика в игре · жди перехват','Both crates in play · intercept the drop')};
  const {arrow,metres} = chaosBearing(position,yaw,target[0],target[2]);
  const bearing = ' · ' + arrow + ' ' + metres + say(' м',' m');
  if (!held) return {key:'',action:say('Любой ящик','Either crate') + bearing};
  const distance = Math.hypot(pack.p[0]-goal[0],pack.p[2]-goal[2]);
  const primary = touch ? '' : say('ЛКМ','LMB');
  const clock = lease != null && lease <= 4 ? ' · ' + lease + say(' с',' s') : '';
  if (kind === 'toss') {
    if (distance < 2.4) return {key:'',action:say('Слишком близко · отойди от круга','Too close · step back from the ring') + clock};
    const action = held.charging ? say('Отпусти для броска','Release to toss')
      : touch ? say('Удерживай «Бросок»','Hold Throw') : say('Удерживай для броска','Hold to toss');
    return {key:primary,action:action + bearing + clock};
  }
  if (distance <= 1.35) return {key:touch ? '' : primary,action:say('Отпусти ящик в круге','Drop the crate in the ring') + clock};
  return {key:'',action:say('В круг или передай','Carry or pass') + bearing + clock};
}
