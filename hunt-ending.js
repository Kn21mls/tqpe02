import {huntNights, huntRank} from './hunt-nights.js';

// What gave the student away, in one line, and what to try next time.
const advice = {
  run: {ru: 'Он услышал твой бег. Рядом с ним иди шагом: бег слышно за 12 метров, шаги нет.',
    en: 'He heard you running. Walk when he is near: running carries 12 metres, walking does not.'},
  lid: {ru: 'Он пришёл на звук щитка: крышку слышно за 8 метров. Открывай её, когда он ушёл в другой коридор.',
    en: 'He came to the sound of the panel: a lid carries 8 metres. Open it when he is in another corridor.'},
  spark: {ru: 'Щиток заискрил от неверного переключателя, а это слышно за 20 метров. После искры сразу уходи и вернись позже.',
    en: 'A wrong switch made the panel spark, and that carries 20 metres. After a spark leave at once and come back later.'},
  door: {ru: 'Он услышал дверь: её слышно за 10 метров. Не хлопай дверями, пока он рядом.',
    en: 'He heard a door: they carry 10 metres. Leave doors alone while he is near.'},
  thing: {ru: 'Он пришёл на упавший предмет. Бросай вещи подальше от себя: так можно увести его от щитка.',
    en: 'He came to something that fell. Throw things away from yourself: it leads him off a panel.'},
  cover: {ru: 'Он видел, как ты прячешься. Сначала заверни за угол, потом прячься.',
    en: 'He saw you hide. Turn a corner first, then hide.'},
  seen: {ru: 'Он тебя увидел. Заверни за угол и спрячься в шкафчик, пока он не смотрит: через пару секунд он тебя потеряет.',
    en: 'He saw you. Turn a corner and hide in a locker while he is not looking: he loses you in a couple of seconds.'},
  time: {ru: 'Не хватило времени. Иди по стрелкам у номеров щитков и начинай с ближнего.',
    en: 'You ran out of time. Follow the arrows next to the panel numbers and start with the closest one.'},
};
const clock = seconds => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');

export function huntEnding({result, cause, done, quota, night, outcome, survived}, copy, language = 'ru') {
  const say = (ru, en) => language === 'en' ? en : ru;
  const won = result === 'survived', last = night >= huntNights.length - 1;
  const rows = [{name: copy.huntTaskScore, score: done + '/' + quota}];
  if (won) rows.push({name: outcome.record && outcome.previous ? say('Новый рекорд', 'New record') : say('Время', 'Time'), score: clock(outcome.time)});
  if (outcome.best && !(won && outcome.record)) rows.push({name: say('Лучшее время', 'Best time'), score: clock(outcome.best)});
  rows.push({name: outcome.promoted ? say('Новое звание', 'New rank') : say('Звание', 'Rank'), score: huntRank(survived, language)});
  return {
    label: say('Ночь ', 'Night ') + (night + 1) + say(' из ', ' of ') + huntNights.length,
    title: copy.huntResults[result], rows,
    note: won ? (last ? say('Все пять ночей позади. Попробуй побить своё время.', 'All five nights are behind you. Try to beat your time.')
      : say('Следующая ночь труднее: ', 'The next night is harder: ') + nightBrief(night + 1, language) + '.')
      : advice[result === 'caught' ? cause || 'seen' : 'time'][language === 'en' ? 'en' : 'ru'],
    again: won && !last ? say('Следующая ночь', 'Next night') : '',
    leave: say('В меню', 'To the menu'),
  };
}

export function nightBrief(night, language = 'ru') {
  const {panels, seconds} = huntNights[night];
  return language === 'en' ? panels + ' panels in ' + clock(seconds)
    : panels + (panels < 5 ? ' щитка' : ' щитков') + ' за ' + clock(seconds);
}
