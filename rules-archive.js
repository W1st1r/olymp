const priorToCode = 'Для этого события редакция 1.1 ещё не вступила в силу по указанному в кодексе сроку. Предыдущего утверждённого текста в доступном архиве нет. Можно обсудить только доступную редакцию. Не устанавливать нарушение или санкцию задним числом.';
const uncertainTime = 'В этот день опубликованный текст менялся. Для выбора снимка уточните время события и часовой пояс. До уточнения можно объяснить текущий текст, но нельзя установить по нему историческое нарушение или санкцию.';
const untrackedChange = 'Между архивной и текущей публикациями есть изменения без подтверждённой даты. Нельзя установить, какой вариант действовал на дату события; доступен справочный разбор сегодняшнего текста.';

// A day without a supplied offset is the Moscow calendar day used in the codex.
// ISO local clock times without a timezone are deliberately ambiguous and rejected.
function period(input) {
  const m = /^(\d{4}-\d{2}-\d{2})(?:T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.\d{1,3})?)?(Z|[+-](?:0\d|1[0-3]):[0-5]\d|[+-]14:00))?$/u.exec(input);
  if (!m) throw new RangeError('Укажите дату по Москве или время ISO с часовым поясом');
  const calendar = Date.parse(m[1] + 'T00:00:00Z');
  if (!Number.isFinite(calendar) || new Date(calendar).toISOString().slice(0, 10) !== m[1]) {
    throw new RangeError('Такой даты нет в календаре');
  }
  if (m[2]) {
    const instant = Date.parse(input);
    return [instant, instant];
  }
  const start = calendar - 3 * 3600_000;
  return [start, start + 24 * 3600_000 - 1];
}

function editionAt(time, manifest) {
  if (time < Date.parse(manifest.effectiveDate)) return null;
  return manifest.snapshots.findLast(item => Date.parse(item.sourceAt) <= time);
}

// All paths in this manifest resolve relative to the public rules page (/olymp/rules/).
export function selectArchive(eventDate, manifest) {
  if (manifest?.format !== 1 || !manifest.current?.revision || !manifest.snapshots?.length) {
    throw new TypeError('Не удалось загрузить список редакций');
  }
  const current = (state, note) => ({ ...manifest.current, state, note });
  if (eventDate == null || eventDate === '') return current('current', '');
  if (typeof eventDate !== 'string' || eventDate.length > 35) throw new RangeError('Некорректная дата события');
  const [from, to] = period(eventDate);
  if (from > Date.now()) return current('unavailable', 'Дата события в будущем. Для справки доступна сегодняшняя публикация.');
  const first = editionAt(from, manifest), last = editionAt(to, manifest);
  if (first !== last) return current('ambiguous', uncertainTime);
  if (!first) return current('unavailable', priorToCode);
  if (first.currentMatch) return current('current', 'Текст опубликованной редакции на указанную дату совпадает с текущим. Фактическая синхронизация с игрой отдельно не подтверждена.');
  if (first === manifest.snapshots.at(-1)) return current('unavailable', untrackedChange);
  return { ...first, state: 'archive' };
}

// Personal detail and the event date stay in the calling tab. This function has no I/O.
export function hydrateArchive(current, selection, patch) {
  if (selection.state !== 'archive' || patch?.baseRevision !== current.revision ||
      patch.revision !== selection.revision || patch.metadata.edition !== selection.edition) {
    throw new Error('Архивная поправка относится к другой версии правил');
  }
  function restore(base, delta) {
    const rows = new Map(base.map(row => [row.id, { ...row, url: patch.metadata.pageURL + new URL(row.url).hash }]));
    for (const row of delta.changed) rows.set(row.id, row);
    const selected = delta.ids.map(id => rows.get(id));
    if (selected.includes(undefined) || new Set(delta.ids).size !== selected.length) {
      throw new Error('Архивный снимок правил неполон');
    }
    return selected;
  }
  return { ...patch.metadata, rules: restore(current.rules, patch.rules),
    sanctions: restore(current.sanctions, patch.sanctions), revision: patch.revision };
}
