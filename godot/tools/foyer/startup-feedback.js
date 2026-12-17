// Use the failure kind, not the raw exception (which can include internal
// URLs or implementation details). These labels belong to the boot screen.
export function startupFailureCopy(error, english) {
  const text = (ru, en) => english ? en : ru;
  switch (error?.name) {
    case 'NISStartupInvalidAsset':
      return text('Файл игры загружен не полностью или повреждён. Нажми «Повторить».',
        'A game file is incomplete or damaged. Choose Retry.');
    case 'NISStartupTimeout':
      return text('Скачивание остановилось. Проверь соединение и нажми «Повторить».',
        'The download stalled. Check your connection and choose Retry.');
    case 'NISStartupUnavailable':
      return text('Файлы игры недоступны. Попробуй повторить чуть позже.',
        'Game files are unavailable. Wait a moment and try again.');
    case 'CompileError':
    case 'LinkError':
    case 'RuntimeError':
      return text('Движок не запустился. Попробуй обновить браузер или открыть игру в другом.',
        'The game engine could not start. Try updating your browser or using another one.');
    default:
      return text('Не удалось загрузить игру. Нажми «Повторить».',
        'Could not load the game. Choose Retry.');
  }
}
