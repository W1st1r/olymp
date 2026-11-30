import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {render,titles} from './view.mjs';
import {writeCurrentCorpus} from './service/corpus.mjs';
import {verifyLightIndex} from './qa/rules-assistant/lightweight/check-build.mjs';
import {verifySemanticIndexes} from './semantic-build.mjs';
import {writeArchivePages} from './service/archive.mjs';
const project=new URL('https://w1st1r.github.io/olymp/');
const config=JSON.parse(await readFile('config.json','utf8'));
const privacy=JSON.parse(await readFile('privacy.json','utf8'));
const routes=Object.keys(titles).filter(s=>s.startsWith('/'));
const publicPath=path=>project.href+path.slice(1)+(path==='/'?'':'/');
const prefix=project.pathname.slice(0,-1);
const assetIds={};
const sharedAssets=['theme.css','interface.js','rules-assistant.css'];
const rulesModules=['material-facts.mjs','technical-evidence.mjs','rules-precedent.mjs','clause-roles.mjs','light-russian.mjs','light-sem-data.mjs','light-morph.mjs','procedure-slots.mjs','rules-utterance.mjs','world-frames.mjs','procedure-frames.mjs','rules-language.mjs','rules-qualification.mjs','rules-followup.mjs','semantic-search.mjs','semantic-worker.mjs','semantic-files.mjs','semantic-index.mjs','rules-assistant.js','rules-engine.js','rules-lite.mjs','rules-dialog.mjs','rules-search.mjs','rules-world.mjs','rules-social.mjs','rules-archive.js','local-model.mjs','local-model-files.mjs','local-model-cache.mjs','local-model-prompt.mjs','local-model-worker.mjs','gpu-model.mjs','gpu-model-files.mjs','gpu-model-worker.mjs'];
for(const name of sharedAssets){
  assetIds[name]=createHash('sha256').update(await readFile(name)).digest('hex').slice(0,10);
}
const appHash=createHash('sha256');
for(const name of rulesModules) appHash.update(await readFile(name));
const appVersion=appHash.digest('hex').slice(0,12);
assetIds['rules/rules-assistant.js']=appVersion;
writeCurrentCorpus();
await writeArchivePages();
verifySemanticIndexes();
await verifyLightIndex();
for(const route of [...routes,'404']){
  const page=route==='404'?'missing':route;
  let html=render(page,project.href.slice(0,-1),config,privacy)
    .replace(/(href|src|srcset)="\/(?!\/)/g,'$1="'+prefix+'/')
    .replace(/, \/media\//g,', '+prefix+'/media/')
    .replace('</head>','<meta name="referrer" content="no-referrer"><meta name="project-root" content="'+project.href+'"><meta name="monitor-source" content="https://api.mcstatus.io/v2/status/java/'+encodeURIComponent(config.javaFallback).replace('%3A',':')+'"></head>');
  for(const [name,version] of Object.entries(assetIds)){
    html=html.replace(prefix+'/'+name+'"',prefix+'/'+name+'?v='+version+'"');
  }
  for(const path of routes.filter(x=>x!=='/')){
    html=html.replaceAll('href="'+prefix+path+'"','href="'+prefix+path+'/"').replaceAll('"'+project.origin+prefix+path+'"','"'+publicPath(path)+'"');
  }
  const folder=route==='404'?'docs':'docs'+route;
  await mkdir(folder,{recursive:true});
  await writeFile(folder+'/'+(route==='404'?'404':'index')+'.html',html);
}
for(const asset of sharedAssets)await copyFile(asset,'docs/'+asset);
// Pages caches modules separately. Tag transitive imports and the worker with the same build.
for(const name of rulesModules){
  const code=await readFile(name,'utf8');
  const versioned=code.replace(/(['"])(\.\/([a-z-]+\.(?:js|mjs)))\1/g,(literal,quote,path,imported)=>
    rulesModules.includes(imported) ? quote+path+'?v='+appVersion+quote : literal);
  await writeFile('docs/rules/'+name,versioned);
}
await writeFile('docs/.nojekyll','');
await writeFile('docs/sitemap.xml','<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+routes.map(r=>'<url><loc>'+publicPath(r)+'</loc></url>').join('')+'</urlset>');
await writeFile('docs/robots.txt','User-agent: *\nAllow: /\nSitemap: '+project.href+'sitemap.xml\n');
