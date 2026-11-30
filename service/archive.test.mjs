import { strict as assert } from 'node:assert';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { loadArchive, selectRules, writeArchivePages } from './archive.mjs';
import { loadCorpus } from './corpus.mjs';
import { hydrateArchive, selectArchive } from '../rules-archive.js';

const current = loadCorpus();
const at = date => selectRules(date, { current });
const clause = (corpus, number) => corpus.rules.find(rule => rule.number === number);

test('historical publication, time zones and the first applicable date', () => {
  assert.equal(at('').corpus, current);
  assert.equal(at('2026-11-23').state, 'unavailable');
  assert.equal(at('2026-11-24T09:42:11Z').state, 'unavailable');
  assert.equal(at('2026-11-24').state, 'ambiguous');
  const early = at('2026-11-24T12:42:12+03:00');
  assert.equal(early.state, 'archive');
  assert.match(clause(early.corpus, '9.14').text, /В разработке/);
  assert.match(clause(early.corpus, '9.14').url, /\/1\.1-pre-beta\/#section-9-14$/);
  assert.equal(at('2026-11-24T16:03:50Z').corpus, early.corpus);
  const beta = at('2026-11-24T16:03:51Z');
  assert.equal(beta.state, 'archive');
  assert.match(clause(beta.corpus, '9.14').text, /Осадный грабёж отключён/);
  assert.doesNotMatch(clause(beta.corpus, '9.12').text, /payday/);
  assert.notEqual(early.corpus.revision, beta.corpus.revision);
  assert.equal(at('2026-11-24T16:18:58Z').corpus, current);
  assert.match(clause(current, '9.12').text, /Клановый payday/);
  assert.equal(at('2026-11-25').state, 'current');
  assert.equal(at('2999-01-01').state, 'unavailable');
});

test('rejects normalized impossible dates and timezone-less clock times', () => {
  for (const input of ['2026-02-31', 'yesterday', '2026-11-24T12:00', '2026-12-00', 123]) {
    assert.throws(() => at(input), RangeError);
  }
});

test('historical citations resolve to their own clauses, full approved text and complete sanction tables', async () => {
  const path = await mkdtemp(join(tmpdir(), 'olymp-archives-'));
  try {
    const rulesPath = join(path, 'rules');
    const snapshots = join(rulesPath, 'archive');
    await writeArchivePages(snapshots);
    const manifest = JSON.parse(await readFile(join(rulesPath, 'ai/archive-manifest.json')));
    assert.equal(manifest.current.revision, current.revision);
    for (const date of ['2026-11-24T15:00:00Z','2026-11-24T16:05:00Z']) {
      const selection = selectArchive(date, manifest);
      const patch = JSON.parse(await readFile(join(rulesPath, selection.corpusPath)));
      assert.deepEqual(hydrateArchive(current, selection, patch), at(date).corpus);
      assert.throws(() => hydrateArchive({...current, revision:'different'}, selection, patch));
    }
    for (const id of ['1.1-pre-beta', '1.1-beta', '1.1-beta-economy']) {
      const corpus = loadArchive(id);
      const html = await readFile(join(snapshots, id, 'index.html'), 'utf8');
      const anchors = [...html.matchAll(/\bid="([\w-]+)"/g)].map(match => match[1]);
      assert.equal(new Set(anchors).size, anchors.length);
      for (const rule of corpus.rules) {
        assert(anchors.includes(rule.id));
        assert.equal(new URL(rule.url).pathname, '/olymp/rules/archive/' + id + '/');
      }
      for (const sanction of corpus.sanctions) {
        for (const { label } of sanction.tiers) assert(html.includes(label));
      }
      assert.match(html, /github\.com\/W1st1r\/olymp\/blob\/[a-f\d]{40}\/rules-book.json/);
      assert.doesNotMatch(html, />undefined</);
    }
  } finally {
    await rm(path, { recursive: true, force: true });
  }
});
