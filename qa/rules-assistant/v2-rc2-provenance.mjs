import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
const sha=b=>createHash('sha256').update(b).digest('hex');
const read=p=>JSON.parse(readFileSync(p));
const key=r=>r.id+':'+r.turn;

export function loadEvidence(lab, previous) {
 const original=read(join(lab,'v2-gold-qualification-smart.json'));
 const originalBytes=readFileSync(join(lab,'v2-gold-qualification-smart-captures.json.gz'));
 if (sha(originalBytes)!==original.captureSHA256) throw Error('Original capture receipt mismatch');
 const old=JSON.parse(gunzipSync(originalBytes));
 const rows=new Map(old.map(r=>[key(r),r]));
 const originByKey=new Map(old.map(r=>[key(r),original.bundle]));
 if(!previous)return {original,rows,originByKey,baseline:original.bundle,baselineGraph:original.deploymentAndNetwork.servedModuleHashes,receipts:{[original.bundle]:original.captureSHA256}};
 const proof=read(join(previous,'report.json')), meta=read(join(previous,'browser-receipt.json'));
 const captured=readFileSync(join(previous,'real-captures.json.gz'));
 const traces=JSON.parse(gunzipSync(readFileSync(join(previous,'complete-fingerprints.json.gz'))));
 if(proof.baselineBundle!==original.bundle||proof.rc1ReferenceSHA256!==original.captureSHA256||proof.rawCaptureSHA256!==sha(captured)||meta.captureSHA256!==proof.rawCaptureSHA256||meta.bundle!==proof.candidateBundle||meta.changedDuringMeasurement.length||meta.blockedRequestsDuringAnalysis.length||traces.after.bundle!==meta.bundle||traces.before.bundle!==original.bundle)throw Error('Intermediate evidence provenance mismatch');
 const fresh=new Map(JSON.parse(gunzipSync(captured)).map(r=>[key(r),r]));
 // Each inherited row must still have the identical fast evidence, model input, prompts and possible returns.
 // Any altered predecessor causes its complete dialog to have been recaptured in the intermediate release.
 const layers=['fast','onRealHistory','job','promptTraces','candidateReturns','sampledFullMerger','historyOK'];
 for(const [i,b] of traces.before.rows.entries()){
  const n=traces.after.rows[i],k=key(b);if(key(n)!==k||!rows.has(k))throw Error('Intermediate case mismatch');
  if(fresh.has(k)){const real=fresh.get(k);if(real.error||real.modelFailure||real.engine!=='local'||!real.result)throw Error('Historical model result could not be inherited');rows.set(k,real);originByKey.set(k,meta.bundle);}
  else if(proof.equivalence.changedDependencies.length||layers.some(f=>b[f]!==n[f])||traces.before.rows.some((r,j)=>r.id===b.id&&layers.some(f=>r[f]!==traces.after.rows[j][f])))throw Error('Intermediate comparison needs additional real evidence');
 }
 if(originByKey.size!==219 || [...originByKey.values()].filter(b=>b===meta.bundle).length!==proof.modeSampleOrigin.freshTurnsFromOriginalCohort)throw Error('Intermediate counts inconsistent');
 return {original,rows,originByKey,baseline:meta.bundle,baselineGraph:meta.servedModuleHashes,receipts:{[original.bundle]:original.captureSHA256,[meta.bundle]:meta.captureSHA256}};
}
