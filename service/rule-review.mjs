// A build recognizes only explicit, content-addressed snapshots of deterministic decisions.
// Looking up a rule or quoting the published text never requires such recognition.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const registryURL = new URL('./reviewed-clauses.json', import.meta.url);
const registry = JSON.parse(readFileSync(registryURL, 'utf8'));
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const normalize = value => value.replace(/\s+/gu, ' ').trim();

export function fingerprintsFor({ rules, sanctions }) {
  const schedules = new Map(sanctions.map(schedule => [schedule.id, schedule.tiers]));
  const own = new Map(rules.map(rule => [rule.id, digest([
    rule.id, rule.number, rule.title, rule.section, normalize(rule.text),
    rule.sanctionIds.map(id => schedules.get(id)), rule.related, rule.exceptions
  ])]));
  const references = new Map(rules.map(rule => [rule.id, new Set([
    rule.sectionId, ...rule.related, ...rule.exceptions
  ])]));
  // An amendment may introduce a new exception by referencing an existing rule in the new text only.
  for (const rule of rules) {
    for (const id of [...rule.related, ...rule.exceptions]) references.get(id)?.add(rule.id);
  }
  return new Map(rules.map(rule => {
    const linked = [...references.get(rule.id)].filter(id => id !== rule.id && own.has(id)).sort();
    return [rule.id, digest([own.get(rule.id), linked.map(id => [id, own.get(id)])])];
  }));
}

export function markReviewed(corpus) {
  const signatures = fingerprintsFor(corpus);
  for (const rule of corpus.rules) {
    rule.reviewed = registry[rule.id]?.includes(signatures.get(rule.id)) === true;
  }
}
