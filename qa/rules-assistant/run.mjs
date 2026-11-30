// All input is synthetic. Offline benchmark of the same lite module used by the site.
import { cpus, platform } from 'node:os';
import { performance } from 'node:perf_hooks';
import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { loadCorpus } from '../../service/corpus.mjs';
import { selectRules } from '../../service/archive.mjs';
import { dateInText, validateResult } from '../../rules-engine.js';
import { cases } from './cases.mjs';
import { evaluate } from './check.mjs';

export function verifyFixtures(corpus) {
  const rules = new Set(corpus.rules.map(r => r.id));
  const sanctions = new Set(corpus.sanctions.map(r => r.id));
  const ids = new Set();
  for (const c of cases) {
    if (!c.title || ids.has(c.id) || !c.turns?.length) throw Error('Некорректный случай ' + c.id);
    ids.add(c.id);
    for (const {message,expect} of c.turns) {
      if (!message.trim() || !expect.conditions.trim() || !expect.episodes.length)
        throw Error('Не хватает ожиданий ' + c.id);
      for (const e of expect.episodes) if (!e.statuses.length || e.allowedIds.some(id => !rules.has(id))) {
        throw Error('Некорректная ссылка или оценка ' + c.id);
      }
      if (expect.sanctions?.some(id => !sanctions.has(id))) throw Error('Неизвестные меры ' + c.id);
    }
  }
  if (ids.size < 40) throw Error('Не хватает ситуаций');
}

function mean(items) { return items.length ? +(items.reduce((a,b) => a+b,0) / items.length).toFixed(2) : null; }
function metrics(observations) {
  const sorted = [...observations].sort((a,b) => a-b);
  return {
    count: sorted.length, meanMilliseconds: mean(sorted),
    p95Milliseconds: sorted.length ? sorted[Math.ceil(sorted.length*.95)-1] : null
  };
}

export async function run(analyst, corpus, selected, review) {
  const results = [];
  const times = {normal:[], long:[]};
  for (const c of selected) {
    for (let n = 1; n <= (c.repeat ?? 1); n++) {
      const history = [];
      const turns = [];
      for (const t of c.turns) {
        const eventDate = t.eventDate || dateInText(t.message) || history.at(-1)?.eventDate;
        const {corpus:edition,note,state} = selectRules(eventDate, {current:corpus});
        const start = performance.now();
        let result;
        let issues;
        let elapsed;
        try {
          const sameEdition = history.filter(h => h.revision === edition.revision);
          result = validateResult(await analyst({message:t.message, history:sameEdition, corpus:edition, note, editionState:state, eventDate}), edition);
          elapsed = +(performance.now()-start).toFixed(2);
          issues = evaluate(c.id, t.expect, result, edition);
        } catch {
          elapsed ??= +(performance.now()-start).toFixed(2);
          issues = ['Ошибка анализа или некорректная структура'];
        }
        times[t.message.length >= 800 ? 'long':'normal'].push(elapsed);
        turns.push({pass:issues.length === 0, elapsedMilliseconds:elapsed, revision:edition.revision, issues,
          episodes:result?.episodes?.map(e => ({actor:e.actor,status:e.status,ids:e.sources?.map(s=>s.id)})) ?? [],
          ...(review && result ? {summary:result.summary, explanations:result.episodes.map(e=>e.explanation), questions:result.questions, nextSteps:result.nextSteps} : {})});
        if (!result) break;
        history.push({message:t.message,result, eventDate, revision:edition.revision});
      }
      results.push({id:c.id, repetition:n, pass:turns.length === c.turns.length && turns.every(t=>t.pass), turns});
    }
  }
  return {results, latency:{normal:metrics(times.normal), long:metrics(times.long)}};
}

async function main() {
  const args = process.argv.slice(2);
  let output, filter, includeExplanations = false;
  for (let i=0; i<args.length; i++) {
    if (args[i] === '--report' && args[i+1]) output=args[++i];
    else if (args[i] === '--case' && args[i+1]) filter=args[++i];
    else if (args[i] === '--review') includeExplanations=true;
    else throw Error('Использование: node qa/rules-assistant/run.mjs [--case Q13] [--report local.json] [--review]');
  }
  const corpus = loadCorpus();
  verifyFixtures(corpus);
  const selected = cases.filter(c => !filter || filter === c.id);
  if (!selected.length) throw Error('Случай не найден');
  const { analyzeLite } = await import('../../rules-lite.mjs');
  const {results,latency} = await run(analyzeLite, corpus, selected, includeExplanations);
  const pass = selected.filter(c => results.filter(r => r.id === c.id).every(r => r.pass)).length;
  const report = {engine:'lite', dateUTC:new Date().toISOString(), node:process.version,
    platform:platform(), cpu:cpus()[0]?.model, edition:corpus.edition, revision:corpus.revision,
    cases:selected.length, pass, runs:results.length, turns:results.reduce((n,r)=>n+r.turns.length,0),
    latency, results};
  if (output) await writeFile(output, JSON.stringify(report,null,2)+'\n');
  console.log(`Lite: ${pass}/${selected.length} ситуаций полностью прошли; ${report.runs} прогонов, ${report.turns} ответов.`);
  for (const r of results.filter(r => !r.pass)) console.log(r.id+' №'+r.repetition, r.turns.flatMap(t => t.issues).join(' · '));
  if (pass !== selected.length) process.exitCode=1;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) await main();
