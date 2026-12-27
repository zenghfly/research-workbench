(() => {
  'use strict';
  if (window.WBModelObservatory) return;

  const route = '#skill-center/models/observatory';
  const cacheKey = 'wb-model-observatory/v1';
  const sixHours = 6 * 60 * 60 * 1000;
  const retryInterval = 10 * 60 * 1000;
  const pageSize = 6;
  const attemptLabels = {ok:'读取成功',timeout:'超时','network-error':'无法连接',
    'http-error':'服务端返回错误','invalid-response':'返回内容无法解析'};
  const maxSaved = 100;
  const sourceNames = ['Europe PMC', 'Crossref', 'Hugging Face Hub'];
  const day = 86400000;
  const $ = id => document.getElementById(id);
  let snapshot = readSnapshot();
  let mode = 'cache';
  let reports = snapshot?.sources || [];
  let visibleCount = pageSize;
  let controller;
  let lastAttempt = Date.parse(snapshot?.lastAttemptAt || '') || 0;
  let preview, startSnapshot, activeSources = [], cooldownTimer;
  let storageFailed = false;
  let visible = false;
  let view, panel, ui, observer;

  function readSnapshot() {
    try {
      const value = JSON.parse(localStorage.getItem(cacheKey));
      const dated = date => typeof date === 'string' && Number.isFinite(Date.parse(date));
      const rows = list => Array.isArray(list) ? list.filter(row => row && typeof row === 'object' && !Array.isArray(row)) : [];
      const strings = list => Array.isArray(list) ? list.filter(text => typeof text === 'string') : [];
      if (value?.version !== 1 || (!dated(value.checkedAt) && !dated(value.lastAttemptAt))) return null;
      // Salvage valid records independently when an older or incomplete snapshot is read.
      const source = ref => sourceNames.includes(ref.source) && typeof ref.url === 'string' &&
        /^https:\/\//i.test(ref.url) && (!ref.doi || typeof ref.doi === 'string');
      const items = [];
      for (const item of rows(value.items).slice(0,maxSaved)) {
        if (typeof item.name !== 'string' || !item.name.trim()) continue;
        const refs = rows(item.sources).filter(source).slice(0,6);
        if (!source(item) && !refs.length) continue;
        items.push({...item, id:typeof item.id === 'string' ? item.id : item.name,
          aliases:strings(item.aliases), uses:strings(item.uses), sources:refs,
          seenAt:dated(item.seenAt) ? item.seenAt : (dated(value.checkedAt) ? value.checkedAt : value.lastAttemptAt),
          capabilityRank:item.capabilityRank===0 ? 0 : 1});
      }
      const sources = rows(value.sources).filter(row=>sourceNames.includes(row.name))
        .map(row=>({...row, checks:rows(row.checks).map(check=>({...check,attempts:rows(check.attempts)}))}));
      const validDay = text => dated(text) && new Date(text).toISOString().slice(0,10) === text;
      if (!validDay(value.from) || !validDay(value.to) || Date.parse(value.from)>Date.parse(value.to)) {
        delete value.from;
        delete value.to;
      }
      return {...value,items,sources};
    } catch { /* Storage may be disabled for local files. */ }
    return null;
  }

  function node(tag, text, cls) {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  }

  function dateTime(value) {
    if (!value) return '尚无记录';
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '尚无记录';
    return new Intl.DateTimeFormat('zh-CN', {
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
    }).format(date);
  }

  function knownNames() {
    return window.WBModelInventory?.names() || [];
  }

  function normalized(name) {
    return String(name || '').normalize('NFKC').trim().toLowerCase().replace(/[\s_\-‐‑–—]/g, '');
  }

  function aliases(item) {
    return [item.name, ...(Array.isArray(item.aliases) ? item.aliases : [])].map(normalized).filter(Boolean);
  }

  function excludeKnown(items) {
    const known = new Set(knownNames().map(normalized));
    return items.filter(item => item?.name && !aliases(item).some(name => known.has(name)) &&
      window.WBModelDiscovery?.cachedCandidateEligible?.(item)!==false);
  }

  function sourcesOf(item) {
    return Array.isArray(item.sources) && item.sources.length ? item.sources : [item];
  }

  function sameCandidate(old, item) {
    if (old.category !== item.category) return false;
    const repositories = row => sourcesOf(row).filter(s => s.source === 'Hugging Face Hub').map(s => s.url);
    const before = repositories(old), after = repositories(item);
    const papers = row => sourcesOf(row).filter(s=>s.source!=='Hugging Face Hub');
    const oldPapers=papers(old), newPapers=papers(item);
    if (oldPapers.length && newPapers.length) {
      return oldPapers.some(a=>newPapers.some(b=>a.url===b.url ||
        (a.doi && b.doi ? a.doi.toLowerCase()===b.doi.toLowerCase() : a.title && a.title===b.title)));
    }
    if (before.length && after.length) return before.some(url => after.includes(url));
    if (old.id?.startsWith('paper:') || item.id?.startsWith('paper:')) return false;
    if (old.id && item.id && old.id === item.id) return true;
    if (old.id?.startsWith('repo:') || item.id?.startsWith('repo:')) return false;
    const names = new Set(aliases(item));
    return aliases(old).some(name => names.has(name));
  }

  function mergeItems(prior, found, checkedAt) {
    const remaining = excludeKnown(prior);
    const updated = [];
    for (const item of excludeKnown(found)) {
      const matches = remaining.filter(prev => sameCandidate(prev, item));
      const previous = matches.length === 1 ? matches[0] : null;
      if (previous) remaining.splice(remaining.indexOf(previous), 1);
      const retainCapability = previous && (previous.capabilityRank ?? 1) < (item.capabilityRank ?? 1);
      const primary = retainCapability ? previous : item;
      const primarySeenAt = retainCapability ? previous.primarySeenAt || previous.seenAt : checkedAt;
      const byUrl = new Map();
      if (retainCapability) {
        const original = sourcesOf(previous).find(source => source.url === primary.url);
        if (original) byUrl.set(original.url, original);
      }
      for (const source of sourcesOf(item)) {
        if (!byUrl.has(source.url)) byUrl.set(source.url, {...source, seenAt: checkedAt});
      }
      for (const source of previous ? sourcesOf(previous) : []) {
        if (!byUrl.has(source.url)) byUrl.set(source.url, source);
      }
      updated.push({...primary, id: item.id, aliases: [...new Set([item.name, ...(item.aliases || []),
        ...(previous ? [previous.name, ...(previous.aliases || [])] : [])])],
        sources: [...byUrl.values()].slice(0, 6), primarySeenAt, seenAt: checkedAt});
    }
    return updated.concat(remaining).sort((a, b) => (a.capabilityRank ?? 1) - (b.capabilityRank ?? 1) ||
      String(b.date).localeCompare(String(a.date)) || b.seenAt.localeCompare(a.seenAt) ||
      a.name.localeCompare(b.name)).slice(0, maxSaved);
  }

  function sourceLink(source) {
    const label = [source.source, source.title].filter(Boolean).join(' · ') || '查看来源';
    try {
      const url = new URL(source.url);
      if (url.protocol === 'https:' && !url.username && !url.password) {
        const a = node('a', label);
        a.href = url.href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        return a;
      }
    } catch { /* A record may have no public link. */ }
    return node('span', label);
  }

  // Hand off a public query to the human-readable webpage only after a click.
  function fallbackLink(provider, address) {
    if (!window.WBSearchPrivacy.isPublic) return null;
    const rule = {
      'Europe PMC':['www.ebi.ac.uk','query','https://europepmc.org/search','query','在 Europe PMC 网页核查'],
      'Crossref':['api.crossref.org','query.bibliographic','https://search.crossref.org/','q','用此关键词查 Crossref'],
      'Hugging Face Hub':['huggingface.co','filter','https://huggingface.co/models','filter','在模型库查此标签']
    }[provider];
    if (!Array.isArray(rule) || address.hostname !== rule[0]) return null;
    const text=address.searchParams.get(rule[1]);
    if (!text || text.length>1024) return null;
    const url=new URL(rule[2]);
    url.searchParams.set(rule[3],text);
    return sourceLink({url:url.href,title:rule[4]});
  }

  function card(item, displayed) {
    const el = node('article', null, 'wbmo-card');
    el.dataset.wbmoItem = item.id;
    const title = node('h5', item.name);
    const meta = [item.category, item.basis, item.source === 'Hugging Face Hub' && item.title,
      item.date && (item.dateLabel || '来源日期') + ' ' + item.date];
    if (mode === 'cache' || item.seenAt < (displayed.roundStartedAt || displayed.checkedAt)) meta.push('缓存于 ' + dateTime(item.seenAt));
    if (item.primarySeenAt && item.primarySeenAt !== item.seenAt) meta.push('能力摘录保存于 ' + dateTime(item.primarySeenAt));
    const fields = node('dl', null, 'wbmo-fields');
    fields.append(node('dt', item.capabilityRank === 1 ? '待核能力' : '公开能力'), node('dd', item.capability));
    const uses = node('dd');
    const list = node('ul');
    for (const use of item.uses || []) list.append(node('li', use));
    uses.append(list);
    fields.append(node('dt', '工作台用途'), uses);
    const details = node('details', null, 'wbmo-evidence');
    const sources = sourcesOf(item);
    details.append(node('summary', '证据摘录与来源（' + sources.length + '）'));
    if (sources.some(s=>s.source==='Hugging Face Hub') && sources.some(s=>s.source!=='Hugging Face Hub')) {
      details.append(node('p','仓库按模型名称和主题关联。请通过论文给出的仓库地址确认是否为作者实现。','wbmo-meta'));
    }
    fields.append(node('dt','获取与使用'),node('dd','可查：已登记来源。可下载：权重或数据文件待核。许可：须核对发布方条款。本平台运行：尚未登记执行适配器。'));
    for (const source of sources) {
      const ref = node('div', null, 'wbmo-ref');
      if (source.evidence) ref.append(node('blockquote', source.evidence));
      ref.append(sourceLink(source));
      if (source.evidenceUrl && source.evidenceUrl !== source.url) {
        ref.append(' · ',sourceLink({url:source.evidenceUrl,title:'查看模型卡原文'}));
      }
      const dates = [source.recordType,source.date && (source.dateLabel || '来源日期') + ' ' + source.date];
      if (source.seenAt && source.seenAt !== item.seenAt) dates.push('缓存于 ' + dateTime(source.seenAt));
      ref.append(node('p', dates.filter(Boolean).join(' · '), 'wbmo-meta'));
      details.append(ref);
    }
    el.append(title, node('p', meta.filter(Boolean).join(' · '), 'wbmo-meta'), fields, details);
    return el;
  }

  function render() {
    if (!ui) return;
    const displayed = preview || snapshot;
    const items = excludeKnown(displayed?.items || []);
    const shownReports = preview?.sources || reports;
    const partial = shownReports.some(row => row.status !== 'ok');
    const cached = items.length ? '可阅读此前保存的 ' + items.length + ' 个候选。' : '当前没有已保存的候选。';
    let status;
    if (!window.WBSearchPrivacy.isPublic) status = '仅本地模式。' + cached;
    else if (mode === 'loading') {
      const pending=activeSources.filter(name=>!preview?.finished?.includes(name));
      status=(preview ? '部分来源已返回。' : '') + (pending.length ? '正在查询 '+pending.join('、')+'。' : '正在合并结果。') +
        (items.length ? '当前可阅读 '+items.length+' 个候选。' : '');
    }
    else if (mode === 'stopped') status = '已停止查询，未完成的来源可单独补查。' + cached;
    else if (mode === 'offline') status = '当前离线。' + cached;
    else if (mode === 'failed') status = '本次未能读取公开来源。' + cached;
    else if (mode === 'unavailable') status = '在线检索组件尚未就绪。' + cached;
    else if (mode === 'live') {
      const hits = snapshot.foundCount;
      const historic = items.filter(item => item.seenAt < (snapshot.roundStartedAt || snapshot.checkedAt)).length;
      status = (partial ? '部分来源取得结果。' : '在线检查完成。') +
        (hits ? '本轮保留 ' + hits + ' 个目录外候选。' : '本次已读范围内没有目录外候选。');
      if (historic) status += '另有 ' + historic + ' 个历史候选。';
    } else if (snapshot?.checkedAt) status = '正在阅读上次' + (partial ? '部分检查' : '在线检查') + '的缓存。' + cached;
    else status = reports.length ? '上次检查尚未取得候选，可在来源状态中单独重试。' : '尚未检查公开来源。';
    ui.status.textContent = status;
    ui.time.textContent = (snapshot?.lastAttemptAt ? '上次发起查询 '+dateTime(snapshot.lastAttemptAt)+' · ' : '') + '最近取得来源 ' + (snapshot ? dateTime(snapshot.checkedAt) : '尚无记录') +
      ' · 上次完整检查 ' + (snapshot?.lastComplete ? dateTime(snapshot.lastComplete) : '尚无记录');
    if (snapshot?.from && snapshot?.to) ui.time.textContent += ' · 已保存检索范围 ' + snapshot.from + ' 至 ' + snapshot.to;
    if (items.length === maxSaved) ui.time.textContent += ' · 最多保存 ' + maxSaved + ' 个候选';
    ui.storage.hidden = !storageFailed;
    const coolingAll=sourceNames.every(name=>shownReports.some(row=>row.name===name && Date.parse(row.retryAt)>Date.now()));
    ui.refresh.disabled = coolingAll || mode === 'loading' || navigator.onLine===false || !window.WBSearchPrivacy.isPublic;
    ui.refresh.textContent = mode === 'loading' ? '正在检查…' : '立即刷新';
    ui.stop.hidden = mode !== 'loading';
    if (!ui.stop.hidden) ui.stop.textContent='停止查询（已返回 '+(preview?.finished.length || 0)+' / '+activeSources.length+'）';
    const expanded = new Set([...ui.reportList.querySelectorAll('details[open]')].map(details=>details.parentElement.dataset.source));
    ui.reports.hidden = !shownReports.length;
    ui.reportList.replaceChildren(...shownReports.map(row => {
      const label = {ok:'读取成功',partial:'部分成功',error:'读取失败',interrupted:'查询已中止'}[row.status] || '状态未知';
      const entry=node('li', row.name+' · '+label+(row.message?'。'+row.message:''));
      entry.dataset.source=row.name;
      if (Array.isArray(row.checks) && row.checks.length) {
        const details=node('details');
        details.open=expanded.has(row.name);
        details.append(node('summary','实际查询与返回'));
        for (const check of row.checks) {
          let address;
          try {address=new URL(check.url);} catch {continue;}
          if (address.protocol!=='https:') continue;
          const query=['query','query.bibliographic','filter'].map(k=>address.searchParams.get(k)).filter(Boolean).join(' · ');
          const result=check.error || ('返回 '+check.rows+' 条，初筛通过 '+check.matched+' 条');
          const line=node('p');
          line.append(node('span',query+' · '+result+' '),sourceLink({url:address.href,title:'查看请求'}));
          const manual=check.error && fallbackLink(row.name,address);
          if (manual) {
            if (row.checks.length===1) entry.append(' ',manual);
            else line.append(' · ',manual);
          }
          details.append(line);
          if (check.coverage) details.append(node('p',check.coverage,'wbmo-meta'));
          for (const [i,attempt] of (check.attempts || []).entries()) {
            const readings=['第 '+(i+1)+' 次',attemptLabels[attempt.status] || '请求已结束'];
            if (attempt.http) readings.push('HTTP '+attempt.http);
            if (Number.isFinite(attempt.elapsedMs)) readings.push((attempt.elapsedMs/1000).toFixed(1)+' 秒');
            const info=node('p',readings.join(' · ')+' ','wbmo-meta');
            if (attempt.url) info.append(sourceLink({url:attempt.url,title:'查看此请求'}));
            details.append(info);
          }
        }
        entry.append(details);
      }
      if (row.status!=='ok' && sourceNames.includes(row.name)) {
        const retry=node('button','重试 '+row.name);
        retry.type='button';
        retry.dataset.wbmoRetry=row.name;
        const until=Date.parse(row.retryAt || '');
        retry.disabled=!!controller || !window.WBSearchPrivacy.isPublic || navigator.onLine===false || until>Date.now();
        if (until>Date.now()) entry.append(node('p','来源要求在 '+dateTime(row.retryAt)+' 后重试。','wbmo-meta'));
        retry.addEventListener('click',()=>refresh(true,row.name));
        entry.append(retry);
      }
      return entry;
    }));
    clearTimeout(cooldownTimer);
    const next=shownReports.map(row=>Date.parse(row.retryAt || '')).filter(t=>t>Date.now()).sort((a,b)=>a-b)[0];
    if (visible && next) cooldownTimer=setTimeout(render,Math.min(2147483647,next-Date.now()+50));
    renderCandidates(displayed,items);
  }

  function renderCandidates(displayed = preview || snapshot,items = excludeKnown(displayed?.items || [])) {
    const source = ui.source.value;
    ui.clear.hidden = !ui.query.value && !source && !ui.identified.checked;
    const eligible = items.filter(item=>(!ui.identified.checked || item.capabilityRank === 0) &&
      (!source || sourcesOf(item).some(ref=>ref.source===source)));
    const matches = window.WBModelInventory.matchModels(eligible,ui.query.value,item=>{
      const refs=sourcesOf(item).filter(ref=>!source || ref.source===source);
      return {names:[item.name,...(item.aliases||[]),...refs.map(ref=>ref.doi).filter(Boolean)],
        text:[item.category,item.capability,...refs.flatMap(ref=>[ref.title,ref.recordType,ref.evidence])].join(' ')};
    });
    ui.matchCount.textContent = items.length ? (matches.length ? '当前筛选显示 ' + matches.length + ' / ' + items.length + ' 个候选。' :
      '已有 ' + items.length + ' 个候选，当前筛选无匹配。可清空关键词或切换来源。') : '';
    const openedCards=new Set([...ui.list.querySelectorAll('details[open]')].map(d=>d.closest('article').dataset.wbmoItem));
    ui.list.replaceChildren(...matches.slice(0, visibleCount).map(({item})=>{
      const el=card(item,displayed);
      if (openedCards.has(item.id)) el.querySelector('details').open=true;
      return el;
    }));
    ui.more.hidden = matches.length <= visibleCount;
    ui.more.textContent = '显示更多候选（已显示 ' + Math.min(matches.length, visibleCount) + ' / ' + matches.length + '）';
  }

  function save(next) {
    snapshot=next;
    reports=next.sources;
    lastAttempt=Date.parse(next.lastAttemptAt);
    try {localStorage.setItem(cacheKey,JSON.stringify(next));storageFailed=false;}
    catch {storageFailed=true;}
  }

  function unfinished(part, names, status, message) {
    const {finished,...saved}=part;
    const sources=new Map(saved.sources.map(row=>[row.name,row]));
    for (const name of names.filter(name=>!finished.includes(name))) {
      sources.set(name,{name,status,message});
    }
    return {...saved,sources:sourceNames.map(name=>sources.get(name)).filter(Boolean)};
  }

  function cancelRefresh(nextMode) {
    controller?.abort();
    const partial = preview || (nextMode === 'stopped' && startSnapshot);
    if (controller && partial) save(unfinished(partial,activeSources,'interrupted','可单独补查本来源。'));
    controller=null;
    startSnapshot=null;
    preview=null;
    activeSources=[];
    lastAttempt=Date.parse(snapshot?.lastAttemptAt || '') || 0;
    mode=nextMode;
  }

  async function refresh(force = false, sourceName = '') {
    if (!window.WBSearchPrivacy.isPublic) {cancelRefresh('cache');render();return;}
    if (controller) return;
    if (navigator.onLine === false) {mode='offline';render();return;}
    const now = new Date();
    const start = now.toISOString();
    const incomplete=reports.filter(row=>row.status!=='ok');
    if (!force && now-Math.max(lastAttempt, Date.parse(snapshot?.checkedAt || '') || 0) < (incomplete.length?retryInterval:sixHours)) {render();return;}
    if (!window.WBModelDiscovery?.scan || !window.WBModelInventory?.names) {mode='unavailable';render();return;}
    const warmPartial=!force && incomplete.length && now-Date.parse(snapshot?.roundStartedAt || snapshot?.checkedAt)<sixHours;
    const resume=!!sourceName || !!warmPartial;
    const desired=sourceName?[sourceName]:warmPartial?incomplete.map(row=>row.name):sourceNames;
    const permitted=sourceNames.filter(name=>desired.includes(name) &&
      !reports.some(row=>row.name===name && Date.parse(row.retryAt)>now.getTime()));
    if (!permitted.length) {render();return;}
    const from=resume?snapshot?.from:null;
    const to=resume?snapshot?.to:null;
    const span=from && to ? Math.round((Date.parse(to)-Date.parse(from))/day)+1 : 180;
    const base=snapshot;
    const roundStartedAt=resume?(base?.roundStartedAt || base?.checkedAt || start):start;
    const retained=reports.filter(row=>resume || !permitted.includes(row.name));
    const job=new AbortController();
    controller=job;
    activeSources=permitted;
    mode='loading';
    render();
    function combine(result) {
      const bySource=new Map(retained.map(row=>[row.name,row]));
      for (const row of result.sources) bySource.set(row.name,{...row,checkedAt:result.checkedAt});
      const sources=sourceNames.map(name=>bySource.get(name)).filter(Boolean);
      const acquired=result.sources.some(row=>row.status==='ok' || row.status==='partial');
      const items=mergeItems(base?.items || [],result.candidates,result.checkedAt);
      return {version:1,sources,items,roundStartedAt,from:result.from,to:result.to,
        lastAttemptAt:start,checkedAt:acquired?result.checkedAt:(base?.checkedAt || ''),
        foundCount:items.filter(item=>item.seenAt>=roundStartedAt).length,
        lastComplete:sources.length===sourceNames.length && sources.every(row=>row.status==='ok') ?
          result.checkedAt : (base?.lastComplete || '')};
    }
    startSnapshot={...combine({sources:[],candidates:[],checkedAt:start,
      from:from || new Date(now-(span-1)*day).toISOString().slice(0,10),to:to || start.slice(0,10)}),finished:[]};
    try {
      const result=await window.WBModelDiscovery.scan({known:knownNames(),signal:job.signal,now,sources:permitted,
        rangeEnd:to || undefined,days:span,onProgress(part){
          if (controller!==job || job.signal.aborted) return;
          preview={...combine(part),finished:part.sources.map(row=>row.name)};
          render();
        }});
      if (controller!==job || job.signal.aborted) return;
      save(combine(result));
      mode=reports.every(row=>row.status==='error')?'failed':(visible?'live':'cache');
    } catch {
      if (!job.signal.aborted) {
        const partial=preview || startSnapshot;
        save(unfinished(partial,permitted,'error','查询未完成，可单独重试。'));
        mode=reports.every(row=>row.status==='error')?'failed':'live';
      }
    } finally {
      if (controller===job) {controller=null;preview=null;startSnapshot=null;activeSources=[];render();}
    }
  }

  function build(view) {
    const root = node('section', null, 'sc-surface wbmo');
    root.id = 'wb-model-observatory';
    root.setAttribute('aria-labelledby', 'wbmo-title');
    const heading = node('h3', '激酶注释与新模型');
    heading.id = 'wbmo-title';
    heading.tabIndex = -1;
    const kinome = node('div', null, 'wbmo-kinome');
    window.WBKinomeResource?.mount(kinome);
    const discovery = node('section', null, 'wbmo-discovery');
    const header = node('div', null, 'wbmo-heading');
    const title = node('h4', '公开模型发现');
    const refreshButton = node('button', '立即刷新');
    refreshButton.type = 'button';
    refreshButton.addEventListener('click', () => refresh(true));
    header.append(title, refreshButton);
    const intro = node('p', '从公开论文和模型卡查找目录外的科研模型，按原文整理能力和阅读用途。各来源独立返回，先完成的结果可立即阅读。展开检索来源状态可补查单个来源。完整检查后 6 小时内复用缓存。');
    const status = node('p', null, 'wbmo-status');
    status.setAttribute('role', 'status');
    const progress = node('div', null, 'wbmo-progress');
    const stop = node('button', '停止查询');
    stop.type = 'button';
    stop.hidden = true;
    stop.setAttribute('aria-label','停止模型发现');
    stop.addEventListener('click',()=>{
      if (!controller) return;
      cancelRefresh('stopped');
      render();
      sourceReports.open = true;
      refreshButton.focus({preventScroll:true});
    });
    progress.append(status,stop);
    const time = node('p', null, 'wbmo-meta');
    const storage = node('p', '浏览器未能持久保存本次结果，本页仍可阅读。', 'wbmo-meta');
    const sourceReports = node('details', null, 'wbmo-report');
    const reportList = node('ul');
    sourceReports.append(node('summary', '检索来源状态'), reportList);
    const list = node('div', null, 'wbmo-list');
    const controls=node('div',null,'wbmo-filters');
    const query=node('input');
    query.type='search';query.placeholder='模型名、任务或 DOI';query.maxLength=240;
    const source=node('select');
    for(const name of ['','Europe PMC','Crossref','Hugging Face Hub']) {
      const option=node('option',name || '全部来源');option.value=name;source.append(option);
    }
    const identified=node('input');identified.type='checkbox';
    for(const [label,field] of [['筛选已取得的候选',query],['来源',source],['仅看有任务摘录的候选',identified]]) {
      const holder=node('label');
      if(field===identified) holder.append(field,' '+label);
      else holder.append(label+' ',field);
      controls.append(holder);
      field.addEventListener(field===query?'input':'change',()=>{visibleCount=pageSize;renderCandidates();});
    }
    const clear=node('button','清除筛选');
    clear.type='button';
    clear.addEventListener('click',()=>{
      query.value='';source.value='';identified.checked=false;visibleCount=pageSize;
      renderCandidates();
      query.focus({preventScroll:true});
    });
    controls.append(clear);
    const matchCount=node('p',null,'wbmo-meta');
    matchCount.setAttribute('role','status');
    const more = node('button');
    more.type = 'button';
    more.addEventListener('click', () => {
      const oldCount = visibleCount;
      visibleCount += pageSize;
      renderCandidates();
      const firstNew = ui.list.children[oldCount]?.querySelector('h5');
      if (firstNew) {firstNew.tabIndex = -1; firstNew.focus();}
    });
    discovery.append(header, intro, progress, time, storage, sourceReports, controls,matchCount,list, more);
    root.append(heading, window.WBSearchPrivacy.controls(), kinome, discovery);
    view.append(root);
    return {root, heading, kinome, refresh: refreshButton, stop, clear, status, time, storage,query,source,identified,matchCount,
      reports: sourceReports, reportList, list, more};
  }

  function visibilityChanged() {
    const next = !!view && !view.hidden && !panel.hidden && location.hash.split('/')[0] === '#skill-center';
    if (!next) {
      if (visible) {
        cancelRefresh('cache');
        clearTimeout(cooldownTimer);
        window.WBKinomeResource?.cancel?.();
      }
      visible = false;
      return;
    }
    if (visible) return;
    visible = true;
    if (!ui.kinome.firstElementChild) window.WBKinomeResource?.mount(ui.kinome);
    refresh();
  }

  let anchorFrame=0;
  function open() {
    if (location.hash !== route) {location.hash = route; return;}
    if (view?.hidden) $('sc-tab-models')?.click();
    cancelAnimationFrame(anchorFrame);
    anchorFrame=requestAnimationFrame(() => {
      if (location.hash !== route || !ui || view.hidden || panel.hidden) return;
      ui.heading.focus({preventScroll:true});
      ui.root.scrollIntoView({block:'start',behavior:'instant'});
    });
  }

  function mount() {
    const homeLinks = document.querySelector('#research-map .home-flow-related');
    if (homeLinks && !homeLinks.querySelector('a[href="' + route + '"]')) {
      const link = node('a', 'AlphaFold Kinome 与新模型 ↗');
      link.href = route;
      homeLinks.append(link);
    }
    const nextView = $('sc-view-models');
    if (!nextView) return;
    if (view !== nextView || !ui?.root.isConnected) {
      observer?.disconnect();
      view = nextView;
      panel = $('skill-center');
      ui = build(view);
      visible = false;
      observer = new MutationObserver(visibilityChanged);
      observer.observe(view, {attributes: true, attributeFilter: ['hidden']});
      observer.observe(panel, {attributes: true, attributeFilter: ['hidden']});
      render();
    }
    visibilityChanged();
    if (location.hash === route) open();
  }

  window.WBModelObservatory = Object.freeze({mount, open});
  window.addEventListener('hashchange', mount);
  document.addEventListener('click', event => {
    const a = event.target.closest?.('a');
    if (a?.getAttribute('href') === route && location.hash === route &&
        !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) open();
  });
  window.addEventListener('wb-search-privacy-change',()=>{
    if(!window.WBSearchPrivacy.isPublic) cancelRefresh('cache');
    render();
  });
  window.addEventListener('online', () => {if (visible) refresh(mode === 'offline');});
  window.addEventListener('offline', () => {
    cancelRefresh('offline');
    render();
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, {once: true});
  else mount();
})();
