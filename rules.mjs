import {readFileSync} from 'node:fs';
import {loadCorpus,publication,publicationNotice,sanctionStages as stage} from './service/corpus.mjs';
const entries=JSON.parse(readFileSync(new URL('./rules-book.json',import.meta.url),'utf8'));
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const chapters=entries.filter(x=>!x.number.includes('.'));
const ruleTypes={WARN:'Предупреждение',KICK:'Кик',MUTE:'Мут',JAIL:'Джайл',TEMPBAN:'Временный бан',BAN:'Бессрочный бан'};
function card(e){
 const title='<span class="num">'+e.number+'</span> '+esc(e.title);
 if(!e.tiers)return '<details class="book-item" id="'+e.id+'" data-number="'+e.number+'"><summary>'+title+'</summary><div class="copy">'+e.body+'</div></details>';
 return '<article class="rule-card" id="'+e.id+'" data-number="'+e.number+'" data-types="'+e.tiers.map(s=>s.type).join(' ')+'"><h3><a href="#'+e.id+'">'+title+'</a></h3><p>'+esc(e.lead)+'</p><dl class="tiers">'+e.tiers.map((s,i)=>'<div data-kind="'+s.type+'"><dt>'+stage[i]+'</dt><dd>'+esc(s.label)+'</dd></div>').join('')+'</dl><details><summary>Границы, доказательства и примеры</summary><div class="copy">'+e.body+'</div></details></article>';
}
function chapter(c){
 const items=entries.filter(e=>e.number.startsWith(c.number+'.')).map(card).join('');
 return '<section class="book-chapter" id="'+c.id+'"><h2>'+esc(c.title)+'</h2>'+(c.number==='8'?'<p class="book-note">Для обращения через общую тему «Помощь» достаточно номера дела. Закрытый контакт для заблокированных участников пока уточняется.</p>':'')+(c.number==='9'?'<p class="book-note">Условия действующей TITAN WARS BETA приведены в пункте 9.14.</p>':'')+(c.body?'<details class="chapter-intro"><summary>Общие положения</summary><div class="copy">'+c.body+'</div></details>':'')+items+'</section>';
}
const prompts = [
 'Объясни этот пункт простыми словами',
 'Меня наказали, хочу понять за что',
 'Какие сведения нужны для жалобы?',
 'Можно ли так делать по правилам сервера?'
];
function assistantPanel(config) {
 const {revision} = loadCorpus();
 return `<section class="ra" id="rules-assistant" data-corpus-revision="${esc(revision)}" aria-label="Помощник по правилам" hidden>
  <button class="ra-entry" id="ra-open" type="button" aria-expanded="false" aria-controls="ra-panel">
   <span class="ra-star" aria-hidden="true">✦</span><span class="ra-entry-copy"><strong>Описать ситуацию</strong><small>Расскажите, что произошло. Поможем разобраться по правилам OLYMP.</small></span><span class="ra-chevron" aria-hidden="true"></span>
  </button>
  <div class="ra-panel" id="ra-panel" hidden>
   <div class="ra-heading"><div><p class="ra-name">OLYMP RULES AI 2.0 · Предварительная версия</p><h2>Разбор ситуации</h2></div><button type="button" class="ra-link" id="ra-new" hidden>Новая ситуация</button></div>
   <details class="ra-mode" id="ra-modes"><summary>Режим разбора · <strong id="ra-mode">Быстрый разбор</strong></summary>
    <p>Для быстрого разбора сайт загружает словарь и поисковые данные (1,9 МБ до сжатия). Умный разбор использует локальную модель для выбора статей и цитат. На 209 контрольных репликах оба режима одинаково часто находили нужные статьи.</p>
    <div id="ra-device-choice" hidden><label for="ra-backend">Вариант локальной модели</label><select id="ra-backend" aria-describedby="ra-model-info"><option value="wasm">WebAssembly · Transformers.js</option><option value="webgpu">WebGPU · WebLLM</option></select></div>
    <p id="ra-model-info" aria-live="polite"></p><button type="button" class="ra-secondary" id="ra-download" disabled>Включить умный разбор</button>
    <button type="button" class="ra-secondary" id="ra-stop-download" hidden>Отменить загрузку</button><button type="button" class="ra-secondary" id="ra-lite" hidden>Перейти на быстрый разбор</button>
    <p id="ra-download-status" role="status"></p>
    <details class="ra-semantic"><summary>Смысловой поиск по кодексу</summary>
     <p id="ra-search-info">Дополнительная локальная модель ищет похожие по смыслу пункты для обоих режимов.</p>
     <button type="button" class="ra-secondary" id="ra-search-toggle" disabled>Загрузить смысловой поиск</button>
     <button type="button" class="ra-link" id="ra-search-cancel" hidden>Отменить загрузку поиска</button>
     <p id="ra-search-status" role="status"></p></details></details>
   <div id="ra-turns"></div>
   <div class="ra-compose">
    <form id="ra-form">
     <label for="ra-message" id="ra-label">Что произошло?</label>
     <textarea id="ra-message" rows="4" maxlength="4000" required placeholder="Например: игрок несколько раз убил меня возле базы, забрал вещи и начал оскорблять в чате. Что здесь нарушено?" aria-describedby="ra-private"></textarea>
     <small class="ra-note" id="ra-private">Можно писать «игрок А» и «игрок Б». Описание и переписка обрабатываются на этом устройстве. <a href="/privacy">Конфиденциальность</a></small>
     <details class="ra-date"><summary>Известна дата события?</summary><label for="ra-date">Дата события по московскому времени</label><input id="ra-date" type="date"><label for="ra-time">Время по Москве, если известно</label><input id="ra-time" type="time" step="1"></details>
     <div class="ra-controls"><button type="submit" class="ra-primary" id="ra-send">Разобрать ситуацию</button><button type="button" class="ra-secondary" id="ra-cancel" hidden>Отменить запрос</button></div>
    </form>
    <div id="ra-examples" class="ra-examples"><h3>С чего начать</h3>${prompts.map(p => `<button type="button">${esc(p)}</button>`).join('')}</div>
   </div>
   <p class="ra-status" id="ra-status" role="status" aria-live="polite"></p>
   <div id="ra-errors" hidden><p id="ra-error-text" role="alert"></p><button type="button" class="ra-secondary" id="ra-retry">Повторить запрос</button> <button type="button" class="ra-secondary" id="ra-choose-model" hidden>Выбрать локальную модель</button> <button type="button" class="ra-secondary" id="ra-retry-lite" hidden>Повторить в быстром режиме</button><button type="button" class="ra-secondary" id="ra-update" hidden>Обновить правила и пересмотреть</button> <a class="ra-link" href="#book-q">Найти пункт</a> · <a class="ra-link" href="${esc(config.help)}" target="_blank" rel="noopener noreferrer">Тема «Помощь»</a></div>
   <div id="ra-draft" class="ra-subpanel" hidden><label for="ra-draft-text">Черновик обращения</label><p>Проверьте факты и заполните пропуски. В общей теме «Помощь» для обжалования достаточно номера дела.</p><textarea id="ra-draft-text" rows="8"></textarea><div class="ra-controls"><button type="button" class="ra-primary" id="ra-copy-draft">Скопировать черновик</button><a href="${esc(config.help)}" target="_blank" rel="noopener noreferrer">Открыть «Помощь» ↗</a><button type="button" class="ra-link" id="ra-draft-close">Закрыть черновик</button></div></div>
   <div id="ra-copy-fallback" class="ra-subpanel" hidden><label for="ra-copy-text">Выделите и скопируйте текст</label><textarea id="ra-copy-text" rows="5" readonly></textarea><button type="button" class="ra-link" id="ra-copy-close">Закрыть</button></div>
  </div>
 </section>`;
}
export function rulesPage(config){
 const order=[2,3,4,5,6,7,1,8,9,10,11].map(n=>chapters.find(c=>Number(c.number)===n));
 return '<div class="codex"><div class="book-head"><p class="book-edition">Редакция '+esc(publication.edition)+'</p><h1>Кодекс OLYMP</h1><p class="book-status">'+esc(publicationNotice())+'</p><div class="book-links"><a href="#rules">Правила и наказания ↓</a><a href="#appeals">Обжалование</a><a href="OLYMP-Codex-1.1.pdf?v=20261123">PDF редакции 1.1 до запуска BETA ↗</a></div></div>'+assistantPanel(config)+'<div class="book-layout"><aside><details class="book-toc" open><summary>Оглавление</summary>'+order.map(c=>'<a href="#'+c.id+'">'+esc(c.title)+'</a>').join('')+'</details></aside><div class="book-main"><div class="book-find" hidden><label for="book-q">Поиск по кодексу</label><input id="book-q" type="search" placeholder="Номер пункта, нарушение или команда"><div class="book-filters" aria-label="Вид наказания">'+Object.entries({"":"Все",...ruleTypes}).map(([v,t],i)=>'<button type="button" data-filter="'+v+'" aria-pressed="'+(i===0)+'">'+t+'</button>').join('')+'</div><p role="status" id="book-result"></p></div>'+order.map(chapter).join('')+'<footer id="changelog">Редакция 1.1 · Уточнены условия кика, джайла и повторных нарушений.</footer></div></div></div>';
}
