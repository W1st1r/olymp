import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {loadCorpus} from '../../service/corpus.mjs';
import {analyzeLite} from '../../rules-lite.mjs';
const corpus=loadCorpus();
const probes=JSON.parse(readFileSync(new URL('./v2-speech-contrasts.json',import.meta.url)));

test('speech reports preserve the speaker, object and the status of an address',()=>{
 for(const [message,number,status,type] of probes){
  const {episodes}=analyzeLite({message,corpus});
  const match=episodes.find(ep=>ep.sources[0]?.number===number&&ep.status===status);
  assert.ok(match,message);
  if(type==='family')assert.match(match.explanation,/мать|матери|мам|семь|близк|родител|родств|отц/u,message);
  if(type==='speaker-family')assert.doesNotMatch(match.explanation,/оскорбил (?:мать|близких|родител)/iu,message);
 }
});
