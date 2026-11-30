// Build time only. Index generation runs the same pinned browser worker as the
// live page. A content-only rebuild checks the resulting index for every edition.
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {hydrateArchive} from './rules-archive.js';
import {indexFile,loadIndex} from './semantic-index.mjs';

import {descriptions} from './semantic-vocabulary.mjs';

export function passages(corpus) {
  const result = [];
  for (const rule of corpus.rules) {
    const lines = rule.text.split('\n').map(s => s.trim()).filter(Boolean);
    const title = rule.title + '. ';
    const entries = new Set([title + lines[0].slice(0, 650)]);
    // A paraphrase of an example (including a permitted action) often has
    // little vocabulary in common with the definition at the start of a clause.
    const examples = lines.filter(s => /^(?:Нарушение|Разрешено|Граница применения)\. /u.test(s));
    for (const line of examples) entries.add(title + line.slice(line.indexOf('. ') + 2, 652));
    const boundaries = lines.find(s => /^Исключения и границы\. /u.test(s));
    if (boundaries) entries.add(title + boundaries.replace(/^Исключения и границы\. /u,'').slice(0,650));
    if (!examples.length) {
      // Procedural and gameplay clauses also have second/subsequent paragraphs.
      for (const line of lines.slice(1).filter(s => !s.includes('\t')).slice(0,3)) {
        entries.add(title + line.slice(0,650));
      }
    }
    if (rule.reviewed) {
      for (const description of descriptions[rule.number] ?? []) entries.add(description);
    }
    for (const text of entries) result.push({number:rule.number,text});
  }
  return result;
}

const site = new URL('./docs/rules/',import.meta.url);
const read = path => JSON.parse(fs.readFileSync(new URL(path,site),'utf8'));
function editions() {
  const current = read('ai/corpus.json');
  const manifest = read('ai/archive-manifest.json');
  return [current,...manifest.snapshots.filter(s => !s.currentMatch && s.revision !== current.revision).map(s =>
    hydrateArchive(current,{...s,state:'archive'},read(s.corpusPath)))];
}
export function verifySemanticIndexes() {
  const sums = read('ai/semantic/SHA256SUMS.json');
  for (const corpus of editions()) {
    const name = indexFile(corpus.revision);
    const bytes = fs.readFileSync(new URL(name,site));
    if (sums[name] !== createHash('sha256').update(bytes).digest('hex')) throw new Error('Изменился семантический индекс '+name);
    const asset = JSON.parse(bytes);
    loadIndex(asset,corpus);
    const rows = passages(corpus);
    if (rows.length !== asset.numbers.length || rows.some((row,i) => row.number !== asset.numbers[i]) ||
        asset.passagesDigest !== createHash('sha256').update(JSON.stringify(rows)).digest('hex')) {
      throw new Error('Постройте векторы обновлённой редакции: python qa/rules-assistant/semantic-browser.py --build');
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === '--entries') {
    const sets = editions().map(corpus => {
      const rows = passages(corpus);
      return {revision:corpus.revision, file:indexFile(corpus.revision), rows,
        passagesDigest:createHash('sha256').update(JSON.stringify(rows)).digest('hex')};
    });
    process.stdout.write(JSON.stringify(sets));
  } else verifySemanticIndexes();
}
