import {huntObjective, solvesHuntObjective, toggleCircuit, withinVoltage} from './hunt-objectives.js';
import {repairSequence} from './panel-repair.js';

// Echo, Lights and Mirror reuse the existing station kinds and 1/2/3 keys.
// A run owns the seed. Pausing never rolls a new task or loses a cleared stage.
export function stationTask(seed, index, stage = 0, legacy = null) {
  const base = legacy ?? huntObjective(seed, index);
  // The legacy kind is already selected by (seed + index) % 3. Avoid
  // coupling the answer to that same residue; adjacent stages must differ.
  let draw = Math.imul(seed ^ Math.imul(index + 1, 0x9e3779b9), 0x85ebca6b);
  draw = Math.imul(draw ^ (draw >>> 16), 0xc2b2ae35);
  draw = (draw ^ (draw >>> 13)) >>> 0;
  const permutation = (draw % 6 + stage * (1 + (draw >>> 12) % 5)) % 6;
  const stages = legacy ? 1 : base.kind === 'diagnose' ? 3 : 2;
  if (base.kind === 'sequence') {
    const sequence = legacy ? legacy.sequence : repairSequence(permutation).slice();
    if (stage) sequence.push((sequence[2] % 3) + 1);
    return {kind: base.kind, sequence, stages};
  }
  if (base.kind === 'balance') {
    // Keep at least two meaningful choices per stage. All variants are solvable.
    return {...base, initial: legacy ? base.initial : [3, 2, 6, 5][(draw + stage * (1 + (draw >>> 18) % 3)) % 4], stages};
  }
  // Old rooms expect one particular key. Keep its index but replace all
  // real-world terms and values with an abstract mirror puzzle.
  let answer = legacy ? base.readings.findIndex(value => !withinVoltage(value)) : (draw >>> 8) % 3;
  for (let i = 0; i < stage && !legacy; i++) answer = (answer + 1 + ((draw >>> (24 + i)) & 1)) % 3;
  const sample = repairSequence(permutation);
  const mirror = sample.slice().reverse();
  const choices = [sample, [sample[1], sample[0], sample[2]]];
  choices.splice(answer, 0, mirror);
  return {kind: base.kind, sample, choices, stages};
}

const previewTime = task => task.kind === 'sequence' ? 1850 + (task.sequence.length - 3) * 350 : 0;

export function openStation(task, now) {
  return {stage: 0, revision: 0, inputs: [], readyAt: now + previewTime(task), miss: false};
}

// Called locally in Solo and by the authority in opted-in rooms.
// No client completion flag, timing, answers array or new seed is accepted.
export function stationStep(task, state, input, now) {
  if (!state || state.stage >= task.stages || !Number.isInteger(input) || input < 1 || input > 3 ||
      !Number.isFinite(now) || now < state.readyAt) return null;
  const inputs = [...state.inputs, input];
  const mirror = task.kind === 'diagnose';
  const solved = mirror
    ? task.choices[input - 1].every((symbol, i) => symbol === task.sample[2 - i])
    : task.kind === 'sequence'
      ? inputs.length === task.sequence.length && inputs.every((n, i) => n === task.sequence[i])
      : solvesHuntObjective(task, inputs);
  const miss = !solved && (mirror || inputs.length >= 12 ||
    (task.kind === 'sequence' && input !== task.sequence[inputs.length - 1]));
  const stage = state.stage + Number(solved);
  const delay = miss ? 1000 + previewTime(task)
    : !solved ? 240 : task.kind === 'sequence' ? 2200 : 650;
  return {stage, inputs: solved || miss ? [] : inputs, revision: state.revision + 1, readyAt: now + delay, miss};
}

export const stationSymbols = ['○', '△', '□'];
const symbols = row => row.map(i => stationSymbols[i - 1]).join(' ');

export function stationReadout(task, state, language, now, replay = false) {
  const en = language === 'en';
  const copy = (ru, english) => en ? english : ru;
  const waiting = now < state.readyAt;
  const {stage, inputs} = state;
  const title = {sequence: copy('Эхо', 'Echo'), balance: copy('Свет', 'Lights'), diagnose: copy('Зеркало', 'Mirror')}[task.kind];
  const view = {
    title: title + '   ' + (stage + 1) + ' / ' + task.stages,
    code: '', hint: '', buttons: stationSymbols, disabled: waiting || replay,
    reveal: false, miss: state.miss && waiting,
  };
  if (task.kind === 'sequence') {
    const showing = replay || waiting && !inputs.length;
    view.hint = showing ? copy('Запомни знаки слева направо.', 'Remember the symbols from left to right.')
      : copy('Повтори по памяти.', 'Repeat from memory.');
    view.code = showing ? symbols(task.sequence) : symbols(inputs) + '  ·'.repeat(task.sequence.length - inputs.length);
    view.reveal = !showing;
  } else if (task.kind === 'balance') {
    const bits = inputs.reduce(toggleCircuit, task.initial);
    view.hint = copy('Зажги все три. Кнопка меняет указанные огни.', 'Light all three. Each key flips its marked lights.');
    view.code = ['A', 'B', 'C'].map((letter, i) => letter + (bits & (1 << i) ? '●' : '○')).join('  ');
    view.buttons = ['AB', 'ABC', 'BC'];
  } else {
    view.hint = copy('Выбери эти знаки в обратном порядке.', 'Find these symbols in reverse order.');
    view.code = symbols(task.sample);
    view.buttons = task.choices.map(row => symbols(row).replaceAll(' ', ''));
  }
  view.status = view.miss ? copy('Ошибка. Шум слышен издалека!', 'Miss! That noise carries far.')
    : inputs.length ? (task.kind === 'sequence' ? inputs.length + ' / ' + task.sequence.length :
      copy('Ходы: ', 'Moves: ') + inputs.length + ' / 12')
    : stage ? copy('Этап пройден', 'Stage cleared') : copy('1–3 или касание', '1–3 or tap');
  return view;
}
