// From the repository root: node qa/rules-assistant/lightweight/check-build.mjs
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
export async function verifyLightIndex(repo=process.cwd()){
  const from=n=>pathToFileURL(path.join(repo,n)).href;
  const {default:data}=await import(from('light-sem-data.mjs'));
  const editions=JSON.parse(execFileSync(process.execPath,['semantic-build.mjs','--entries'],{cwd:repo,encoding:'utf8',maxBuffer:8*1024*1024}));
  if(!data.passageDigests||editions.length!==Object.keys(data.editions).length) throw Error('Пересчитайте лёгкий индекс опубликованных редакций');
  for(const e of editions){
    const groups=data.editions[e.revision];
    if(!groups || data.passageDigests[e.revision]!==e.passagesDigest) throw Error('Лёгкий индекс расходится с исходными фрагментами редакции '+e.revision);
    if(Object.values(groups).flat().length!==e.rows.length || e.rows.some(r=>!Object.hasOwn(groups,r.number))) throw Error('Неполная карта пунктов '+e.revision);
  }
  const current=JSON.parse(fs.readFileSync(path.join(repo,'docs/rules/ai/corpus.json'),'utf8'));
  const {defaultLightRevision,lightCandidates}=await import(from('light-russian.mjs'));
  if(defaultLightRevision!==current.revision || lightCandidates('где мой дом','0'.repeat(64)).length) throw Error('Нарушена привязка к SHA редакции');
}
if(process.argv[1]===fileURLToPath(import.meta.url)) verifyLightIndex(process.argv[2]||process.cwd()).catch(e=>{console.error(e.message);process.exitCode=1;});
