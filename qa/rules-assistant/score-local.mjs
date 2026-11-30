// The browser harness records the actual engine used. Archive ambiguity is
// deliberately handled by authoritative date logic before optional generation.
import { readFile } from 'node:fs/promises';
import { loadCorpus } from '../../service/corpus.mjs';
import { selectRules } from '../../service/archive.mjs';
import { dateInText } from '../../rules-engine.js';
import { cases } from './cases.mjs';
import { evaluate } from './check.mjs';

const path = process.argv[2];
if (!path) throw Error('Укажите JSON-файл с захваченными результатами локальной генерации');
const rows = JSON.parse(await readFile(path,'utf8'));
if (!Array.isArray(rows) || !rows.length) throw Error('Нет фактических ответов');
const current = loadCorpus();
const scored = rows.map(row=>{
  const turn = cases.find(c=>c.id===row.id)?.turns[(row.turn ?? 1)-1];
  if (!turn) throw Error('Неизвестный тест ' + row.id);
  const {corpus,state} = selectRules(turn.eventDate || dateInText(turn.message),{current});
  const identity = {id:row.id, repetition:row.repetition ?? 1, turn:row.turn ?? 1, engine:row.engine, elapsedMs:row.elapsedMs ?? null};
  if (row.engine === 'lite' && (state === 'ambiguous' || state === 'unavailable')) {
    const issues = row.result && row.revision === corpus.revision ?
      evaluate(row.id,turn.expect,row.result,corpus) : ['Нет проверяемого архивного ответа'];
    return {...identity, pass:issues.length ? false : null, reason:'До генерации сработала проверка применимой редакции', issues};
  }
  const issues = row.engine === 'local' && row.result && row.revision === corpus.revision ?
    evaluate(row.id,turn.expect,row.result,corpus) : ['Нет подтверждённого ответа локальной модели с нужной редакцией'];
  return {...identity,pass:issues.length===0,issues};
});
console.log(JSON.stringify(scored,null,2));
if (scored.some(row=>row.pass===false)) process.exitCode=1;
