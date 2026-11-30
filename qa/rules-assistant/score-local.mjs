// The browser harness records the actual engine used. Archive ambiguity is
// deliberately handled by authoritative date logic before optional generation.
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { loadCorpus } from '../../service/corpus.mjs';
import { selectRules } from '../../service/archive.mjs';
import { dateInText } from '../../rules-engine.js';
import { cases } from './cases.mjs';
import { holdoutCases } from './holdout.mjs';
import { evaluate } from './check.mjs';

const path = process.argv[2];
if (!path) throw Error('Укажите JSON-файл с захваченными результатами локальной генерации');
const bytes = await readFile(path);
const rows = JSON.parse((path.endsWith('.gz') ? gunzipSync(bytes) : bytes).toString('utf8'));
if (!Array.isArray(rows) || !rows.length) throw Error('Нет фактических ответов');
const current = loadCorpus();
const targets = [...cases,...holdoutCases];
const scored = rows.map(row=>{
  const turn = targets.find(c=>c.id===row.id)?.turns[(row.turn ?? 1)-1];
  if (!turn) throw Error('Неизвестный тест ' + row.id);
  const {corpus,state} = selectRules(turn.eventDate || dateInText(turn.message),{current});
  const identity = {id:row.id, repetition:row.repetition ?? 1, turn:row.turn ?? 1, engine:row.engine, elapsedMs:row.elapsedMs ?? null};
  const archiveGuard = state === 'ambiguous' || state === 'unavailable';
  const noSource = turn.expect.episodes.every(e=>e.statuses.includes('no_rule')) &&
    row.result?.episodes?.length && row.result.episodes.every(e=>e.status==='no_rule' && !e.sources.length);
  if (row.engine === 'lite' && (archiveGuard || noSource)) {
    const issues = row.result && row.revision === corpus.revision ?
      evaluate(row.id,turn.expect,row.result,corpus) : ['Нет проверяемого архивного ответа'];
    return {...identity, pass:issues.length ? false : null, reason:archiveGuard?'До генерации сработала проверка применимой редакции':'В корпусе нет применимого запрета для цитирования', issues};
  }
  const issues = row.engine === 'local' && row.result && row.revision === corpus.revision ?
    evaluate(row.id,turn.expect,row.result,corpus) : ['Нет подтверждённого ответа локальной модели с нужной редакцией'];
  return {...identity,pass:issues.length===0,issues};
});
console.log(JSON.stringify(scored,null,2));
if (scored.some(row=>row.pass===false)) process.exitCode=1;
