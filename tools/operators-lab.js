import {sampleOperatorsClip} from './operators-round.js';

const byId = id => document.getElementById(id);
const canvas = byId('view');
const ctx = canvas.getContext('2d');
const pose = [0, 0, 0, 0];
const clips = new Map();
let ws, snapshot, self, clock, request, listKey;
const send = data => {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data));
};

function connect(code) {
  if (ws) return;
  ws = new WebSocket('ws://' + location.host + '/socket');
  ws.onopen = () => send({type:'enter', version:'f'.repeat(64), ...(code ? {code} : {mode:'operators'})});
  ws.onclose = () => { ws = null; byId('status').textContent = 'Disconnected / Отключено'; };
  ws.onmessage = ({data}) => {
    const msg = JSON.parse(data);
    if (msg.type === 'welcome') {
      self = msg.id;
      byId('invite').textContent = msg.code;
    } else if (msg.type === 'snapshot') {
      snapshot = msg;
      clock = performance.now();
      renderControls();
    } else if (msg.type === 'event' && msg.action === 'operators-clip') {
      clips.set(msg.clip.id, msg.clip);
    } else if (msg.type === 'error') {
      byId('status').textContent = msg.error;
    }
  };
}

function renderControls() {
  const {game, owner, players} = snapshot;
  const op = game.operators;
  const own = self === owner;
  const holding = op?.holder === self;
  const other = players.find(player => player.id !== self);
  byId('status').textContent = game.phase + ' · ' + players.length + ' · ' +
    (holding ? 'camera here / камера у вас' : 'camera away / камера не у вас') +
    (op?.recording ? ' · REC' : '');
  byId('start').disabled = !(game.phase === 'wait' && own && players.length >= 2);
  byId('record').disabled = !holding || !!op.recording;
  byId('stop').disabled = !holding || !op.recording;
  byId('review').disabled = !(own && game.phase === 'filming');
  byId('offer').disabled = !holding || !other;
  byId('accept').disabled = op?.handoff?.to !== self;
  const clipList = op?.clips ?? [];
  const key = clipList.map(clip => clip.id + ':' + clip.score).join(',');
  if (key !== listKey) {
    listKey = key;
    byId('clips').replaceChildren(...clipList.map(clip => {
      const button = document.createElement('button');
      button.id = 'clip-' + clip.id;
      button.textContent = 'Clip / Клип ' + clip.id + ' · score / очки ' + clip.score + ' · views / просмотры ' + clip.views;
      button.onclick = () => send({type:'operators-play',clip:clip.id});
      return button;
    }));
  }
  const active = op?.view?.clip;
  if (!active || clips.has(active) || (request?.id === active && performance.now() - request?.at < 1200)) return;
  request = {id:active, at:performance.now()};
  send({type:'operators-clip',clip:active});
}

byId('create').onclick = () => connect('');
byId('join').onclick = () => connect(byId('code').value.trim().toUpperCase());
byId('start').onclick = () => send({type:'start'});
for (const action of ['record','stop','accept','review']) {
  byId(action).onclick = () => send({type:'operators-' + action});
}
byId('offer').onclick = () => send({type:'operators-offer',target:snapshot.players.find(p => p.id !== self)?.id});
function motion(kind) {
  if (kind === 'left') pose[3] += .3;
  if (kind === 'right') pose[3] -= .3;
  pose[3] = Math.atan2(Math.sin(pose[3]), Math.cos(pose[3]));
  const direction = kind === 'up' ? 1 : kind === 'down' ? -1 : 0;
  pose[0] = Math.max(-8, Math.min(8, pose[0] - Math.sin(pose[3]) * .45 * direction));
  pose[2] = Math.max(-8, Math.min(8, pose[2] - Math.cos(pose[3]) * .45 * direction));
}
for (const btn of document.querySelectorAll('[data-motion]')) btn.onclick = () => motion(btn.dataset.motion);
addEventListener('keydown', event => {
  if (event.target === byId('code')) return;
  const key = {ArrowUp:'up', ArrowDown:'down', ArrowLeft:'left', ArrowRight:'right'}[event.key];
  if (key) { event.preventDefault(); motion(key); }
});
setInterval(() => { if (self) send({type:'pose', pose}); }, 100);

function draw() {
  const op = snapshot?.game?.operators;
  const clip = clips.get(op?.view?.clip);
  const frame = clip ? sampleOperatorsClip(clip, op.now + performance.now() - clock - op.view.at) : null;
  const viewpoint = frame?.camera ?? pose;
  const point = (x,z) => [canvas.width / 2 + x * 11, canvas.height / 2 + z * 11];
  const marker = (x,z,color) => { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(...point(x,z), 5, 0, Math.PI*2); ctx.fill(); };
  ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.strokeStyle = '#485462';
  ctx.strokeRect(...point(-8,-8), 176, 176);
  marker(0,-5,'#e7a557');
  const players = snapshot?.players ?? [];
  const actors = frame?.actors ?? players.filter(p => p.id !== self && p.pose).map(p => [p.id,p.pose]);
  for (const [, actor] of actors) marker(actor[0],actor[2],'#70cbef');
  marker(viewpoint[0],viewpoint[2],'#e8f0f7');
  ctx.strokeStyle = '#e8f0f7';
  ctx.beginPath();
  ctx.moveTo(...point(viewpoint[0],viewpoint[2]));
  ctx.lineTo(...point(viewpoint[0]-Math.sin(viewpoint[3])*2,viewpoint[2]-Math.cos(viewpoint[3])*2));
  ctx.stroke();
  if (frame) byId('replay').textContent = 'VHS #' + clip.id + ' · ' + (frame.at / 1000).toFixed(1) +
    ' s · ' + frame.events.map(event => event.kind).join(', ');
  requestAnimationFrame(draw);
}
draw();
