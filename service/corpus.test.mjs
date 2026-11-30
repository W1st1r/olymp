import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { buildCorpus, loadCorpus, publicationNotice, sanctionStages } from './corpus.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const rows = JSON.parse(read('rules-book.json'));
const corpus = loadCorpus();
const at = number => corpus.rules.find(rule => rule.number === number);

test('every substantive published clause has one matching address and its complete visible paragraphs', () => {
  const page = read('docs/rules/index.html');
  const substantive = rows.filter(entry => entry.body || entry.lead);
  assert.equal(corpus.rules.length, substantive.length);
  for (const entry of substantive) {
    const rule = at(entry.number);
    assert.equal(rule.id, entry.id);
    assert.equal(rule.title, entry.title);
    assert.equal(new URL(rule.url).hash, '#' + entry.id);
    assert.equal(page.split('id="' + entry.id + '"').length, 2, entry.id);
    assert.ok(page.includes('id="' + rule.sectionId + '"'));
    if (entry.lead) assert.ok(rule.text.includes(entry.lead));
    for (const [, html] of entry.body.matchAll(/<p>([\s\S]*?)<\/p>/g)) {
      const visible = html.replace(/<\/?strong>/g, '').replaceAll('&lt;', '<').replaceAll('&gt;', '>');
      assert.ok(rule.text.includes(visible), entry.id + ' ' + visible.slice(0, 60));
    }
  }
  assert.ok(at('11.1').text.includes('OWNER\tДа\tДа'));
});

test('every sanction is exactly the published table, with stages, conditions and cited rule', () => {
  const sanctioned = rows.filter(rule => rule.tiers);
  assert.equal(corpus.sanctions.length, sanctioned.length);
  for (const row of sanctioned) {
    const rule = at(row.number);
    const [id] = rule.sanctionIds;
    const schedule = corpus.sanctions.find(item => item.id === id);
    assert.deepEqual(schedule.ruleIds, [rule.id]);
    assert.equal(schedule.url, rule.url);
    assert.equal(schedule.text, row.tiers.map((tier, i) => sanctionStages[i] + '\t' + tier.label).join('\n'));
    assert.ok(rule.text.includes(schedule.text));
    assert.ok(rule.conditions.some(text => text.startsWith('Исключения и границы.')));
  }
  assert.deepEqual(at('11.1').sanctionIds, []); // Staff command ceilings never become a player sanction.
});

test('siege, regional conditions and repeat requirements stay connected to actual clauses', () => {
  const ids = new Set(corpus.rules.map(rule => rule.id));
  for (const rule of corpus.rules) for (const id of [...rule.related, ...rule.exceptions]) {
    assert.ok(ids.has(id), id);
    assert.notEqual(id, rule.id);
  }
  assert.ok(at('4.1').conditions.some(text => text.includes('осадный грабёж отключён')));
  assert.ok(at('4.1').exceptions.includes(at('9.14').id));
  assert.ok(at('5.2').related.includes(at('9.14').id));
  assert.ok(at('2.1').related.includes(at('1.11').id));
  assert.ok(at('3.8').conditions.some(text => text.startsWith('Обязательное предварительное уведомление.')));
});

test('digest binds the selected text, sanctions, contacts, addresses and publication status', () => {
  const seed = buildCorpus(rows);
  assert.match(seed.revision, /^[a-f\d]{64}$/);
  assert.equal(buildCorpus(rows).revision, seed.revision);
  const changed = structuredClone(rows);
  changed.find(entry => entry.tiers).tiers[0].label = 'Контрольное изменение';
  assert.notEqual(buildCorpus(changed).revision, seed.revision);
  for (const override of [{ status: 'иной статус' }, { contacts: { help: 'другой контакт' } },
    { pageURL: 'https://w1st1r.github.io/olymp/rules/archive/' }]) {
    assert.notEqual(buildCorpus(rows, override).revision, seed.revision);
  }
  assert.ok(publicationNotice().includes('24 ноября 2026 в 12:42:12 МСК (09:42:12 UTC)'));
  assert.equal(corpus.edition, '1.1');
  assert.equal(corpus.contacts.help, JSON.parse(read('config.json')).help);
  assert.equal(corpus.contacts.privateAppeal, JSON.parse(read('privacy.json')).sections.find(
    entry => entry.title === 'Конфиденциальное обращение и обжалование').url);
});

test('rejects ambiguous or malformed source records before use', () => {
  assert.throws(() => buildCorpus([...rows, rows[0]]));
  assert.throws(() => buildCorpus([{ ...rows[1], body: '<script>x</script>' }, rows[0]]));
  const tier = rows.find(rule => rule.tiers);
  assert.throws(() => buildCorpus([rows.find(rule => rule.number === '2'), { ...tier, tiers: [] }]));
});

test('published current JSON exactly matches the corpus served to the model', () => {
  const published = JSON.parse(read('docs/rules/ai/corpus.json'));
  assert.deepEqual(published, corpus, 'rebuild the site after changing a source of rules or contacts');
});

test('an amendment disables old conclusions for the clause and the property/war rules that use it', () => {
  const changed = structuredClone(rows);
  changed.find(r => r.number === '9.14').body += '<p>Проверочное изменение условий осады.</p>';
  const after = buildCorpus(changed);
  const reviewed = number => after.rules.find(rule => rule.number === number).reviewed;
  for (const n of ['9.14','4.1','4.10','5.2']) {
    assert.equal(at(n).reviewed, true, n);
    assert.equal(reviewed(n), false, n);
  }
  assert.equal(reviewed('2.1'), true); // An independent area remains usable.
  const added = [...rows, {id:'rule-4-11',number:'4.11',title:'Тест',body:'<p>Контрольное исключение для пункта 4.1.</p>'}];
  const amended = buildCorpus(added);
  assert.equal(amended.rules.find(r => r.number === '4.11').reviewed, false);
  assert.equal(amended.rules.find(r => r.number === '4.1').reviewed, false);
});
