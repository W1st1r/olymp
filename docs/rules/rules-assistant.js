(() => {
  'use strict';
  const root = document.querySelector('#rules-assistant');
  if (!root) return;
  const get = name => root.querySelector('#ra-' + name);
  const panel = get('panel'), entry = get('open'), message = get('message');
  const date = get('date'), time = get('time'), status = get('status');
  function eventDate() { return date.value && time.value ? date.value + 'T' + time.value + '+03:00' : date.value || null; }
  const revision = root.dataset.corpusRevision;
  const labels = {
    information: 'Справка по кодексу',
    violation: 'По описанию соответствует нарушению',
    possible: 'Возможно нарушение — нужны детали',
    insufficient: 'Недостаточно информации',
    allowed: 'По указанному пункту нарушения не видно',
    no_rule: 'Подходящего запрета в опубликованных правилах не найдено'
  };
  const errors = {
    invalid_request: 'Проверьте текст и дату события. Сообщение должно содержать до 4000 символов.',
    revision_changed: 'Правила обновились. Обновите страницу, чтобы пересмотреть описание по новой редакции.',
    dialog_limit: 'Достигнут предел этого диалога. Скопируйте нужные ответы и начните новую ситуацию.',
    model_unavailable: 'Локальная модель недоступна. Можно переключиться на быстрый разбор.',
    rules_unavailable: 'Не удалось загрузить проверенную редакцию правил. Проверьте подключение к сайту.',
    invalid_response: 'Ответ не прошёл проверку по кодексу. Попробуйте запросить разбор ещё раз.',
    timeout: 'Время ожидания истекло. Можно повторить этот запрос.',
    cancelled: 'Обработка отменена. Текст сохранён в поле.'
  };
  const disclaimer = 'Разбор основан на вашем описании. Решение по жалобе принимает администрация.';
  const restoreKey = 'olymp-rules-revision-draft';
  const history = [];
  let active = null, mode = 'lite', enginePromise = null, download = null, probe = null;
  let searchLoading = null, searchEnabled = false, searchSupported = false;
  let gpuAvailable = false, modelInfos = null, activeBackend = null, releasingModel = false;
  const chosenBackend = () => get('backend').value;
  const supportedBackend = () => chosenBackend() === 'webgpu' ? gpuAvailable : probe === true;
  const modeLabel = (value, backend) => value === 'model'
    ? 'Умный разбор · ' + (backend === 'webgpu' ? 'WebGPU' : 'WebAssembly') : 'Быстрый разбор';
  function engine() {
    if (!enginePromise) enginePromise = import('./rules-engine.js?v=26acd2a61b33').catch(() => {
      enginePromise = null;
      throw new Error('rules_unavailable');
    });
    return enginePromise;
  }
  let draftTurn = null, lastRule = null, returnLink = null;

  function node(tag, text, className) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (className) el.className = className;
    return el;
  }
  function button(text, fn, className = 'ra-link') {
    const el = node('button', text, className);
    el.type = 'button';
    el.addEventListener('click', fn);
    return el;
  }
  function show(panelOpen, moveFocus = false) {
    panel.hidden = !panelOpen;
    entry.setAttribute('aria-expanded', String(panelOpen));
    if (moveFocus) message.focus();
  }
  function showError(code, failedMode = mode) {
    const canRetry = ['model_unavailable','rules_unavailable','invalid_response','timeout','cancelled'].includes(code);
    get('error-text').textContent = errors[code] || errors.invalid_response;
    get('errors').hidden = false;
    const chooseAgain = failedMode === 'model' && mode === 'lite';
    get('retry').hidden = !canRetry || chooseAgain;
    get('choose-model').hidden = !chooseAgain;
    get('update').hidden = code !== 'revision_changed';
    get('retry-lite').hidden = !(failedMode === 'model' && ['model_unavailable','timeout','invalid_response','cancelled'].includes(code));
  }
  function setBusy(busy) {
    message.readOnly = busy;
    date.disabled = time.disabled = busy;
    get('cancel').hidden = !busy;
    get('send').disabled = busy;
    get('examples').querySelectorAll('button').forEach(el => { el.disabled = busy; });
    get('lite').disabled = busy;
    modelControls();
    get('form').setAttribute('aria-busy', String(busy));
  }
  function focusComposer() {
    show(true);
    message.focus();
    message.scrollIntoView({block: 'nearest'});
  }
  function pushList(parent, heading, values) {
    if (!values.length) return;
    parent.append(node('h3', heading));
    const ul = node('ul');
    for (const value of values) ul.append(node('li', value));
    parent.append(ul);
  }

  function sourceLink(source) {
    const url = new URL(source.url, document.baseURI);
    // Citations are internal publication links. Use the built page path on a
    // local preview, too, when the source contains the production absolute URL.
    const publicPage = new URL(document.querySelector('link[rel=canonical]').href);
    if (![publicPage.origin, location.origin].includes(url.origin) ||
        !url.pathname.startsWith(publicPage.pathname.replace(/\/?$/, '/')) ||
        ![source.id, ...(source.ruleIds || [])].includes(decodeURIComponent(url.hash.slice(1)))) throw new Error('invalid_response');
    return url;
  }
  function sourceWidget(source, from, sanction = false) {
    const url = sourceLink(source);
    const section = node('div', undefined, 'ra-quote');
    const link = node('a', 'Открыть правило ' + source.number + ' · ' + source.title, 'ra-source');
    const page = new URL(document.querySelector('link[rel=canonical]').href);
    if (url.pathname.replace(/\/$/, '') === page.pathname.replace(/\/$/, '')) {
      const target = document.getElementById(decodeURIComponent(url.hash.slice(1)));
      if (!target) throw new Error('invalid_response');
      link.href = url.hash;
      link.addEventListener('click', () => {
        lastRule = source;
        // The book's hash handler reveals items hidden by search or filters.
        // It also needs to run when the same anchor is selected twice.
        if (location.hash === url.hash) window.dispatchEvent(new HashChangeEvent('hashchange'));
        if (returnLink) returnLink.remove();
        returnLink = node('a', 'Вернуться к разбору ↑', 'ra-return');
        returnLink.href = '#' + from.id;
        returnLink.addEventListener('click', () => { show(true); from.focus({preventScroll:true}); });
        target.append(returnLink);
        if (target.tagName === 'DETAILS') target.open = true;
        target.tabIndex = -1;
        target.focus({preventScroll:true});
      });
    } else {
      // Archive pages open separately so the conversation stays available.
      const directory = page.pathname.replace(/\/?$/, '/');
      link.href = new URL(url.pathname.slice(directory.length) + url.hash, document.baseURI).href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }
    section.append(link);
    if (sanction) section.append(node('p', source.text));
    else {
      const details = node('details');
      details.append(node('summary', 'Цитата и условия'), node('blockquote', source.text));
      section.append(details);
    }
    return section;
  }
  function describe(turn) {
    return history.slice(0, history.indexOf(turn) + 1).map(t => t.message).join('\n\n');
  }
  function copyText(turn) {
    const r = turn.response.result;
    const lines = ['Описание ситуации', describe(turn)];
    if (turn.response.eventDate) lines.push('Дата события: ' + turn.response.eventDate);
    lines.push('', 'Короткий итог', r.summary);
    for (const e of r.episodes) {
      lines.push('', e.actor + ' — ' + e.action, labels[e.status], e.explanation);
      for (const s of e.sources) lines.push(s.number + ' · ' + s.title + '\n' + sourceLink(s).href);
      for (const m of e.missing) lines.push('Нужно уточнить: ' + m);
    }
    for (const s of r.sanctions) lines.push('', 'Возможные последствия · ' + s.number, s.text, sourceLink(s).href);
    if (r.questions.length) lines.push('', 'Уточняющие вопросы', ...r.questions);
    if (r.nextSteps.length) lines.push('', 'Что делать дальше', ...r.nextSteps);
    lines.push('', 'Редакция правил: ' + turn.response.edition, 'Режим: ' + modeLabel(turn.mode,turn.backend));
    if (turn.response.editionNote) lines.push(turn.response.editionNote);
    lines.push('Автоматический разбор по описанию пользователя. ' + disclaimer);
    return lines.join('\n');
  }
  async function copy(value) {
    try {
      await navigator.clipboard.writeText(value);
      status.textContent = 'Текст скопирован.';
    } catch {
      get('copy-fallback').hidden = false;
      const field = get('copy-text');
      field.value = value;
      field.focus();
      field.select();
      status.textContent = 'Скопируйте выделенный текст.';
    }
  }
  function makeDraft(turn) {
    if (draftTurn !== turn) {
      const r = turn.response.result;
      const sources = [...new Map(r.episodes.flatMap(e => e.sources).map(s => [s.id,s])).values()];
      get('draft-text').value = [
        'Прошу рассмотреть ситуацию в OLYMP.', '',
        'Описание участника:', describe(turn), '',
        'Время и часовой пояс: ' + (turn.response.eventDate || '[указать]'),
        'Место и режим: [указать или уточнить по описанию]',
        'Участники: ' + ([...new Set(r.episodes.map(e => e.actor))].join(', ') || '[указать]'),
        'Доказательства: [перечислить имеющиеся материалы]', 'Номер дела, если известен: [указать]',
        ...sources.map(s => 'Пункт ' + s.number + ' · ' + s.title + ' — ' + sourceLink(s).href)
      ].join('\n');
      draftTurn = turn;
    }
    get('draft').hidden = false;
    get('draft-text').focus();
  }

  function renderTurn(turn, index) {
    const response = turn.response, r = response.result;
    const article = node('article', undefined, 'ra-turn');
    article.id = 'ra-turn-' + index;
    article.tabIndex = -1;
    article.setAttribute('aria-label', 'Разбор ' + index);
    const user=node('div',undefined,'ra-user');
    user.append(node('span','Вы','ra-who'),node('p',turn.message));
    const answer=node('div',undefined,'ra-answer');
    answer.append(node('span','OLYMP RULES AI','ra-who'));
    article.append(user,answer);
    const simple=r.episodes.length<=1;
    if(!r.episodes.length || !simple)answer.append(node('p',r.summary,'ra-summary'));
    for(const e of r.episodes){
      if(!Object.hasOwn(labels,e.status))throw new Error('invalid_response');
      const part=node('section',undefined,simple?'ra-single':'ra-episode');
      if(!simple)part.append(node('h4',e.actor+' · '+(e.sources[0]?.title||'Эпизод')));
      const label=node('span',labels[e.status],'ra-status-label');
      label.dataset.status=e.status;
      if(e.reason==='unrecognized')label.textContent='Нужно уточнить смысл';
      if(e.reason==='incomplete')label.textContent='Не хватает описания';
      part.append(node('p',simple?r.summary:e.explanation,simple?'ra-summary':'ra-explanation'),label);
      for(const src of e.sources){
        const widget=sourceWidget(src,article);
        if(src.id===e.sources[0]?.id && e.quotation){
          const quote=widget.querySelector('blockquote');
          if(quote)quote.textContent=e.quotation;
        }
        part.append(widget);
      }
      if(!simple&&e.missing?.length&&!r.questions.some(q=>e.missing.includes(q)))part.append(node('p',e.missing.join(' '),'ra-note'));
      answer.append(part);
    }
    if(r.sanctions.length) {
      const panel=node('details',undefined,'ra-tiers');
      panel.open=simple;
      panel.append(node('summary','Возможные последствия'));
      for(const s of r.sanctions){
        const list=node('ul');
        for(const row of s.text.split('\n'))list.append(node('li',row.split('\t').join(' — ')));
        if(r.sanctions.length>1)panel.append(node('strong',s.number+' · '+s.title));
        panel.append(list);
      }
      answer.append(panel);
    }
    for(const question of r.questions)answer.append(node('p',question,'ra-question'));
    if(r.episodes.some(e=>e.reason==='unrecognized') && mode==='lite'){
      answer.append(button('Попробовать умный разбор',()=>{
        get('modes').open=true;
        message.value=turn.message;
        get('download').focus();
      }));
    }
    if(r.nextSteps.length){
      const steps=node('details',undefined,'ra-next');
      steps.append(node('summary','Что делать дальше'));
      for(const step of r.nextSteps)steps.append(node('p',step));
      answer.append(steps);
    }
    answer.append(node('p',modeLabel(turn.mode,turn.backend)+(response.semanticUsed?' · Смысловой поиск':'')+
      ' · Редакция '+response.edition+'. '+(response.editionNote||''),'ra-attribution'));
    if(response.modelFailure)answer.append(node('p',errors[response.modelFailure]+' Ниже можно снова выбрать модель. Этот ответ подготовлен в быстром режиме.','ra-attribution'));
    if(response.searchDelayed)answer.append(node('p','Смысловой поиск временно недоступен. Использован поиск по тексту и обстоятельствам.','ra-attribution'));
    const actions = node('div', undefined, 'ra-result-actions');
    actions.append(button('Уточнить ситуацию', focusComposer), button('Скопировать разбор', () => copy(copyText(turn))),
      button('Подготовить обращение', () => makeDraft(turn)));
    answer.append(actions);
    if(index===1)answer.append(node('p',disclaimer,'ra-attribution'));
    return article;
  }

  function modelControls() {
    get('search-toggle').disabled=Boolean(active||download||searchLoading||!searchSupported);
    get('backend').disabled = Boolean(download || searchLoading || active || releasingModel) || mode === 'model';
    get('download').disabled = !supportedBackend() || Boolean(active || download || searchLoading || releasingModel);
    get('device-choice').hidden = !gpuAvailable || mode === 'model';
  }
  function describeModel() {
    const info = modelInfos?.[chosenBackend()];
    if (!info) return;
    const size = info.sizeLabel || new Intl.NumberFormat('ru', {maximumFractionDigits: 1}).format(info.bytes / 1e6) + ' МБ';
    get('model-info').textContent = info.name + ' · загрузка ' + size + '. Файлы модели загружаются с ' +
      info.host + '. Текст ситуации остаётся в браузере. ' +
      (chosenBackend() === 'webgpu' ? 'WebGPU доступен для предварительной проверки на вашем адаптере. ' : '') +
      'Нажмите кнопку, если согласны загрузить эту модель.';
  }
  async function checkModel() {
    if (probe !== null) return;
    probe = false;
    get('download-status').textContent = 'Проверяем возможности браузера…';
    try {
      const api = await engine();
      modelInfos = {wasm:api.MODEL_INFO,webgpu:api.GPU_MODEL_INFO};
      probe = await api.canUseModel();
      searchSupported=api.canUseSemantic();
      const mb=new Intl.NumberFormat('ru',{maximumFractionDigits:1});
      get('search-info').textContent=api.SEMANTIC_INFO.name+' · загрузка до '+mb.format(api.SEMANTIC_INFO.bytes/1e6)+' МБ. Ищет близкие по смыслу пункты в обоих режимах. Текст запроса остаётся на устройстве.';
      if(!searchSupported)get('search-status').textContent='Этот браузер не поддерживает локальный энкодер.';
      describeModel();
      // The CPU route stays usable while the adapter check is in progress.
      modelControls();
      try { gpuAvailable = Boolean(api.GPU_MODEL_INFO && await api.canUseGPUModel()); }
      catch { gpuAvailable = false; }
      if (!probe && gpuAvailable) get('backend').value = 'webgpu';
      get('backend').querySelector('option[value="wasm"]').disabled = !probe;
      describeModel();
      if (!download && mode === 'lite') get('download-status').textContent = supportedBackend()
        ? '' : 'В этом браузере локальная модель недоступна. Можно пользоваться быстрым разбором.';
    } catch {
      get('download-status').textContent = 'Не удалось проверить поддержку модели. Доступен быстрый разбор.';
    }
    modelControls();
  }
  get('backend').addEventListener('change', () => {
    if (download || active || mode === 'model') return;
    describeModel();
    get('download-status').textContent = '';
    modelControls();
  });
  function selectMode(value, backend = null) {
    mode = value;
    activeBackend = backend;
    get('mode').textContent = modeLabel(mode,activeBackend);
    get('lite').hidden = mode === 'lite';
    get('download').hidden = mode === 'model';
    modelControls();
  }
  get('modes').addEventListener('toggle', () => {
    if (get('modes').open && probe === null) checkModel();
  });
  get('download').addEventListener('click', async () => {
    if (!supportedBackend() || download || searchLoading || active || releasingModel) return;
    const backend = chosenBackend();
    const controller = new AbortController();
    download = controller;
    modelControls();
    get('stop-download').hidden = false;
    const feedback = get('download-status');
    feedback.textContent = 'Загружаем локальную модель…';
    try {
      const api = await engine();
      const prepared = await api.prepareModel({backend,consent:true,signal:controller.signal, onProgress:progress => {
        if (download !== controller || controller.signal.aborted) return;
        if (Number.isFinite(progress?.loaded) && progress.total > 0) {
          const mb = n => new Intl.NumberFormat('ru',{maximumFractionDigits:1}).format(n / 1e6);
          feedback.textContent = 'Загружено ' + mb(progress.loaded) + ' из ' + mb(progress.total) + ' МБ.';
        } else if (progress?.phase === 'verifying') feedback.textContent = 'Проверяем файлы модели…';
        else if (['starting','initializing'].includes(progress?.phase)) feedback.textContent = 'Подготавливаем модель на устройстве…';
        else if (typeof progress?.text === 'string') feedback.textContent = progress.text;
      }});
      if (!controller.signal.aborted) {
        selectMode('model', backend);
        feedback.textContent = prepared?.sessionOnly
          ? 'Модель готова для этой вкладки. Браузер ограничил кеш: при новом входе файлы могут потребовать повторной загрузки.'
          : 'Модель готова. Следующий разбор будет выполнен на этом устройстве.';
      }
    } catch {
      feedback.textContent = controller.signal.aborted
        ? 'Загрузка отменена. Доступен быстрый разбор.'
        : 'Не удалось подготовить модель. Проверьте свободную память и подключение или продолжите в быстром режиме.';
    } finally {
      if (download === controller) {
        if (controller.signal.aborted) feedback.textContent = 'Загрузка отменена. Доступен быстрый разбор.';
        download = null;
        modelControls();
        get('stop-download').hidden = true;
      }
    }
  });
  get('search-toggle').addEventListener('click',async()=>{
    if(active||download||searchLoading||!searchSupported)return;
    const api=await engine();
    const toggle=get('search-toggle'), feedback=get('search-status');
    if(searchEnabled){api.disposeSemantic();searchEnabled=false;toggle.textContent='Включить смысловой поиск';feedback.textContent='Поиск по тексту и обстоятельствам включён.';return;}
    const controller=new AbortController();
    searchLoading=controller;
    modelControls();
    get('search-cancel').hidden=false;
    feedback.textContent='Подготавливаем смысловой поиск…';
    try{
      const prepared=await api.prepareSemantic({consent:true,signal:controller.signal,onProgress:p=>{
        if(!controller.signal.aborted && p.total)feedback.textContent='Загружено '+Math.round(p.loaded/1e6)+' из '+Math.ceil(p.total/1e6)+' МБ.';
      }});
      searchEnabled=true;toggle.textContent='Выключить смысловой поиск';
      feedback.textContent=prepared.sessionOnly?'Поиск готов для этой вкладки.':'Смысловой поиск готов.';
    }catch{feedback.textContent=controller.signal.aborted?'Загрузка отменена.':'Энкодер недоступен. Можно продолжать разбор.';}
    finally{searchLoading=null;get('search-cancel').hidden=true;modelControls();}
  });
  get('search-cancel').addEventListener('click',()=>searchLoading?.abort());
  get('stop-download').addEventListener('click', () => download?.abort());
  async function releaseModel() {
    if (releasingModel) return;
    releasingModel = true;
    selectMode('lite');
    try {
      await (await engine()).disposeModel();
      get('download-status').textContent = 'Быстрый разбор включён.';
    } catch {
      get('download-status').textContent = 'Быстрый разбор включён. Чтобы освободить память после ошибки модели, закройте вкладку после завершения диалога.';
    } finally {
      releasingModel = false;
      modelControls();
    }
  }
  get('lite').addEventListener('click', () => { if (!active) releaseModel(); });
  async function submit() {
    if (active) return;
    const input = message.value.trim();
    if (!input) {
      message.setCustomValidity('Опишите ситуацию или задайте вопрос о правиле.');
      message.reportValidity();
      return;
    }
    if (!get('form').reportValidity()) return;
    if (time.value && !date.value) { date.setCustomValidity('Укажите дату для этого времени.'); date.reportValidity(); return; }
    if (input.length > 4000) { showError('invalid_request'); return; }
    if (history.length >= 12) { showError('dialog_limit'); return; }
    const controller = new AbortController();
    const requestMode = mode;
    const requestBackend = activeBackend;
    active = controller;
    const timer = setTimeout(() => controller.abort('deadline'), requestMode === 'model' ? 150000 : 30000);
    const cancelRequest = () => {
      clearTimeout(timer);
      if (active !== controller) return;
      active = null;
      setBusy(false);
      status.textContent = '';
      if (requestMode === 'model') releaseModel();
      showError(controller.signal.reason === 'deadline' ? 'timeout' : 'cancelled', requestMode);
    };
    controller.signal.addEventListener('abort', cancelRequest, {once:true});
    get('errors').hidden = true;
    get('new').hidden = false;
    status.textContent = 'Готовим разбор по кодексу…';
    setBusy(true);
    try {
      const api = await engine();
      if (controller.signal.aborted) return;
      const payload = await api.analyzeSituation({
        message:input, revision, eventDate:eventDate(), mode:requestMode, backend:requestBackend, signal:controller.signal,
        history:history.map(t => ({message:t.message, result:t.response.result, sourceRevision:t.response.sourceRevision, eventDate:t.response.eventDate || null}))
      });
      if (active !== controller || controller.signal.aborted) throw new Error('cancelled');
      if (payload.revision !== revision) throw new Error('revision_changed');
      if (!payload.edition || !payload.result) throw new Error('invalid_response');
      const turn = {message:input,response:payload,mode:payload.modeUsed || requestMode,backend:requestBackend};
      let article;
      try { article = renderTurn(turn, history.length + 1); }
      catch { throw new Error('invalid_response'); }
      history.push(turn);
      if(payload.modelFailure){selectMode('lite');get('download-status').textContent=errors[payload.modelFailure];}
      get('turns').append(article);
      message.value = '';
      message.placeholder = 'Добавьте обстоятельство или задайте уточняющий вопрос';
      get('label').textContent = 'Уточнение по этой ситуации';
      get('send').textContent = 'Отправить уточнение';
      get('examples').hidden = true;
      get('draft').hidden = true;
      status.textContent = 'Разбор готов.';
      if (!panel.hidden && (document.activeElement === document.body || root.contains(document.activeElement))) {
        article.focus({preventScroll:true});
        article.scrollIntoView({block:'start',behavior:'instant'});
      }
    } catch (error) {
      if (active !== controller) return;
      status.textContent = '';
      const code = controller.signal.aborted ? (controller.signal.reason === 'deadline' ? 'timeout' : 'cancelled')
        : ([error.code,error.message].find(code => Object.hasOwn(errors,code)) || 'invalid_response');
      if (requestMode === 'model' && (code === 'model_unavailable' || code === 'timeout')) releaseModel();
      showError(code,requestMode);
    } finally {
      clearTimeout(timer);
      controller.signal.removeEventListener('abort', cancelRequest);
      if (active === controller) {
        active = null;
        setBusy(false);
      }
    }
  }
  function clearSession() {
    if (active) active.abort();
    active = null;
    draftTurn = lastRule = null;
    returnLink?.remove();
    returnLink = null;
    history.length = 0;
    get('turns').replaceChildren();
    get('form').reset();
    date.setCustomValidity('');
    message.setCustomValidity('');
    message.placeholder = 'Например: игрок несколько раз убил меня возле базы, забрал вещи и начал оскорблять в чате. Что здесь нарушено?';
    get('label').textContent = 'Что произошло?';
    get('send').textContent = 'Разобрать ситуацию';
    status.textContent = 'Диалог очищен.';
    get('draft-text').value = get('copy-text').value = '';
    for (const id of ['draft','copy-fallback','errors','new']) get(id).hidden = true;
    get('examples').hidden = false;
    setBusy(false);
  }

  // On-screen keyboards shrink the visual viewport independently of document layout.
  // Keep the field and submit in view together whenever both fit, without a fixed overlay.
  window.visualViewport?.addEventListener('resize', () => {
    if (document.activeElement !== message || !matchMedia('(pointer:coarse)').matches || panel.hidden) return;
    const viewport = window.visualViewport;
    const top = message.getBoundingClientRect().top;
    const bottom = get('send').getBoundingClientRect().bottom;
    if (bottom - top + 16 <= viewport.height && bottom > viewport.offsetTop + viewport.height) {
      window.scrollBy({top: bottom - viewport.offsetTop - viewport.height + 8, behavior:'instant'});
    }
  });
  for (const field of [date,time]) field.addEventListener('input', () => date.setCustomValidity(''));
  entry.addEventListener('click', () => show(panel.hidden));
  message.addEventListener('input', () => {message.setCustomValidity(''); get('new').hidden = !(history.length || message.value || active);});
  message.addEventListener('keydown', e => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) { e.preventDefault(); get('form').requestSubmit(); }
  });
  get('form').addEventListener('submit', e => { e.preventDefault(); submit(); });
  get('retry').addEventListener('click', submit);
  get('choose-model').addEventListener('click', () => {
    get('modes').open = true;
    get('download').focus();
  });
  get('retry-lite').addEventListener('click', () => {
    if (mode === 'model') get('lite').click();
    submit();
  });
  get('cancel').addEventListener('click', () => active?.abort());
  get('new').addEventListener('click', () => {
    if (!window.confirm('Очистить эту переписку и начать новую ситуацию?')) return;
    clearSession();
    focusComposer();
  });
  get('update').addEventListener('click', () => {
    const draft = [...history.map(turn => turn.message), message.value.trim()].filter(Boolean).join('\n\n');
    // Keep a draft only when the user explicitly chooses an edition refresh.
    try { sessionStorage.setItem(restoreKey, JSON.stringify({draft,date:date.value,time:time.value})); }
    catch { status.textContent = 'Скопируйте описание перед обновлением страницы.'; return; }
    clearSession();
    location.reload();
  });
  get('examples').addEventListener('click', e => {
    const selected = e.target.closest('button');
    if (!selected) return;
    let prompt = selected.textContent;
    if (selected === get('examples').querySelector('button')) {
      const article = document.getElementById(location.hash.slice(1));
      const number = article?.dataset.number || lastRule?.number;
      if (number) prompt = 'Объясни пункт ' + number + ' простыми словами';
    }
    message.value = prompt;
    message.dispatchEvent(new Event('input'));
    focusComposer();
  });
  get('copy-draft').addEventListener('click', () => copy(get('draft-text').value));
  get('draft-close').addEventListener('click', () => { get('draft').hidden = true; focusComposer(); });
  get('copy-close').addEventListener('click', () => { get('copy-fallback').hidden = true; get('copy-text').value = ''; focusComposer(); });
  root.hidden = false;
  try {
    const saved = sessionStorage.getItem(restoreKey);
    if (saved !== null) {
      sessionStorage.removeItem(restoreKey);
      const {draft,date:savedDate,time:savedTime} = JSON.parse(saved);
      message.value = draft;
      date.value = savedDate;
      time.value = savedTime || '';
      show(true);
      get('new').hidden = false;
      status.textContent = draft.length > message.maxLength
        ? 'Редакция обновлена. Сократите описание до 4000 символов и отправьте его на разбор.'
        : 'Редакция обновлена. Проверьте описание и отправьте его на разбор.';
    }
  } catch { /* Private browsing may disable storage. The dialogue still works. */ }
})();
