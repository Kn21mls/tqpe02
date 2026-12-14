// The game does not claim a music or voice-chat channel when neither is in use.
// Keep presentation preferences local and never pass them to room authority.
export const soundMixControls = Object.freeze({
  master: {label: ['Общая громкость', 'Master volume'], fallback: 100},
  ambience: {label: ['Звуки здания', 'Building ambience'], fallback: 100},
  effects: {label: ['Шаги и взаимодействия', 'Footsteps and interactions'], fallback: 100},
  interface: {label: ['Телефон и интерфейс', 'Phone and interface'], fallback: 100},
  threat: {label: ['Напряжение и погоня', 'Tension and pursuit'], fallback: 76},
  intensity: {label: ['Интенсивность сигналов угрозы', 'Threat cue intensity'], fallback: 65},
});

export function readSoundMix(source) {
  return Object.fromEntries(Object.entries(soundMixControls).map(([key, {fallback}]) => {
    const n = source?.[key];
    return [key, typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : fallback];
  }));
}

// A quiet master follows the existing mute and cover treatment. The curve
// leaves full gain unchanged while giving usable travel at low levels.
export const soundFader = percentage => (percentage / 100) ** 1.65;

export function mountSoundMix(board, preferences, onChange) {
  const doc = board.ownerDocument;
  const field = doc.createElement('fieldset');
  const title = doc.createElement('legend');
  const note = doc.createElement('p');
  field.id = 'game-sound-mix';
  note.className = 'setting-note';
  field.append(title);
  const translations = [
    [title, ['Звуковой микшер', 'Audio mixer']],
    [note, ['Погоня не меняет громкость шагов и подсказок. При нуле сигналы угрозы отключены.', 'Pursuit does not change footsteps or feedback volume. At zero, threat cues are off.']],
  ];
  for (const [key, {label}] of Object.entries(soundMixControls)) {
    const row = doc.createElement('label');
    const caption = doc.createElement('span');
    const input = doc.createElement('input');
    const output = doc.createElement('output');
    input.type = 'range'; input.min = '0'; input.max = '100'; input.step = '1';
    input.value = preferences.soundMix[key]; input.id = 'mix-' + key;
    caption.id = input.id + '-label';
    input.setAttribute('aria-labelledby',caption.id);
    input.setAttribute('aria-valuetext',input.value + '%');
    output.htmlFor = input.id;
    output.setAttribute('aria-hidden','true');
    output.value = input.value + '%';
    row.append(caption, input, output);
    field.append(row);
    translations.push([caption, label]);
    input.addEventListener('input', () => {
      preferences.soundMix = readSoundMix({...preferences.soundMix, [key]:input.valueAsNumber});
      output.value = preferences.soundMix[key] + '%';
      input.setAttribute('aria-valuetext',output.value);
      onChange();
    });
  }
  field.append(note);
  const bindings = board.querySelector('#bindings')?.closest('fieldset');
  if (bindings) bindings.before(field);
  else board.append(field);
  return language => {
    for (const [node, words] of translations) node.textContent = words[language === 'en' ? 1 : 0];
  };
}
