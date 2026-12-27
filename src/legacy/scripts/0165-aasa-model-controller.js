
(() => {
  'use strict';
  const normalize = value => String(value || '').normalize('NFKC').replace(/proteína/gi,'proteina').toLowerCase().trim();
  const tokens = value => normalize(value).match(/[a-z]+|[0-9]+(?:\.[0-9]+)*|[\p{Script=Han}]+/gu) || [];
  function matchModels(items, query, describe) {
    const parts = tokens(query);
    if (!String(query || '').trim()) return items.map(item => ({item, reason:''}));
    if (!parts.length) return [];
    const compact = parts.join('');
    const matches = [];
    for (const item of items) {
      const {names: labels, text} = describe(item);
      const nameWords = labels.flatMap(tokens);
      const body = tokens(text);
      const has = (collection, term) => collection.some(w => w === term ||
        (/\p{Script=Han}/u.test(term) && w.includes(term)));
      const identity = labels.some(label => tokens(label).join('') === compact);
      const inName = t => has(nameWords,t);
      let rank;
      if (identity) rank = 0;
      else if (parts.every(inName)) rank = 1;
      else if (parts.every(t=>inName(t) || has(body,t))) rank = 2;
      else if (parts.length === 1 && /^[a-z]{3,}$/.test(parts[0]) &&
          nameWords.some(word=>word.startsWith(parts[0]))) rank = 3;
      else continue;
      matches.push({item,rank,reason:['名称或别名完全匹配','名称词匹配','说明词匹配','名称前缀匹配'][rank]});
    }
    return matches.sort((a,b)=>a.rank-b.rank);
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = {matchModels};
  if (typeof window === 'undefined') return;
  let directory;
  function catalog() {
    if (!directory) directory = JSON.parse(document.getElementById('aasa-model-data').textContent);
    return directory;
  }
  window.WBModelSearch = Object.freeze({matchModels,catalog});
  const modelPath = '#skill-center/models/';
  const archivePath = '#data-validation/dv-archive-title';
  const typeNames = {lookup:'已有结构与数据',external:'官方外部服务',cases:'论文与模型卡',archive:'外部结果回填'};
  let focusResource;
  let anchorFrame;
  function pointTo(target, hash) {
    if (window.WBViewMotion?.queue) window.WBViewMotion.queue(target,hash);
    else target.scrollIntoView({block:'start'});
    target.focus({preventScroll:true});
  }

  function openArchive(tool,hash) {
    const form = document.getElementById('dv-archive-form');
    const input = document.getElementById('dv-archive-tool');
    if (!form || !input) return;
    const record = tool && catalog().models.find(item => item.archiveTool === tool);
    const dirty = [...form.querySelectorAll('input,textarea')].some(field=>field.value !== '') ||
      document.getElementById('dv-archive-save')?.disabled;
    let note = document.getElementById('aasa-archive-message');
    if (note) note.remove();
    if (record && [...input.options].some(option=>option.value === record.name)) {
      if (!dirty) input.value = record.name;
      if (input.value !== record.name) {
        note = make('p', '已保留 '+input.value+' 的未完成记录。登记 '+record.name+' 前，请先处理原记录。','dv-status');
        note.id = 'aasa-archive-message';
        note.setAttribute('role','status');
        form.before(note);
        input.addEventListener('change',()=>note.remove(),{once:true});
      }
    }
    pointTo(input,hash);
  }
  function followRoute() {
    const hash = location.hash;
    if (!hash.startsWith(modelPath) && hash !== archivePath && !hash.startsWith(archivePath+'/')) return;
    cancelAnimationFrame(anchorFrame);
    anchorFrame = requestAnimationFrame(()=>{
      if (hash !== location.hash) return;
      if (hash.startsWith(archivePath)) return openArchive(hash.split('/')[2], hash);
      const [, , target, raw] = hash.split('/');
      if (!['catalog','prompts'].includes(target)) return;
      let term = '';
      try {term = decodeURIComponent(raw || '');} catch { /* Invalid bookmarks open the unfiltered list. */ }
      if (!document.getElementById('aasa-model-filter')) return;
      if (document.getElementById('sc-view-models')?.hidden) document.getElementById('sc-tab-models')?.click();
      openModels();
      focusResource(target, term, hash);
    });
  }
  window.addEventListener('hashchange',followRoute);
  document.addEventListener('DOMContentLoaded',followRoute,{once:true});
  document.addEventListener('click',event=>{
    if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey &&
      event.target.closest?.('a')?.getAttribute('href') === location.hash) followRoute();
  });

  let initialized = false;
  let syncCurrentQuery;
  let selectEvidencePrompt;
  const searchQuery = document.getElementById('sc-query');
  document.getElementById('sc-open-prompt').addEventListener('click', () => {
    document.getElementById('sc-tab-models').click();
    selectEvidencePrompt();
  });

  function make(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function openModels() {
    if (initialized) { syncCurrentQuery(false); return; }
    const root = document.getElementById('sc-view-models');
    const {models, prompts} = catalog();
    const get = id => root.querySelector('#aasa-' + id);
    const filter = get('model-filter');
    const kind = get('model-kind');
    const results = get('model-list');
    const status = get('model-status');
    const choice = get('prompt-choice');
    const promptText = get('prompt-text');
    const feedback = get('prompt-feedback');
    const topic = get('prompt-topic');
    const nav = make('nav', '', 'aasa-jumps sc-actions');
    nav.setAttribute('aria-label','模型资源快捷导航');
    for (const [label,href] of [['模型目录',modelPath+'catalog'],['AI 与证据核查',modelPath+'review/goal'],['提示词',modelPath+'prompts'],
      ['激酶注释与新模型',modelPath+'observatory'],['结果回填',archivePath]]) {
      const link = make('a',label);
      link.href = href;
      nav.append(link);
    }
    root.prepend(nav);
    kind.add(new Option(typeNames.archive,'archive'));
    const clear = make('button','清除筛选');
    clear.type = 'button';
    const summary = make('div','','aasa-results-summary');
    status.before(summary);
    summary.append(status,clear);
    clear.addEventListener('click',()=>focusResource('catalog','',location.hash));
    focusResource = (target,term,hash)=>{
      if (target === 'prompts') return pointTo(choice,hash);
      // Bookmarks created before the two model records were separated.
      if(term==='RFD4-Proteina / RFdiffusion3') term='RFD4-Proteina';
      filter.value = term.slice(0,filter.maxLength > 0 ? filter.maxLength : 90);
      kind.value = 'all';
      render();
      pointTo(filter,hash);
    };
    let previousQuery, previousOrigin;
    syncCurrentQuery = force => {
      const current = searchQuery.value.trim();
      const origin=window.workbenchQueryDescription?.(current) || '';
      if (force || previousQuery !== current || previousOrigin !== origin) {
        previousOrigin=origin;
        previousQuery = current;
        topic.value = current;
        updatePrompt();
      }
    };
    selectEvidencePrompt = () => {
      choice.value = '9';
      syncCurrentQuery(true);
      topic.focus({preventScroll:true});
      get('model-prompts').scrollIntoView({block:'nearest'});
    };
    topic.addEventListener('input',updatePrompt);
    get('prompt-search').addEventListener('click', () => {
      const query = topic.value.trim();
      if (!query) return;
      if (query === searchQuery.value.trim()) {
        document.getElementById('sc-tab-search').click();
      } else {
        location.hash = '#skill-center/search';
        window.workbenchPrefillTopicLiterature(query);
      }
      document.getElementById('sc-search').requestSubmit();
      searchQuery.focus();
    });
    const promptById = new Map(prompts.map(prompt => [String(prompt.id), prompt]));
    let selectionVersion = 0;

    function updatePrompt() {
      const body = promptById.get(choice.value)?.body || '';
      const subject = topic.value.trim();
      get('prompt-search').disabled = !subject;
      promptText.value = body.replace('[当前查询]', () => subject ? JSON.stringify(subject) : '[填写本次靶点或研究问题]');
      const context = subject && window.workbenchQueryDescription?.(subject);
      if (context) promptText.value += '\n\n' + context;
      feedback.textContent = '';
      selectionVersion += 1;
    }

    function render() {
      const query = normalize(filter.value);
      const eligible = models.filter(model => kind.value === 'all' || kind.value === model.kind);
      const matches = matchModels(eligible,query,model=>({
        names:[model.name,...model.name.split(/\s*\/\s*/), ...(model.aliases || [])],
        text:[model.summary,model.state,typeNames[model.kind]].join(' ')
      }));
      const cards=document.createDocumentFragment();
      clear.hidden = !query && kind.value === 'all';
      status.textContent = matches.length ? matches.length + ' / '+models.length+' 个匹配入口' : '没有匹配入口。可试试模型简称或清空筛选。';
      for (const {item:model,reason} of matches) {
        const card = make('article', '', 'sc-record');
        card.dataset.modelName = model.name;
        const label = make('div','','aasa-title-row');
        label.append(make('h4', model.name),make('span',typeNames[model.kind] || '资源','aasa-kind'));
        card.append(label,
          make('p', [reason,model.state].filter(Boolean).join(' · '), 'sc-muted aasa-model-state'),
          make('p', model.summary)
        );
        const actions = make('div', '', 'sc-actions');
        for (const [label, href] of model.links) {
          const link = make('a', label + (href.startsWith('#') ? ' →' : ' ↗'));
          link.href = href;
          if (href.startsWith('https://')) {
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
          }
          actions.append(link);
        }
        for (const id of model.prompts) {
          const button = make('button', '查看提示词');
          button.type = 'button';
          button.dataset.aasaPrompt = id;
          actions.append(button);
        }
        card.append(actions);
        cards.append(card);
      }
      results.replaceChildren(cards);
    }

    for (const prompt of prompts) {
      const option = make('option', prompt.title);
      option.value = prompt.id;
      choice.append(option);
    }
    filter.addEventListener('input', render);
    kind.addEventListener('change', render);
    choice.addEventListener('change', updatePrompt);
    results.addEventListener('click', event => {
      const button = event.target.closest('[data-aasa-prompt]');
      if (!button) return;
      choice.value = button.dataset.aasaPrompt;
      updatePrompt();
      choice.focus();
    });
    get('prompt-copy').addEventListener('click', async () => {
      const version = selectionVersion;
      try {
        if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
        await navigator.clipboard.writeText(promptText.value);
        if (version === selectionVersion) feedback.textContent = '提示词已复制。';
      } catch {
        if (version !== selectionVersion || root.hidden || root.closest('section').hidden) return;
        promptText.focus();
        promptText.select();
        feedback.textContent = '提示词已选中，可按 Ctrl+C 复制。';
      }
    });
    choice.value = '9';
    syncCurrentQuery(true);
    render();
    initialized = true;
  }

  window.workbenchShowModelResources = openModels;
})();
