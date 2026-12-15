const labels = {
  picture: ['Изображение', 'Picture'], quality: ['Качество изображения', 'Graphics preset'],
  adaptive: ['Адаптивное', 'Adaptive'], potato: ['Potato', 'Potato'],
  low: ['Низкое', 'Low'], medium: ['Среднее', 'Medium'], high: ['Высокое', 'High'],
  potatoOutput: ['Рендер в Potato', 'Potato renderer'], direct: ['Прямой (по умолчанию)', 'Direct (default)'],
  offscreen: ['Через буфер (эксперимент)', 'Offscreen (experimental)'],
  fov: ['Угол обзора', 'Field of view'], counter: ['Показывать FPS', 'Show FPS'],
  control: ['Управление', 'Controls'], mouse: ['Чувствительность мыши', 'Mouse sensitivity'],
  touch: ['Чувствительность касаний', 'Touch sensitivity'],
  sensitivityReset: ['Сбросить чувствительность', 'Reset sensitivity'],
  comfort: ['Звук и комфорт', 'Sound and comfort'], menuEffects: ['Эффекты экрана меню', 'Menu screen effects'],
  full: ['Полные', 'Full'], lite: ['Лёгкие', 'Lite'], off: ['Выключены', 'Off'],
  hum: ['Гул ламп в меню', 'Menu fluorescent hum'], stride: [
    'Качание камеры при ходьбе и приземлении', 'Camera sway while walking and landing',
  ],
  strideIntensity: ['Интенсивность качания камеры', 'Camera sway intensity'],
  gameTape: ['Плёнка в Свободной игре', 'Tape texture in Free Play'],
  gameTapeOff: ['Выключена', 'Off'],
  gameTapeLite: ['Лёгкое зерно', 'Subtle grain'],
  gameTapeNote: ['Только в одиночной Свободной игре; отключено на Potato и при уменьшении движения.', 'Solo Free Play only; off in Potato or with reduced motion.'],
  effects: ['Эффекты VHS', 'VHS effects'], schoolAudio: ['Звуки школы', 'School sounds'],
  capture: ['Снизить интенсивность сцен поимки', 'Lower capture scene intensity'],
  playerNames: ['Показывать ники игроков', 'Show player names'], keys: ['Клавиши', 'Key bindings'],
};

const qualityNotes = {
  adaptive: ['Подстраивает разрешение рендера под нагрузку.', 'Adjusts render resolution to match the workload.'],
  potato: ['Для слабых устройств: понижает разрешение, не меняя управление и коллизии.', 'For slower devices: lowers resolution without changing controls or collisions.'],
  low: ['Меньше нагрузка на графику.', 'Lighter graphics workload.'],
  medium: ['Баланс детализации и частоты кадров.', 'Balances detail and frame rate.'],
  high: ['Больше деталей, выше нагрузка на графику.', 'More detail, higher graphics workload.'],
};
const langIndex = language => language === 'en' ? 1 : 0;

export function localizeSettings(root, language) {
  const index = langIndex(language);
  for (const node of root.querySelectorAll('[data-setting-copy]')) {
    const text = labels[node.dataset.settingCopy]?.[index];
    if (text) node.textContent = text;
  }
}

export function qualityDescription(language, quality) {
  return (Object.hasOwn(qualityNotes, quality) ? qualityNotes[quality] : qualityNotes.medium)[langIndex(language)];
}
