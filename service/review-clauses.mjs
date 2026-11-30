import { readFileSync, writeFileSync } from 'node:fs';
import { loadCorpus } from './corpus.mjs';
import { fingerprintsFor, registryURL } from './rule-review.mjs';

// Only use --accept after checking the text, linked clauses, evaluator and paired tests.
const [command = '--list', ...numbers] = process.argv.slice(2);
const corpus = loadCorpus();
const signatures = fingerprintsFor(corpus);
if (command === '--list') {
  for (const rule of corpus.rules.filter(r => !r.reviewed)) {
    console.log([rule.number, rule.title, signatures.get(rule.id)].join('\t'));
  }
} else if (command === '--accept' && numbers.length && numbers.every(n => corpus.rules.some(r => r.number === n))) {
  const registry = JSON.parse(readFileSync(registryURL, 'utf8'));
  for (const rule of corpus.rules.filter(r => numbers.includes(r.number))) {
    const approved = new Set(registry[rule.id] ?? []);
    approved.add(signatures.get(rule.id));
    registry[rule.id] = [...approved];
  }
  writeFileSync(registryURL, JSON.stringify(registry, null, 2) + '\n');
} else {
  console.error('node service/review-clauses.mjs --list | --accept <номер пункта> [...]');
  process.exitCode = 2;
}
