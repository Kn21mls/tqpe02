export const roomFeedbackCopy = {
  ru: {
    reconnecting: 'Связь прервалась. Переподключаемся…',
    reconnected: 'Соединение восстановлено',
    'start-pending': 'Запрашиваем запуск раунда…',
    'start-failed': 'Запуск не подтверждён. Попробуй ещё раз.',
    'start-unavailable': 'Не удалось отправить запрос. Проверь связь и повтори.',
  },
  en: {
    reconnecting: 'Connection interrupted. Reconnecting…',
    reconnected: 'Connection restored',
    'start-pending': 'Requesting round start…',
    'start-failed': 'Round start was not confirmed. Try again.',
    'start-unavailable': 'Could not send the request. Check the connection and retry.',
  },
};

// Welcome is only the socket handshake; show "restored" after room data
// also arrives. A transport send is not proof that the round started.
export function createRoomFeedback(onChange, {later = setTimeout, cancel = clearTimeout} = {}) {
  let timer, state = '', startPhase, startRound;
  function set(next, delay = 0, timeout = '') {
    cancel(timer);
    timer = undefined;
    if (state !== next) { state = next; onChange(); }
    if (delay) timer = later(() => set(timeout), delay);
  }
  function onSnapshot(game) {
    if (state === 'reconnecting') set('reconnected', 2400);
    if (state.startsWith('start-') && (game?.phase !== startPhase || game?.round !== startRound)) set('');
  }
  return {
    get state() { return state; },
    reconnecting() { set('reconnecting'); },
    onSnapshot,
    clear() { set(''); },
    start(game, send) {
      if (state === 'start-pending' || state === 'reconnecting' || !['wait', 'final'].includes(game?.phase)) return false;
      startPhase = game.phase;
      startRound = game.round;
      if (!send()) { set('start-unavailable', 4000); return false; }
      set('start-pending', 4200, 'start-failed');
      return true;
    },
  };
}
