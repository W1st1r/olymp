// Index the selected edition only. Evidence from one edition never enters another index.
import {readFrame,surface} from './rules-language.mjs?v=26acd2a61b33';
import {lightBonus,lightCandidates} from './light-russian.mjs?v=26acd2a61b33';
import {socialTerms} from './rules-social.mjs?v=26acd2a61b33';
import {worldTerms} from './rules-world.mjs?v=26acd2a61b33';

export const normalize = value => value.normalize('NFKC').toLocaleLowerCase('ru').replaceAll('ё', 'е');
const stop = new Set(('а бы был была было были в во вот вы где да даже для до его ее ей или им их как какая какой мне меня ли мой мы на нам наш не ни но о об он она они от по под при про сам с со так там то того тоже только тут ты у уже что чтобы это этот я игрок игрока игроки правило правила пункт есть если это можно нарушение нарушил ситуация').split(' '));
const stem = word => word.length < 5 ? word : word.replace(/(?:иями|ями|ами|ого|его|ому|ему|иях|ах|ях|ов|ев|ей|ые|ие|ый|ий|ой|ая|яя|ую|юю|ою|ом|ем|ам|ям|ах|ях|а|я|ы|и|у|ю|е|о)$/u, '');
function tokens(s) {
 return [...new Set((normalize(s).match(/[\p{L}\p{N}]+/gu) || []).filter(w => w.length > 1 && !stop.has(w)).map(stem))];
}
function grams(word) {
 const padded = '^' + word + '$';
 return new Set(Array.from({length:padded.length-2}, (_,i) => padded.slice(i,i+3)));
}
const cache = new WeakMap();
function getIndex(corpus) {
 if (cache.has(corpus)) return cache.get(corpus);
 const freq = new Map();
 const index = corpus.rules.map(rule => {
  const title = tokens(rule.title);
  const lead = tokens(rule.text.split('\n')[0]);
  const body = new Set(tokens(rule.text));
  for (const w of body) freq.set(w,(freq.get(w) || 0)+1);
  return {rule, title, lead:new Set(lead), body, titleGrams:title.filter(w=>w.length>=4).map(grams)};
 });
 const value = {index,freq}; cache.set(corpus,value); return value;
}
const terms = new Map(Object.entries({...socialTerms,...worldTerms}).map(([number,pattern]) =>
 [number, new RegExp(pattern instanceof RegExp ? pattern.source : pattern,'giu')]));
const synonyms = [
 [/кил[л]?аур|аимбот|флайхак|killaura|(?<![а-я])чит(?:ы|ер|ил|ами)?(?![а-я])/u,'читы автоматическая атака'],
 [/икср[эе]й|xray|x-ray/iu,'скрытая игровая информация'],
 [/дюп|задюп/u,'дублирование предметов денег'],
 [/гриф/u,'повреждение присвоение имущества'],
 [/скам|кинул на|развел на/u,'мошенничество сделка'],
 [/тп[ах]?|тэпэ|тпш/u,'телепортация'],
 [/апел[л]?яц|обжал/u,'апелляция обращение'],
 [/рофл|подкол/u,'шутка оскорбление'],
 [/крашн|залагал/u,'техническая неисправность'],
 [/(?<![а-я])осад|осажд|штурм крепост/u,'клановые войны осады'],
];
const concepts = [
 ['2.1',/оскорб|обозва|обзыва|унижа|унизи|обидн.{0,16}прозвищ|ты (?:тупица|урод|идиот|ничтожество)|назвал.{0,22}(?:дурак|дурац|идиот)|ругал.{0,16}(?:смерть|себя)/u],
 ['2.2',/фл+у+д|спам|одинаков.{0,15}(?:сообщени|объявлени)/u],
 ['2.6',/(?:домашн.{0,5}адрес|телефон|личн.{0,6}данны)/u],
 ['3.2',/счетчик.{0,10}fps|fps.{0,10}счетчик|миникарт|(?:противни|игрок|руд).{0,14}за стен|подсвет.{0,10}руд/u],
 ['3.1',/(?<![а-я])чит(?:ер|ы|ами|ом)?(?![а-я])|киллаур|сторонн.{0,10}мод/u],
 ['4.1',/чуж.{0,10}(?:сундук|домик|дом|контейнер)|(?:взял|стащил|забрал|утащил|вломил).{0,45}(?:вещ|слит|бочк|доск|сундук|ларец)/u],
 ['4.5',/(?:сделк|продавец|обмен|покупател|цену).*(?:обман|скам|дорого|подмен)/u],
 ['5.4',/(?:убил|ударил|атаковал|толкнул|убивал).{0,36}(?:возле|около|базы|мирн|за ворот)|(?:возле|вне|рядом с).{1,24}(?:баз|ворот).{0,22}(?:ударил|убил)/u],
 ['8.6',/(?:прекрат|останов|действ|срок|снимает|снимут).{0,30}(?:ограничение|санкци|за обращение)|прибавят срок/u],
 ['8.2',/(?:сведени|нужн|прилож|обратиться|обжалова).{0,25}(?:жалоб|обращен|апелляци)|нет номера дела/u],
 ['9.10',/на арене.{0,55}добровольно|добровольно.{0,25}арен/u]
];
export function searchRules(text, corpus, {frame=readFrame(text),semantic=[],ignoreLight=false}={}) {
 const lower=surface(text);
 const denseRanks=new Map(semantic.slice(0,12).map((row,i)=>[row.number,i]));
 // Background exclusions (e.g. “без угроз”) should not outweigh the reported act.
 const query=lower.replace(/(?:никаких |без )(?:реальных )?(?:угроз|осад|сделок|признаков читов|рекламы|подделок)(?: не было)?/gu,' ');
 const focus=[...query.matchAll(/(?:это |считается |это уже )([^?!.]{2,36})[?]/gu)].at(-1)?.[1] || '';

 const lightSupport=new Map((ignoreLight?[]:lightCandidates(query,corpus.revision,40)).map((match,i)=>[match.number,lightBonus(match,i)]));
 const {index,freq}=getIndex(corpus);
 const overlay=/счетчик.{0,8}fps|миникарт|поверхност.{0,15}карт/.test(query);
 const words=tokens(query+' '+synonyms.filter(([p,term])=>p.test(query)&&!(overlay&&term.startsWith('читы'))).map(([,v])=>v).join(' '));
 const queryGrams=words.filter(w=>w.length>=5).map(grams);
 const explicit = new Set([...lower.matchAll(/(?:^|[^\d.])(\d{1,2}\.\d{1,2})(?![\d.])/gu)].map(m=>m[1]));
 return index.map(row=>{
  const {rule,title,lead,body}=row;
  let lexical=0;
  for (const w of words) {
   const idf=Math.log(1+index.length/(1+(freq.get(w)||0)));
   if(title.includes(w)) lexical+=3.6*idf;
   else if(lead.has(w)) lexical+=1.6*idf;
   else if(body.has(w)) lexical+=0.32*idf;
  }
  let fuzzy=0;
  for (const a of row.titleGrams) for(const b of queryGrams) {
   let n=0; for(const g of b) if(a.has(g)) n++;
   const overlap=2*n/(a.size+b.size);
   if(overlap>=0.61) fuzzy=Math.max(fuzzy,overlap*3);
  }
  const termsRe=terms.get(rule.number);
  const hits=termsRe?[...new Set([...query.matchAll(termsRe)].map(m=>m[0]))].length:0;
  const concept=concepts.find(([n])=>n===rule.number)?.[1];
  const topic=concept?.test(query) && !(overlay&&rule.number==='3.1') ? 13 : 0;
  const focusHit=focus&&termsRe&&[...focus.matchAll(termsRe)].length?9:0;
  const framed=frame.codes.includes(rule.number);
  const denseRank=denseRanks.get(rule.number);
  // Dense rank and structural intent support recall. Neither is a verdict.
  const retrieval=(lightSupport.get(rule.number) || 0)+(denseRank===undefined?0:12/(1+denseRank*0.35))+(framed?20:0)+(frame.procedure?.includes(rule.number)||frame.world?.includes(rule.number)?22:0);
  return {rule,hits:hits+(topic||framed?1:0),denseRank,framed,explicit:explicit.has(rule.number),score:retrieval+lexical+fuzzy+topic+focusHit+(hits ? 9+Math.min(hits,4)*2 : 0)+(explicit.has(rule.number)?65:0)};
 }).sort((a,b)=>b.score-a.score || a.rule.number.localeCompare(b.rule.number,'ru',{numeric:true}));
}
