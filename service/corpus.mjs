import { createHash } from 'node:crypto';
import { markReviewed } from './rule-review.mjs';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

// Dates are those printed on the published code. Synchronization in game is a separate fact.
export const publication = Object.freeze({
  edition: '1.1',
  publicationDate: '2026-11-23',
  effectiveDate: '2026-11-24T09:42:12Z',
  status: 'До синхронизации с игрой — для ознакомления.',
  pageURL: 'https://w1st1r.github.io/olymp/rules/'
});

export function publicationNotice(meta = publication) {
  const day = (date, zone) => new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: zone
  }).format(new Date(date)).replace(/\s*г\.$/u, '');
  const time = zone => new Intl.DateTimeFormat('ru-RU', {
    hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: zone
  }).format(new Date(meta.effectiveDate));
  const effective = meta.effectiveDate
    ? ' Срок вступления по кодексу · ' + day(meta.effectiveDate, 'Europe/Moscow') + ' в ' +
      time('Europe/Moscow') + ' МСК (' + time('UTC') + ' UTC).'
    : '';
  return 'Публикация · ' + day(meta.publicationDate, 'UTC') + '.' + effective + ' ' + meta.status;
}

export const sanctionStages = Object.freeze(['Первый раз', 'Второй раз', 'Третий и далее']);

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
const corpusTags = new Set(['p', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'strong', 'em', 'b', 'i', 'a', 'br', 'ul', 'ol', 'li']);

// Convert the trusted, small HTML vocabulary emitted by the codebook to the visible text.
// Preserve paragraphs, row/column boundaries and the words inside inline markup.
function bodyText(html) {
  if (typeof html !== 'string') throw new Error('Отсутствует текст пункта кодекса');
  return html.replace(/<(\/?)([a-z0-9]+)\b[^>]*>/gi, (_, close, name) => {
    name = name.toLowerCase();
    if (!corpusTags.has(name)) throw new Error('Неизвестная разметка кодекса: ' + name);
    if (name === 'br' || (close && ['p', 'tr', 'li'].includes(name))) return '\n';
    if (close && (name === 'td' || name === 'th')) return '\t';
    return '';
  }).replace(/&(#\d+|#x[a-f\d]+|[a-z]+);/gi, (_, code) => {
    if (code[0] === '#') return String.fromCodePoint(code[1].toLowerCase() === 'x'
      ? parseInt(code.slice(2), 16) : Number(code.slice(1)));
    if (!Object.hasOwn(entities, code)) throw new Error('Неизвестная сущность кодекса: ' + code);
    return entities[code];
  }).replace(/\t+\n/g, '\n').trim();
}

// Reading links to the governing mechanics. The normative text always comes from rules-book.json.
// All clauses and the exceptions within them are made available even without a cross-reference.
const contextGroups = [
  ['4.1', '4.3', '4.9', '4.10', '9.4'],
  ['4.1', '4.10', '5.2', '5.4', '5.6', '9.12', '9.14'],
  ['5.1', '5.4', '9.9', '9.10', '9.11'],
  ['3.4', '4.5', '9.5', '9.6', '9.7'],
  ['3.9', '7.1', '7.2', '1.19'],
  ['6.1', '1.7', '1.8', '1.23', '1.24', '1.25', '1.26', '1.27', '9.17'],
  ['6.3', '6.4', '8.1', '8.2', '8.3', '8.4', '8.5', '8.6', '8.7', '8.8']
];
// These mechanics define exceptions or limits referred to by name in the provisions.
const exceptionReferences = {
  '4.1': ['4.10', '9.14'], '4.10': ['9.14'],
  '5.2': ['9.14'], '5.4': ['9.10', '9.11', '9.14']
};
const conditionLine = /^(?:Исключения и границы|Граница применения|Разрешено|Обязательное предварительное уведомление|Охват)\.\s|^Если тем же действием\s/u;

function tierSchedule(entry, url) {
  if (!entry.tiers) return null;
  if (entry.tiers.length !== sanctionStages.length ||
      entry.tiers.some(tier => !tier?.type || !tier.label?.trim())) {
    throw new Error('Неполная таблица мер пункта ' + entry.number);
  }
  const tiers = entry.tiers.map(({ type, label }, i) => ({ stage: sanctionStages[i], type, label }));
  return {
    id: 'tiers-' + entry.number.replaceAll('.', '-'), ruleIds: [entry.id], number: entry.number,
    title: entry.title, url, text: tiers.map(tier => tier.stage + '\t' + tier.label).join('\n'), tiers
  };
}

export function buildCorpus(rows, options = {}) {
  const { pageURL, edition, effectiveDate, publicationDate, status, contacts = {} } =
    { ...publication, ...options };
  const byNumber = new Map(rows.map(row => [row.number, row]));
  const byId = new Set(rows.map(row => row.id));
  if (!rows.length || byId.size !== rows.length || byNumber.size !== rows.length ||
      rows.some(row => !/^[a-z][a-z\d-]*$/.test(row.id) ||
        !/^\d+(?:\.\d+)?$/.test(row.number) || !row.title?.trim())) {
    throw new Error('Неполные или повторяющиеся идентификаторы в кодексе');
  }
  if (!pageURL.startsWith('https://') || new URL(pageURL).hash) throw new Error('Некорректный адрес кодекса');
  const presentIds = new Set(rows.filter(row => row.body || row.lead).map(row => row.id));
  const idsOf = numbers => [...new Set(numbers.map(number => byNumber.get(number)?.id)
    .filter(id => presentIds.has(id)))];
  const references = text => Array.from(text.replace(/редакци[ияю]\s+\d+\.\d+/giu, '').matchAll(/(?<![\d.])\d{1,2}\.\d{1,2}(?![\d.]*\d)/g),
    match => match[0]);
  const sanctions = [];
  const rules = [];
  for (const entry of rows) {
    const chapter = byNumber.get(entry.number.split('.')[0]);
    if (!chapter) throw new Error('Не найдена глава пункта ' + entry.number);
    const body = bodyText(entry.body);
    if (!body && !entry.lead && !entry.number.includes('.')) continue; // Pure navigational headings.
    if (!body) throw new Error('Пустой текст пункта ' + entry.number);
    const url = new URL('#' + entry.id, pageURL).href;
    const schedule = tierSchedule(entry, url);
    if (schedule) sanctions.push(schedule);
    const conditions = body.split('\n').filter(line => conditionLine.test(line));
    const text = [entry.lead, schedule?.text, body].filter(Boolean).join('\n');
    const links = contextGroups.filter(group => group.includes(entry.number)).flat();
    if (schedule) links.push('1.2', '1.11', '1.12', '1.13', '1.14', '1.18');
    const others = numbers => idsOf(numbers.filter(number => number !== entry.number));
    const exceptions = others([...conditions.flatMap(references), ...(exceptionReferences[entry.number] ?? [])]);
    rules.push({
      id: entry.id, number: entry.number, title: entry.title, section: chapter.title,
      sectionId: chapter.id, url, text, related: others([...references(text), ...links]),
      exceptions, conditions, sanctionIds: schedule ? [schedule.id] : []
    });
  }
  const corpus = { edition, effectiveDate, publicationDate, status, pageURL, contacts, rules, sanctions };
  markReviewed(corpus);
  const revision = createHash('sha256').update(JSON.stringify(corpus)).digest('hex');
  return { ...corpus, revision };
}

function readJSON(file) {
  return JSON.parse(readFileSync(new URL('../' + file, import.meta.url), 'utf8'));
}

export function loadCorpus() {
  const config = readJSON('config.json');
  const privacy = readJSON('privacy.json');
  const privateSection = privacy.sections.find(section =>
    section.title === 'Конфиденциальное обращение и обжалование');
  const contacts = {
    help: config.help, contactsPage: new URL('../contacts/', publication.pageURL).href,
    privateAppeal: privateSection?.url ?? null
  };
  return buildCorpus(readJSON('rules-book.json'), { contacts });
}

// The Pages artifact and the service use the same canonical projection of published inputs.
export function writeCurrentCorpus() {
  const corpus = loadCorpus();
  const directory = new URL('../docs/rules/ai/', import.meta.url);
  mkdirSync(directory, { recursive: true });
  writeFileSync(new URL('corpus.json', directory), JSON.stringify(corpus) + '\n');
  return corpus;
}
