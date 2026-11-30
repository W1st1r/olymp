import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { buildCorpus, loadCorpus, sanctionStages } from './corpus.mjs';
import { selectArchive } from '../rules-archive.js';

// Commit times identify the order of changes to the public source, not when a game
// server adopted them. §1.22 and the publication notice govern historical conclusions.
const root = 'https://w1st1r.github.io/olymp/rules/';
const introduction = '2026-11-24T09:42:12Z';
const editions = [
  { id: '1.1-pre-beta', commit: 'f0fc3081309ce1764be9713418771c40a3049a63',
    title: '1.1 · до публикации условий BETA', sourceAt: '2026-11-23T09:42:59Z',
    hash: '1129955c670a9cf84132d6f507291fa422d49ab14d00eccae0ee32b61507b4ed' },
  { id: '1.1-beta', commit: '087f30744e07fc4407342b3d35a5bafe75a65cac',
    title: '1.1 · первые опубликованные условия BETA', sourceAt: '2026-11-24T16:03:51Z',
    hash: '22087b8fd4bb37e0fdc7b1f30aed2d14aca84330df014b91cc0ce0d6656bb4bb' },
  { id: '1.1-beta-economy', commit: '677c634eb309226724d4876194e4b11657060197',
    title: '1.1 · BETA с уточнениями казны', sourceAt: '2026-11-24T16:18:58Z',
    hash: 'cce135af27168ac660f69212df0ace898133c8bfeaeec78a92291e19c2737073' }
];
const archiveFolder = fileURLToPath(new URL('../docs/rules/archive/', import.meta.url));
const snapshotURL = item => root + 'archive/' + item.id + '/';
const hash = rows => createHash('sha256').update(JSON.stringify(rows)).digest('hex');
let snapshots;
let liveSourceHash;

function loadSnapshots() {
  if (snapshots) return snapshots;
  const changes = JSON.parse(gunzipSync(readFileSync(new URL('archive-data.json.gz', import.meta.url))));
  if (changes.length !== editions.length) throw new Error('Неполный архив правил');
  const previous = new Map();
  snapshots = new Map(changes.map((changed, index) => {
    for (const row of changed) previous.set(row.id, row);
    const rows = [...previous.values()];
    const item = editions[index];
    if (hash(rows) !== item.hash) throw new Error('Не совпала контрольная сумма архивного кодекса');
    return [item.id, rows];
  }));
  return snapshots;
}

const historicalNotice = item => 'Архив опубликованного текста: ' + item.title + '. Снимок исходников от ' + item.sourceAt + '. Срок вступления редакции 1.1 по кодексу — 24.11.2026 09:42:12 UTC. Время коммита фиксирует изменение текста сайта; точный момент применения на игровом сервере отдельно не подтверждён. Учитывайте пункт 1.22 о более строгих и смягчающих изменениях.';

export function loadArchive(id, contacts = {}) {
  const item = editions.find(e => e.id === id);
  if (!item) throw new RangeError('Неизвестная редакция архива');
  return buildCorpus(loadSnapshots().get(id), {
    edition: item.title, effectiveDate: introduction, publicationDate: '2026-11-23',
    status: historicalNotice(item), pageURL: snapshotURL(item), contacts
  });
}

function replacedBase(row, pageURL) {
  return { ...row, url: pageURL + new URL(row.url).hash };
}

function archivePatch(current, target) {
  const { rules, sanctions, revision, ...metadata } = target;
  function delta(rows, base) {
    const byId = new Map(base.map(row => [row.id, replacedBase(row, target.pageURL)]));
    return {
      ids: rows.map(row => row.id),
      changed: rows.filter(row => JSON.stringify(byId.get(row.id)) !== JSON.stringify(row))
    };
  }
  return { baseRevision: current.revision, revision, metadata,
    rules: delta(rules, current.rules), sanctions: delta(sanctions, current.sanctions) };
}

const releases = new WeakMap();
function releaseInfo(current) {
  if (releases.has(current)) return releases.get(current);
  liveSourceHash ??= hash(JSON.parse(readFileSync(new URL('../rules-book.json', import.meta.url))));
  const archives = new Map(editions.map(e => [e.id, loadArchive(e.id, current.contacts)]));
  const manifest = { format: 1, effectiveDate: introduction, current: {
    edition: current.edition, revision: current.revision, corpusPath: 'ai/corpus.json'
  }, snapshots: editions.map(item => ({ id: item.id, sourceAt: item.sourceAt,
    currentMatch: liveSourceHash === item.hash && current.edition === '1.1' && current.effectiveDate === introduction,
    note: historicalNotice(item), edition: archives.get(item.id).edition, revision: archives.get(item.id).revision,
    corpusPath: 'archive/' + item.id + '/corpus-patch.json'
  })) };
  const bundle = { archives, manifest };
  releases.set(current, bundle);
  return bundle;
}

export function selectRules(eventDate, { current }) {
  const { manifest, archives } = releaseInfo(current);
  const result = selectArchive(eventDate, manifest);
  return { state: result.state, note: result.note, corpus: result.state === 'archive' ? archives.get(result.id) : current };
}

const escapeHTML = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function renderArchive(item, rows) {
  // Only checked-in, checksum-verified website HTML is included as markup.
  const heading = row => escapeHTML(row.number + ' · ' + row.title);
  const chapters = rows.filter(row => !row.number.includes('.')).map(chapter => {
    const entries = rows.filter(row => row.number.startsWith(chapter.number + '.')).map(row => {
      const tiers = row.tiers?.map((tier, i) => '<div><dt>' + sanctionStages[i] + '</dt><dd>' + escapeHTML(tier.label) + '</dd></div>').join('');
      return '<article class="rule-card" id="' + row.id + '"><h3><a href="#' + row.id + '">' + heading(row) + '</a></h3>' +
        (row.lead ? '<p>' + escapeHTML(row.lead) + '</p>' : '') + (tiers ? '<dl class="tiers">' + tiers + '</dl>' : '') +
        '<div class="copy">' + row.body + '</div></article>';
    }).join('');
    return '<section class="book-chapter" id="' + chapter.id + '"><h2>' + heading(chapter) + '</h2><div class="copy">' + chapter.body + '</div>' + entries + '</section>';
  }).join('');
  return '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,follow"><title>Архив кодекса OLYMP · ' + escapeHTML(item.title) + '</title><link rel="stylesheet" href="../../../theme.css"><link rel="stylesheet" href="../../book.css"><style>body{padding:1rem}main{max-width:60rem;margin:auto}:target{outline:2px solid #d4ad61;outline-offset:2px;scroll-margin:1rem}</style></head>' +
    '<body><main class="codex"><header class="book-head"><p>Архив кодекса OLYMP</p><h1>' + escapeHTML(item.title) + '</h1><p>' + escapeHTML(historicalNotice(item)) + '</p><a href="../../">Текущие правила</a> · <a href="https://github.com/W1st1r/olymp/blob/' + item.commit + '/rules-book.json">Исходный текст этой публикации</a></header>' + chapters + '</main></body></html>\n';
}

export async function writeArchivePages(folder = archiveFolder, aiFolder = resolve(folder, '..', 'ai')) {
  const current = loadCorpus();
  const { archives, manifest } = releaseInfo(current);
  await mkdir(aiFolder, { recursive: true });
  await writeFile(resolve(aiFolder, 'archive-manifest.json'), JSON.stringify(manifest));
  for (const item of editions) {
    const destination = resolve(folder, item.id);
    await mkdir(destination, { recursive: true });
    await writeFile(resolve(destination, 'index.html'), renderArchive(item, loadSnapshots().get(item.id)));
    if (!manifest.snapshots.find(snapshot => snapshot.id === item.id).currentMatch) {
      await writeFile(resolve(destination, 'corpus-patch.json'), JSON.stringify(archivePatch(current, archives.get(item.id))));
    }
  }
}
