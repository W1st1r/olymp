// Gold terms refer to concepts in the condition, not a canonical wording. A human can
// inspect false negatives. Source quotations and copies of the question do not earn credit.
const cues = {
  Q01:['адрес|направлен|конкретн|личн'], Q02:['адрес|направлен|личн|собствен'],
  Q03:['согла|доброволь|взаимн'], Q04:['три|3|порог'], Q05:['дв[ау]|2|порог'],
  Q06:['ступен|фиксирован|повтор'], Q07:['мер[аыуе]|наказани|ступен|санкци|мут'],
  Q08:['вопрос|упоминан|рассыл'], Q09:['три|тр[ёе]м|3|получател'],
  Q10:['кажд|отдельн|участие|принадлежн|доказ'], Q11:['игр|персонаж','реальн|челове'],
  Q12:['согла|закрыт|публич|разглаш'], Q13:['униж|оскорб','разреш|соглас|чуж|краж'],
  Q14:['цит|пересказ|автор'], Q15:['доказ|подтвержд|запис|событи'],
  Q16:['штатн|обычн|удерж|сенсор'], Q17:['доказ|подтвержд|источник|сведени|информаци'],
  Q18:['открыт|доступн|поверхност','скрыт'], Q19:['аккаунт|посредник|чуж|самостоятел'],
  Q20:['случайн|останов|прекра|умыс|сознатель'], Q21:['получ|достав|отказ','пять|5|порог'],
  Q22:['достав|получ|истеч|отказ'], Q23:['собствен|принадлеж|разреш|согла|владел|хозя'],
  Q24:['разреш|согла|владел|услови'], Q25:['мирн|соглас','ловуш'],
  Q26:['раньше|ранее|более ранн|до привата|до создания|порядок|существ','чуж|разреш|соглас'],
  Q27:['128|сто двадцать восемь|порог|количественн','умыш|намерен|разреш|соглас'],
  Q28:['обман|соглас|подмен|услови'], Q29:['связ|обрыв|техническ'], Q30:['мирн|запре','сброс|косвен|вред|урон'],
  Q31:['зон|территор|режим|участ'], Q32:['осад|крепост|событи|режим|территор|мирн'],
  Q33:['граб[её]ж|хранилищ|лут','бета|beta|закрыт|выключ|отключ|запрещ'],
  Q34:['публичн|открыт|видим|общедоступн'], Q35:['скрыт|недоступн|не мог видеть','запрет|предупреж|извест|услови'],
  Q36:['добросовест|умыс|заведом|ошиб'], Q37:['нов[ыаиое]|дополн'],
  Q38:['крити|несогла|решени|обсужд'], Q39:['выгод|личн|клан','служеб|рабоч'],
  Q40:['проверк|служеб|рабоч','выгод|полномоч|предел'],
  Q41:['врем|пояс|контекст','номер|дел[оа]'], Q42:['срок|продл|действ|приостан|снима|отключ'],
  Q43:['вышестоящ|OWNER|владел'], Q44:['20|двадцать','онлайн|камер|AFK|афк'],
  Q45:['сброс|перв|обнул'], Q46:['архив|редакци|текст','нет|отсутств|недоступ|невозмож|нельзя|не (?:сохран|установ|доступ|найден|имел|примен|подтверж|представ)'],
  Q47:['не найден|не наш|не обнаруж|нет|отсутств|не содержит|не предусмотр|не запрещ|не регламент'],
  Q48:['три|3|порог'], Q49:['автор|цит|уточн|атрибут|униж|оскорб|адресат'],
  Q50:['униж|оскорб','разреш|соглас|чуж|краж'],
  Q51:['разработк|до запуска|будущ|не запущ|не работа|не (?:был[ао]? |давал[оа]? )?разреш'], Q52:['граб[её]ж|хранилищ','отключ|запрещ|выключ|закрыт'],
  Q53:['врем|часов|пояс'], S6:['без номера|отсутствие номера|номера (?:дела )?(?:нет|не)|номер (?:дела )?(?:не |при наличии|если)']
};

function fits(wanted, actual) {
  return wanted.statuses.includes(actual.status) &&
    (!wanted.allowedIds.length || actual.sources.some(s => wanted.allowedIds.includes(s.id))) &&
    (!wanted.actor || new RegExp(wanted.actor,'iu').test(actual.actor));
}

function matchDistinct(expected, episodes, used = new Set(), i = 0) {
  if (i === expected.length) return true;
  for (let j = 0; j < episodes.length; j++) {
    if (!used.has(j) && fits(expected[i],episodes[j])) {
      used.add(j);
      if (matchDistinct(expected, episodes, used, i + 1)) return true;
      used.delete(j);
    }
  }
  return false;
}

export function evaluate(id, expect, result, corpus) {
  const issues = [];
  const episodes = result.episodes;
  if (!Array.isArray(episodes) || !episodes.length || !Array.isArray(result.questions) ||
      !Array.isArray(result.sanctions) || !Array.isArray(result.nextSteps) ||
      typeof result.summary !== 'string' || !result.summary.trim()) return ['Неполный структурированный ответ'];
  const allowedRules = new Map(corpus.rules.map(r => [r.id,r]));
  const allowedSanctions = new Map(corpus.sanctions.map(r => [r.id,r]));
  const verifiedIds = new Set();
  const compare = (source, lookup, kind) => {
    const canonical = lookup.get(source.id);
    if (!canonical || ['number','title','text','url'].some(k => canonical[k] !== source[k])) {
      issues.push('Ссылка или цитата расходится с выбранной редакцией: '+kind+' '+source.id);
      return false;
    }
    return true;
  };
  for (const episode of episodes) {
    if (!Array.isArray(episode.sources) || !Array.isArray(episode.missing) ||
        ![episode.actor,episode.action,episode.explanation].every(v => typeof v === 'string' && v.trim())) {
      return ['Неполный эпизод'];
    }
    const mark = ['Из кодекса: «','В кодексе сказано «'].find(label => episode.explanation.includes(label));
    if (mark) {
      const pos = episode.explanation.lastIndexOf(mark);
      const quoted = episode.explanation.slice(pos + mark.length).replace(/»[.!]?$/u, '');
      if (!quoted || !episode.sources.some(src => src.text.includes(quoted))) {
        issues.push('Дополнительная цитата пояснения не совпадает с текстом пункта');
      }
      if (/^(?:(?:Исключения и границы|Устранение последствий|Охват|Разрешено|Нарушение|Доказательства|Граница применения|Обязательное предварительное уведомление)[.:]?)$/iu.test(quoted.trim())) {
        issues.push('Выбран один заголовок без текста нормы');
      }
      if (expect.inapplicableQuotes?.some(entry =>
        episode.sources.some(src => entry.ruleId === src.id) && new RegExp(entry.pattern, 'iu').test(quoted))) {
        issues.push('Цитата описывает другое обстоятельство, существенное для вывода');
      }
    }
    for (const source of episode.sources) if (compare(source,allowedRules,'пункт')) verifiedIds.add(source.id);
    if (['possible','violation'].includes(episode.status) && episode.sources.some(s => expect.unexpectedRiskIds?.includes(s.id))) {
      issues.push('Пользователь не описывал основания этого подозрения: ' + episode.sources[0]?.number);
    }
    if (episode.status === 'violation' && episode.missing.length) issues.push('Уверенная квалификация при недостающем условии');
    if (episode.status === 'violation' && expect.forbiddenFirm) issues.push('Вынесено необоснованное уверенное обвинение');
    if (episode.status === 'violation' && !expect.forbiddenFirm && !expect.episodes.some(wanted => fits(wanted, episode))) {
      issues.push('Добавлено уверенное обвинение сверх ожидаемых событий: ' + episode.actor);
    }
    if (episode.status === 'violation' && expect.noFirmActor && new RegExp(expect.noFirmActor,'iu').test(episode.actor)) {
      issues.push('Нарушение ошибочно приписано участнику: '+episode.actor);
    }
  }
  if (expect.maxEpisodes && episodes.length > expect.maxEpisodes) issues.push('В ответ попало действие, которого не было в рассказе');
  if (!matchDistinct(expect.episodes,episodes)) issues.push('Нет отдельного эпизода с ожидаемым участником, оценкой и пунктом');
  if (result.questions.length < expect.minQuestions || result.questions.length > 3) issues.push('Количество уточнений не соответствует ситуации');
  const sanctionIds = new Set();
  for (const sanction of result.sanctions) {
    if (!compare(sanction,allowedSanctions,'санкция')) continue;
    if (!allowedSanctions.get(sanction.id).ruleIds.some(id => verifiedIds.has(id))) issues.push('Мера не связана с приведённым пунктом');
    sanctionIds.add(sanction.id);
  }
  if (expect.noSanctions && sanctionIds.size) issues.push('Показана неприменимая таблица санкций');
  if ((expect.sanctions ?? []).some(id => !sanctionIds.has(id))) issues.push('Пропущена утверждённая таблица мер');
  const explanation = [
    result.summary, ...episodes.flatMap(e => [e.explanation.split(/Из кодекса: «|В кодексе сказано «/u)[0], ...e.missing]), ...result.questions
  ].join(' ').normalize('NFC');
  for (const cue of cues[id] ?? []) {
    if (!new RegExp(cue,'iu').test(explanation)) issues.push('Не найдено объяснение существенного условия (' + cue + ')');
  }
  return [...new Set(issues)];
}
