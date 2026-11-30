"""Build the compact public-codebook search tables. Supplies a browser runtime only.
Full Russian morphological dictionary and POTION weights are build-time inputs.
Pymorphy3 2.0.6 (MIT), pymorphy3-dicts-ru 2.4.417150.4580142 (data CC BY-SA 3.0).
POTION multilingual 128M MIT rev 73908c3438cf03b6a01bcb9611d62b23d0726f08.
"""
import argparse,base64,collections,functools,hashlib,json,os,re,struct,subprocess,sys,time
from pathlib import Path
import numpy as np
import pymorphy3

HERE=Path(__file__).resolve().parent
ap=argparse.ArgumentParser()
ap.add_argument('--repo',required=True,type=Path)
ap.add_argument('--model-dir',type=Path,default=HERE/'model')
ap.add_argument('--output',type=Path,default=HERE)
args=ap.parse_args()
N=20
import importlib.metadata
if importlib.metadata.version('pymorphy3')!='2.0.6' or importlib.metadata.version('pymorphy3-dicts-ru')!='2.4.417150.4580142':
    raise RuntimeError('Install the versions in light-requirements.txt')
morph=pymorphy3.MorphAnalyzer()

def norm(w): return w.lower().replace('ё','е')
def words(s): return re.findall('[а-яёa-z0-9]+',norm(s))
def digest(p):
    with p.open('rb') as f: return hashlib.file_digest(f,'sha256').hexdigest()
def b64(x): return base64.b64encode(x.tobytes(order='C')).decode()
def write(name,data):
    mapped={'light-morph.json':'light-morph.mjs','light-sem.json':'light-sem-data.mjs'}
    file=args.output/mapped[name]; tmp=file.with_suffix('.tmp')
    if name=='light-morph.json':
        header=('/*! OpenCorpora (opencorpora.org), dictionary 0.92 rev 417150 via pymorphy3-dicts-ru 2.4.417150.4580142. '
                'Reduced and transformed inflection tables. CC BY-SA 3.0: https://creativecommons.org/licenses/by-sa/3.0/ */\n')
    else:
        header=('/*! Russian/domain projection of minishlab/potion-multilingual-128M, original model under MIT. '
                'https://huggingface.co/minishlab/potion-multilingual-128M . Lexical forms use OpenCorpora (CC BY-SA 3.0).\n'
                + (HERE/'licenses/MODEL2VEC-MIT.txt').read_text().strip()+'\n*/\n')
    tmp.write_text(header+'export default '+json.dumps(data,ensure_ascii=False,separators=(',',':'))+';\n')
    tmp.replace(file)

pins={'model.safetensors':'14b5eb39cb4ce5666da8ad1f3dc6be4346e9b2d601c073302fa0a31bf7943397',
      'tokenizer.json':'19f1909063da3cfe3bd83a782381f040dccea475f4816de11116444a73e1b6a1'}
for name,expected in pins.items():
    if digest(args.model_dir/name)!=expected:raise RuntimeError('Asset integrity check failed: '+name)
entries=json.loads(subprocess.check_output(['node','semantic-build.mjs','--entries'],cwd=args.repo))
corpus=json.loads((args.repo/'docs/rules/ai/corpus.json').read_text())
current=entries[0]
# Descriptions and subtitles are trusted retrieval inputs. No head or hold-out
# acceptance text is used to fit either language table or semantic projection.
passages=list(dict.fromkeys(row['text'] for e in entries for row in e['rows']))
titles={r['number']:r['title'] for r in corpus['rules']}
surfaces=collections.Counter(w for txt in passages for w in words(txt))
for r in corpus['rules']:
    surfaces.update(words(r['text']))
raw=json.loads((args.model_dir/'tokenizer.json').read_text())['model']['vocab']
allowed_ascii={w for w in surfaces if re.fullmatch('[a-z0-9]+',w)}
# Russian vocabulary and only in-domain latin pieces. This subset preserves
# complete decomposition of Russian words, plus English command names in rules.
selected={t:i for i,(t,_) in enumerate(raw)
          if re.fullmatch('[▁а-яё]+',t) or (t.removeprefix('▁') in allowed_ascii and len(t)<=30)
          or re.fullmatch('[▁]?[a-z0-9]',t)}
# Viterbi uses natural log scores. Quantize once here and use the exact same
# scores when encoding every passage at build time.
tokens=sorted(selected)
ids=np.array([selected[t] for t in tokens],dtype=np.int32)
scores=np.array(np.clip(np.round(np.array([raw[i][1] for i in ids])*8),-127,0),dtype=np.int8)
idx={t:i for i,t in enumerate(tokens)}
longest=max(len(t) for t in tokens)
@functools.lru_cache(maxsize=80000)
def pieces(word):
    word='▁'+word[:64]; size=len(word)
    best=[-1e20]*(size+1); best[0]=0; back=[None]*(size+1)
    for i in range(size):
        if best[i]<-1e10:continue
        for j in range(i+1,min(size,i+longest)+1):
            k=idx.get(word[i:j])
            if k is not None and best[i]+int(scores[k])>best[j]:
                best[j]=best[i]+int(scores[k]);back[j]=(i,k)
        if best[i]-160>best[i+1]:
            best[i+1]=best[i]-160;back[i+1]=(i,-1)
    out=[]; pos=size
    while pos:
        i,k=back[pos]
        if k>=0:out.append(k)
        pos=i
    return tuple(reversed(out))
@functools.lru_cache(maxsize=40000)
def parse(w):
    ps=morph.parse(w)
    # Names can also be common nouns. The highest dictionary probability wins.
    return ps[0]
def lemma(w):
    return norm(parse(w).normal_form) if re.fullmatch('[а-я]+',w) else w
stop=set(words('а без бы был была были в во вот вы где да даже для до его ее если еще же за затем и из или им их к как каков кто лишь ли мне мною может мой может мы на над нам наш не него нет ни но ну о об один он она оно они от по под после при про с само сам со только тот тут ты у уже что чтобы это этот я являться быть который игрок участник человек возможный можно ваш моя мне меня мой'))
stoplem={lemma(w) for w in stop}
@functools.lru_cache(maxsize=20000)
def filtered(txt):
    return tuple(w for w in words(txt) if len(w)>1 and w not in stop and lemma(w) not in stoplem)

# Russian morphology: serialize reusable inflection classes and stems, not a
# five-million-word surface map. Only domain lemmas and common known dictionary
# headwords are included. Unknown proper names, slang and negation survive.
baselem={lemma(w) for w in surfaces if len(w)>1}
# Add common whole-word headwords represented by the upstream general-purpose
# language model. Only corpus-independent frequency order is used for expansion.
for t,idx0 in sorted(selected.items(),key=lambda v:-raw[v[1]][1]):
    if not t.startswith('▁') or not re.fullmatch('▁[а-яё]{3,}',t): continue
    w=norm(t[1:]); p=parse(w)
    if p.is_known and p.normal_form==w: baselem.add(w)
    if len(baselem)>=11000:break
paradigms=[]; inv={}; roots=[]; tags={}; lemmaPerForm={}; ambiguous=set(); transfers=collections.defaultdict(collections.Counter)
for l in sorted(baselem):
    if not re.fullmatch('[а-я]+',l):continue
    opts=[p for p in morph.parse(l) if norm(p.normal_form)==l and p.is_known]
    if not opts:continue
    p=opts[0]
    if p.tag.POS not in ('NOUN','ADJF','ADJS','INFN','VERB','NPRO','PRED','NUMR','ADVB','PRTF'):continue
    if p.tag.POS=='NOUN' and ('Surn' in p.tag or 'Patr' in p.tag):continue
    forms=sorted({norm(f.word) for f in p.lexeme if f.tag.POS not in ('PRTF','PRTS') or p.tag.POS=='PRTF'}|{l})
    # Group high-suppletion forms by first letter. This keeps prefixes for
    # irregular verbs like идти/шёл in the same lookup as regular verbs.
    for form in forms:
        if form in lemmaPerForm and lemmaPerForm[form]!=l: ambiguous.add(form)
        else: lemmaPerForm[form]=l
        # Conservative suffix analogy only for unknown alphabetic surfaces.
        # Learn which deletion, lemma ending and POS a productive suffix predicts.
        prefix=os.path.commonprefix([form,l])
        delete=len(form)-len(prefix)
        if len(prefix)>=3 and delete<=6 and len(l)-len(prefix)<=5 and len(form)>=5:
            key=(delete,l[len(prefix):],p.tag.POS)
            for size in range(3,min(7,len(form))+1):
                transfers[form[-size:]][key]+=1
    byfirst=collections.defaultdict(list)
    for f in forms: byfirst[f[:1]].append(f)
    for group in byfirst.values():
        root=os.path.commonprefix(group)
        ends=tuple(sorted({f[len(root):] for f in group}))
        if ends not in inv: inv[ends]=len(paradigms);paradigms.append('|'.join(ends))
        normal=l[len(root):] if l.startswith(root) else '#'+l
        roots.append([root,inv[ends],normal,p.tag.POS])
tags={t:i for i,t in enumerate(sorted({r[3] for r in roots}))}
affixes=[]
for suffix,freq in transfers.items():
    key,votes=freq.most_common(1)[0]
    total=sum(freq.values())
    if votes>=8 and votes/total>=.90:
        affixes.append((suffix,*key,votes))
affixes=sorted(affixes,key=lambda a:(-a[-1],-len(a[0]),a[0]))[:1400]
morphdata={'f':[[suffix,n,ending,pos] for suffix,n,ending,pos,votes in affixes],'license':'CC BY-SA 3.0, OpenCorpora, pymorphy3-dicts-ru 2.4.417150.4580142, selected/derived domain paradigms',
 'tags':sorted(tags),'a':{f:lemma(f) for f in sorted(ambiguous)},'p':paradigms,'r':[[r,k,n,tags[t]]for r,k,n,t in roots]}
write('light-morph.json',morphdata)

with (args.model_dir/'model.safetensors').open('rb') as f:
    size=struct.unpack('<Q',f.read(8))[0];meta=json.loads(f.read(size));shape=meta['embeddings']['shape']
emb=np.memmap(args.model_dir/'model.safetensors',offset=size+8,dtype='<f4',shape=tuple(shape))
V=np.asarray(emb[ids],dtype=np.float32)
# Calculate a sentence vector from actual frozen general-language weights.
# Repeating dictionary lemmas lightly reduces variation from case/past tense.
def sent(txt):
    ts=filtered(txt) or tuple(words(txt))
    chunks=[]
    for w in ts:
        current=pieces(w); lem=lemma(w)
        if current:chunks.append(np.sum(V[list(current)],axis=0))
        if w!=lem and pieces(lem):chunks.append(.35*np.sum(V[list(pieces(lem))],axis=0))
    return np.sum(chunks,axis=0) if chunks else np.zeros(V.shape[1],dtype=np.float32)
D=np.stack([sent(s) for s in passages])
D=D/(np.linalg.norm(D,axis=1,keepdims=True)+1e-7)
# Project on official-codebook variance using a deterministic eigendecomposition.
# No model training, device runtime, or inference service needed by the reader.
cov=(D-D.mean(0)).T@(D-D.mean(0))
_,eig=np.linalg.eigh(cov)
axes=eig[:,-N:][:,::-1]
for j in range(N):
    if axes[np.argmax(np.abs(axes[:,j])),j]<0: axes[:,j]*=-1
proj=V@axes
scale=np.maximum(np.percentile(np.abs(proj),99.95,axis=0).astype(np.float32)/30,1e-8)
packed=np.round(np.clip(proj/scale,-31,31)).astype(np.int8)
V=packed.astype(np.float32)*scale
# Passage vectors calculated with the shipped quantized token rows.
D=np.stack([sent(s) for s in passages])
D=D/(np.linalg.norm(D,axis=1,keepdims=True)+1e-7)
docs=np.round(np.clip(D,-1,1)*127).astype(np.int8)
which={s:i for i,s in enumerate(passages)}
# WordPiece lexical spellings use prefix compression, Cyrillic tokens repeat
# long roots. No tokenizer library or wasm is shipped.
front=[];prev=''
for t in tokens:
    shared=len(os.path.commonprefix([prev,t]))
    front.append(chr(65+shared)+t[shared:]);prev=t
bm=[]
for s in passages:
    bm.append(' '.join(dict.fromkeys(lemma(w) for w in filtered(s))))
revs={}
for e in entries:
    groups=collections.defaultdict(list)
    for row in e['rows']:groups[row['number']].append(which[row['text']])
    revs[e['revision']]=groups
six=(packed.astype(np.int16).reshape(-1,4)+31)
bits=np.stack((six[:,0]|((six[:,1]&3)<<6),(six[:,1]>>2)|((six[:,2]&15)<<4),(six[:,2]>>4)|(six[:,3]<<2)),axis=1).astype(np.uint8)
data={'v':1,'d':N,'tokens':'\n'.join(front),'scores':b64(scores),'scale':scale.tolist(),'tokenRows':b64(bits),'docs':b64(docs),
      'lexical':bm,'editions':revs,'passageDigests':{e['revision']:e['passagesDigest'] for e in entries},'titles':titles,'stops':' '.join(sorted(stoplem|stop)),
      'model':'minishlab/potion-multilingual-128M@73908c3438cf03b6a01bcb9611d62b23d0726f08 (MIT); Russian subset projected to codebook, int8'}
write('light-sem.json',data)
print('tokens',len(tokens),'dimension',N,'passages',len(passages),'morph',len(roots),len(paradigms),'bytes',[(p.name,p.stat().st_size) for p in args.output.glob('light-*.mjs')])
