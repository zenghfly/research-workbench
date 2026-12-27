
(() => {
  'use strict';

  const LIMIT = 8;
  const TIMEOUT_MS = 18_000;
  const PROVIDERS = {
    dataset: { name: 'DataCite', run: dataCite },
    software: { name: 'GitHub', run: gitHub }
  };

  const asList = value => Array.isArray(value) ? value : [];
  function plain(value, max = 360) {
    if (typeof value !== 'string') return '';
    return value.replace(/<\/?[a-z][^>]*>/gi, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  }
  function asDOI(value) {
    let doi = String(value ?? '').trim().replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, '');
    try {
      if (/%[0-9a-f]{2}/i.test(doi)) doi = decodeURIComponent(doi);
    } catch {
      return '';
    }
    if (!/^10\.\d{4,9}\/[^\s\u0000-\u001f\u007f]+$/i.test(doi)) return '';
    return doi.split('/').some(part => part === '.' || part === '..') ? '' : doi.toLowerCase();
  }
  function encodeDOI(doi) {
    return doi.split('/').map(encodeURIComponent).join('/');
  }
  function yearOf(value) {
    return /^\d{4}/.exec(String(value ?? ''))?.[0] || '';
  }


  function providerError(errorType, message, details = {}) {
    return Object.assign(new Error(message), {errorType, ...details});
  }

  function retryAfterSeconds(header) {
    if (!header) return null;
    const raw = header.trim();
    if (/^\d+$/.test(raw)) {
      const seconds = Number(raw);
      return Number.isSafeInteger(seconds) ? seconds : null;
    }
    if (!/[a-z]/i.test(raw)) return null;
    const at = Date.parse(raw);
    return Number.isFinite(at) ? Math.max(0, Math.ceil((at - Date.now()) / 1000)) : null;
  }

  function httpError(response) {
    const status = response.status;
    let message = '资料库返回 HTTP ' + status + '。';
    if (status === 429) message = '请求频率受限（HTTP 429）。';
    if (status === 401 || status === 403) message = '资料库拒绝了此次访问（HTTP ' + status + '）。';
    const seconds = retryAfterSeconds(response.headers.get('Retry-After'));
    if (seconds !== null) message += '服务端建议 ' + seconds + ' 秒后重试。';
    else if (status === 429) message += '请稍后重试。';
    return providerError('http', message, {httpStatus:status, retryAfterSeconds:seconds});
  }

  function failureDetails(error) {
    const result = {errorType:error?.errorType || 'other'};
    if (error?.requestUrl) result.requestUrl = error.requestUrl;
    if (error?.httpStatus != null) result.httpStatus = error.httpStatus;
    if (error?.retryAfterSeconds != null) result.retryAfterSeconds = error.retryAfterSeconds;
    return result;
  }

  async function requestJson(url,signal,missing=false) {
    const timeout=TIMEOUT_MS;
    signal?.throwIfAborted();
    const controller = new AbortController();
    const abort = () => controller.abort(signal.reason);
    signal?.addEventListener('abort', abort, {once:true});
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await window.WBSearchPrivacy.fetch(url, {
        signal:controller.signal, credentials:'omit', referrerPolicy:'no-referrer'
      });
      if (response.status===403 && response.headers.get('x-ratelimit-remaining')==='0') {
        const deadline=Number(response.headers.get('x-ratelimit-reset'))*1000;
        const wait=deadline>Date.now()? Math.ceil((deadline-Date.now())/1000) : retryAfterSeconds(response.headers.get('Retry-After'));
        throw providerError('http','GitHub 请求频率受限（HTTP 403）。'+(wait===null?'请稍后重试。':'服务端建议 '+wait+' 秒后重试。'),
          {httpStatus:403,retryAfterSeconds:wait});
      }
      if (missing && response.status === 404) return null;
      if (!response.ok) throw httpError(response);
      return await response.json();
    } catch (error) {
      signal?.throwIfAborted();
      const reportError = err => Object.assign(err,{requestUrl:url});
      if (controller.signal.aborted) throw reportError(providerError('timeout', '查询超时（' + timeout / 1000 + ' 秒）。'));
      if (error instanceof SyntaxError) throw reportError(providerError('parse', '服务响应无法解析为 JSON。'));
      if (error instanceof TypeError) throw reportError(providerError('network', '网络连接失败，请检查网络或浏览器联网权限。'));
      throw reportError(error);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }

  function dataRecord(row) {
    const data = row?.attributes;
    if (data?.types?.resourceTypeGeneral !== 'Dataset') return null;
    const doi = asDOI(data.doi || row.id);
    const title = asList(data.titles).map(item => plain(item?.title, 510)).find(Boolean);
    if (!doi || !title) return null;
    const creators = asList(data.creators);
    const names = creators.slice(0, 6).map(item => plain(
      item?.name || [item?.givenName, item?.familyName].filter(Boolean).join(' '), 100
    )).filter(Boolean);
    const description = asList(data.descriptions).find(item => item?.descriptionType === 'Abstract');
    const rights = asList(data.rightsList).map(item => plain(item?.rightsIdentifier || item?.rights, 90)).find(Boolean);
    return {
      title, doi, pmid: '', url: 'https://doi.org/' + encodeDOI(doi),
      sources: ['DataCite'], kind: 'dataset',
      authors: names.join(', ') + (names.length && creators.length > 6 ? ' 等' : ''),
      journal: plain(data.publisher?.name || data.publisher, 160), year: yearOf(data.publicationYear),
      description: plain(description?.description), abstract:plain(description?.description,7500),
      topics:asList(data.subjects).map(item=>plain(item?.subject,120)).filter(Boolean).slice(0,30), license: rights || ''
    };
  }

  async function dataCite(query, signal) {
    const base = 'https://api.datacite.org/dois';
    if (query.doi) {
      const result = await requestJson(base + '/' + encodeDOI(query.doi), signal, true);
      const record = dataRecord(result?.data);
      return record?.doi === query.doi ? [record] : [];
    }
    // Escape query syntax so ordinary search terms are sent as text.
    const escaped = query.text.replace(/([+\-=!(){}\[\]^"~*?:\\/<>&|])/g, '\\$1');
    const params = new URLSearchParams({
      query: escaped,
      'resource-type-id': 'dataset',
      'page[size]': String(LIMIT),
      'disable-facets': 'true',
      'fields[dois]': 'doi,titles,creators,publicationYear,publisher,types,descriptions,rightsList,subjects'
    });
    const result = await requestJson(base + '?' + params, signal);
    if (!Array.isArray(result?.data)) throw providerError('parse', '返回的数据集结构无法读取。');
    return result.data.slice(0, LIMIT).map(dataRecord).filter(Boolean);
  }

  function repoRecord(row) {
    const name = plain(row?.full_name || row?.name, 160);
    if (!name || row.private || row.disabled) return null;
    let url;
    try {
      const candidate = new URL(row.html_url);
      if (candidate.origin !== 'https://github.com' || candidate.username || candidate.password ||
          !/^\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/?$/.test(candidate.pathname)) return null;
      url = candidate.origin + candidate.pathname.replace(/\/$/, '');
    } catch {
      return null;
    }
    const spdx = row.license?.spdx_id;
    const license = spdx && spdx !== 'NOASSERTION' ? plain(spdx, 90) : '';
    return {
      title: name, doi: '', pmid: '', url, sources: ['GitHub'], kind: 'software',
      authors: plain(row.owner?.login, 100), journal: plain(row.language, 50), year: yearOf(row.created_at),
      description: plain(row.description), license, archived:row.archived === true, fork:row.fork === true,
      topics:asList(row.topics).map(topic=>plain(topic,80)).filter(Boolean).slice(0,30)
    };
  }

  async function gitHub(query, signal) {
    const slug = query.text.match(/^(?:https?:\/\/github\.com\/)?([a-z0-9-]+\/[a-z0-9_.-]+)\/?$/i)?.[1];
    if (slug && !slug.split('/').some(part=>part === '.' || part === '..')) {
      const response = await requestJson('https://api.github.com/repos/'+slug,signal,true);
      const record = response && repoRecord(response);
      return record?.url.toLowerCase() === 'https://github.com/'+slug.toLowerCase() ? [record] : [];
    }
    const words = query.text.match(/[\p{L}\p{N}\p{M}_.+-]+/gu) || [];
    if (!words.some(word => /[\p{L}\p{N}]/u.test(word))) return [];
    const params = new URLSearchParams({
      q: words.join(' ') + ' in:name,description,topics is:public',
      per_page: String(LIMIT)
    });
    const result = await requestJson('https://api.github.com/search/repositories?' + params, signal);
    if (!Array.isArray(result?.items)) throw providerError('parse', '返回的项目结构无法读取。');
    return result.items.slice(0, LIMIT).map(repoRecord).filter(Boolean);
  }

  async function search(value, { signal, kinds = Object.keys(PROVIDERS) } = {}) {
    signal?.throwIfAborted();
    const text = String(value ?? '').trim().replace(/\s+/g, ' ');
    if (!text || text.length > 220) throw new Error('请输入 1–220 字的主题或 DOI。');
    const doi = asDOI(text);
    const chosen = [...new Set(kinds)].filter(kind => Object.hasOwn(PROVIDERS, kind))
      .filter(kind => !doi || kind === 'dataset').map(kind => PROVIDERS[kind]);
    const results = await Promise.allSettled(chosen.map(provider => provider.run({ text, doi }, signal)));
    signal?.throwIfAborted();
    const records = [];
    const reports = results.map((result, index) => {
      const name = chosen[index].name;
      if (result.status === 'rejected') {
        return { name, status: 'error', count: 0, ...failureDetails(result.reason), message: result.reason?.message || '查询失败。' };
      }
      records.push(...result.value);
      return { name, status: 'ok', count: result.value.length, message: '' };
    });
    return { records, reports };
  }

  window.WBResourceSearch = Object.freeze({ search });
})();
