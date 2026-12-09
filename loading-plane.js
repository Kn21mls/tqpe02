const width = 240, height = 88, planeX = 38;
const recordKey = 'nis-loading-plane-record';

export function planeRun() {
  return {y: 44, velocity: 0, distance: 0, score: 0, gates: [], lost: false};
}

export function advancePlane(run, dt, random = Math.random) {
  const speed = Math.min(108, 54 + run.score * 3);
  run.distance += speed * dt;
  run.velocity += 155 * dt;
  run.y += run.velocity * dt;
  if (!run.gates.length || run.gates.at(-1).x < width - 72) {
    run.gates.push({x: width, centre: 28 + random() * 32, gap: Math.max(25, 42 - run.score), egg: random() < .025});
  }
  for (const gate of run.gates) {
    gate.x -= speed * dt;
    if (gate.x < planeX + 5 && gate.x + 13 > planeX - 5 &&
        Math.abs(run.y - gate.centre) + 3 > gate.gap / 2) run.lost = true;
    if (!run.lost && !gate.passed && gate.x + 13 < planeX - 5) {
      gate.passed = true;
      run.score++;
    }
  }
  if (run.gates[0].x < -14) run.gates.shift();
  if (run.y < 4 || run.y > height - 4) run.lost = true;
}

export function openLoadingPlane(panel, language) {
  const canvas = panel.querySelector('canvas'), context = canvas.getContext('2d');
  if (!context) return () => {};
  const label = panel.querySelector('span'), english = language === 'en';
  let best = 0, frame = 0, last = 0, playing = false, run = planeRun();
  try { best = Number(localStorage.getItem(recordKey)) || 0; } catch {}
  function draw() {
    const {y, distance, gates} = run;
    context.fillStyle = '#171f24';
    context.fillRect(0, 0, width, height);
    context.fillStyle = '#252d32';
    context.fillRect(0, 9, width, 4);
    context.fillRect(0, 71, width, 17);
    for (let x = 16 - Math.floor(distance / 3) % 44; x < width; x += 44) {
      context.fillStyle = '#20292c';
      context.fillRect(x, 21, 16, 50);
      context.fillStyle = '#43504d';
      context.fillRect(x + 2, 10, 13, 2);
    }
    for (const {x, centre, gap, egg} of gates) {
      context.fillStyle = '#50594d';
      context.fillRect(Math.floor(x), 0, 13, Math.floor(centre - gap / 2));
      context.fillRect(Math.floor(x), Math.floor(centre + gap / 2), 13, height);
      if (egg) {
        context.fillStyle = '#7b8063';
        context.font = '5px monospace';
        context.fillText('305', Math.floor(x) + 1, 10);
      }
    }
    context.fillStyle = '#ddd7bd';
    context.beginPath();
    context.moveTo(planeX + 7, Math.round(y) - 2);
    context.lineTo(planeX - 6, Math.round(y) - 5);
    context.lineTo(planeX - 3, Math.round(y) + 4);
    context.closePath();
    context.fill();
    context.fillStyle = '#050a121b';
    for (let row = 0; row < height; row += 3) context.fillRect(0, row, width, 1);
  }

  function status() {
    const scores = english ? `Score ${run.score} · Best ${best}` : `Счёт ${run.score} · Рекорд ${best}`;
    label.textContent = run.lost ? scores + (english ? ' · Restart' : ' · Повторить')
      : playing ? scores : (english ? 'Paper plane · Click, tap or Space' : 'Бумажный самолётик · Клик, касание или пробел') + ' · ' + best;
  }

  function tick(time) {
    frame = requestAnimationFrame(tick);
    if (time - last < 32) return;
    const score = run.score;
    if (!document.hidden) advancePlane(run, Math.min(.045, (time - last) / 1000));
    last = time;
    draw();
    if (run.score > best) {
      best = run.score;
      try { localStorage.setItem(recordKey, String(best)); } catch {}
    }
    if (run.lost) {
      playing = false;
      cancelAnimationFrame(frame);
    }
    if (run.lost || score !== run.score) status();
  }

  function flap() {
    if (!playing) {
      run = planeRun();
      playing = true;
      last = performance.now();
      status();
      frame = requestAnimationFrame(tick);
    }
    run.velocity = -52;
  }
  function onKey(event) {
    if (event.code !== 'Space' || event.repeat || document.querySelector('#panel')?.open ||
        event.target.closest?.('input,select,textarea')) return;
    event.preventDefault();
    flap();
  }
  panel.hidden = false;
  panel.addEventListener('click', flap);
  window.addEventListener('keydown', onKey);
  status();
  draw();
  return () => {
    cancelAnimationFrame(frame);
    panel.removeEventListener('click', flap);
    window.removeEventListener('keydown', onKey);
    panel.hidden = true;
  };
}
