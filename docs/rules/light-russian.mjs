// Read-only retrieval signals. No judgement, sanctions or source text is derived
// from the static semantic similarities, including when a phrase ranks first.
import morphology from './light-morph.mjs?v=9bb0666213f5';
import data from './light-sem-data.mjs?v=9bb0666213f5';

const endings=morphology.p.map(forms => new Set(forms.split('|')));
const roots=new Map();
for (const [root,p,ending,tag] of morphology.r) {
  const normal=ending[0]==='#'?ending.slice(1):root+ending;
  const list=roots.get(root) ?? [];
  list.push({set:endings[p],normal,pos:morphology.tags[tag]});
  roots.set(root,list);
}
export const defaultLightRevision=Object.keys(data.editions)[0];
const fold = s => String(s).normalize('NFKC').toLocaleLowerCase('ru').replaceAll('ё','е').replace(/[\u200b-\u200d\ufeff]/gu,'');
const normalizedWords = text => fold(text).match(/[а-яa-z0-9]+/gu) || [];
const suffixes=new Map(morphology.f.map(([suffix,n,append,pos])=>[suffix,{n,append,pos}]));
export function morphologyOf(surface) {
  const word=fold(surface);
  const candidates=[];
  if(word.length<=64) {
    for(let cut=word.length;cut>0;cut--){
      const list=roots.get(word.slice(0,cut));
      if(!list)continue;
      for(const entry of list)if(entry.set.has(word.slice(cut))&&!candidates.some(c=>c.lemma===entry.normal)){
        candidates.push({lemma:entry.normal,pos:entry.pos});
      }
    }
  }
  const fixed=morphology.a?.[word];
  let guess=null;
  if(!candidates.length && word.length>=5 && /^[а-я]+$/u.test(word)){
    for(let k=Math.min(7,word.length);k>=3;k--){
      const f=suffixes.get(word.slice(-k));
      if(f && word.length-f.n>=3){guess={lemma:word.slice(0,word.length-f.n)+f.append,pos:f.pos};break;}
    }
  }
  const first=candidates.find(e=>e.lemma===fixed)||candidates.find(e=>e.lemma===word)||candidates[0]||guess||{lemma:word,pos:null};
  const result={word,lemma:first.lemma,source:candidates.length?'dictionary':guess?'analogy':'surface',pos:first.pos,alternates:candidates.filter(x=>x.lemma!==first.lemma).map(x=>x.lemma)};
  return result;
}
export function lemmas(text) {return normalizedWords(text).map(w=>morphologyOf(w).lemma);}

function bytes(text) {
  if (typeof Uint8Array.fromBase64==='function') return Uint8Array.fromBase64(text);
  const binary=atob(text);
  const result=new Uint8Array(binary.length);
  for(let i=0;i<result.length;i++) result[i]=binary.charCodeAt(i);
  return result;
}
const signed = text => new Int8Array(bytes(text).buffer);
function sixBit(encoded){
  const packed=bytes(encoded);
  const out=new Int8Array(packed.length/3*4);
  for(let i=0,j=0;i<packed.length;i+=3,j+=4){
    const a=packed[i],b=packed[i+1],c=packed[i+2];
    out[j]=(a&63)-31;out[j+1]=((a>>6)|((b&15)<<2))-31;
    out[j+2]=((b>>4)|((c&3)<<4))-31;out[j+3]=(c>>2)-31;
  }
  return out;
}
let tables;
function initialize(){
  if(tables)return tables;
  const tokens=new Map();
  let previous='',max=0,id=0;
  for(const entry of data.tokens.split('\n')){
    const t=previous.slice(0,entry.charCodeAt(0)-65)+entry.slice(1);
    tokens.set(t,id++);max=Math.max(max,t.length);previous=t;
  }
  const words=data.lexical.map(row=>new Set(row.split(' ')));
  const idf=new Map();
  for(const row of words)for(const t of row)idf.set(t,(idf.get(t)||0)+1);
  for(const [t,count] of idf)idf.set(t,Math.log(1+(words.length-count+0.5)/(count+0.5)));
  tables={tokens,max,log:signed(data.scores),vectors:sixBit(data.tokenRows),docs:signed(data.docs),stops:new Set(data.stops.split(' ')),words,idf};
  return tables;
}
function pieces(term,index,memo){
  if(memo.has(term))return memo.get(term);
  const word='▁'+term.slice(0,64);
  const best=new Float32Array(word.length+1).fill(-1e8),from=new Int16Array(word.length+1),id=new Int32Array(word.length+1);
  best[0]=0;
  for(let i=0;i<word.length;i++){
    for(let j=i+1;j<=Math.min(word.length,i+index.max);j++){
      const k=index.tokens.get(word.slice(i,j));
      if(k===undefined) continue;
      const next=best[i]+index.log[k];
      if(next>best[j]){best[j]=next;from[j]=i;id[j]=k;}
    }
    if(best[i]-160>best[i+1]){best[i+1]=best[i]-160;from[i+1]=i;id[i+1]=-1;}
  }
  const result=[];
  for(let p=word.length;p>0;p=from[p])if(id[p]>=0)result.push(id[p]);
  memo.set(term,result);
  return result;
}
function encode(parsed,index){
  const q=new Float32Array(data.d),memo=new Map();
  const add=(word,weight)=>{
    for(const token of pieces(word,index,memo)){
      const start=token*data.d;
      for(let j=0;j<data.d;j++)q[j]+=index.vectors[start+j]*data.scale[j]*weight;
    }
  };
  for(const atom of parsed){add(atom.word,1);if(atom.lemma!==atom.word)add(atom.lemma,0.35);}
  const norm=Math.hypot(...q);
  if(norm)for(let j=0;j<data.d;j++)q[j]/=norm;
  return q;
}
export function lightCandidates(text,revision=defaultLightRevision,limit=8){
  const groups=data.editions[revision];
  if(!groups||typeof text!=='string'||!text.trim()||text.length>4096)return [];
  const index=initialize();
  const raw=normalizedWords(text).map(morphologyOf);
  const parsed=raw.filter(x=>x.word.length>1&&!index.stops.has(x.word)&&!index.stops.has(x.lemma));
  if(!parsed.length)return [];
  const terms=[...new Set(parsed.map(x=>x.lemma))];
  const q=encode(parsed,index);
  const combined=new Float32Array(index.words.length),denseOnly=new Float32Array(index.words.length),matched=new Uint8Array(index.words.length);
  for(let i=0;i<combined.length;i++){
    let dot=0,sq=0;
    for(let j=0;j<data.d;j++){const val=index.docs[i*data.d+j];dot+=val*q[j];sq+=val*val;}
    const dense=sq?dot/Math.sqrt(sq):0;
    const overlap=terms.filter(t=>index.words[i].has(t));
    const lex=overlap.reduce((sum,k)=>sum+Math.min(5.5,index.idf.get(k)??0),0);
    combined[i]=dense*4+lex/Math.sqrt(1+index.words[i].size*0.025);
    denseOnly[i]=dense;matched[i]=overlap.length;
  }
  const result=[];
  for(const [number,ids] of Object.entries(groups)){
    let best=ids[0];
    for(const i of ids)if(combined[i]>combined[best])best=i;
    result.push({number,score:combined[best],similarity:denseOnly[best],shared:matched[best]});
  }
  return result.sort((a,b)=>b.score-a.score).slice(0,Math.max(1,Math.min(limit,40)));
}

// Calibrated supporting score used in the paired evaluation. No bonus by itself
// supplies an actor, a fact, a policy exception or a violation.
export function lightBonus(row, zeroBasedRank) {
  if (!row || !Number.isInteger(zeroBasedRank) || zeroBasedRank<0) return 0;
  return (row.shared ? 11 : 5) / (1+0.4*zeroBasedRank);
}
