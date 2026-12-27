(() => {
  'use strict';

  const panelLink = '#data-validation/platform-maintenance';
  const manifestId = 'platform-release-manifest';
  const endpoints = {platform:'/api/v1/platform', schema:'/api/v1/openapi.json'};
  const fileLimit = 512 * 1024;
  const capabilityNames = {
    'artifact.list':'列出共享工件', 'artifact.download':'下载共享工件', 'artifact.upload':'上传共享工件',
  };

  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function button(label) {
    const node = el('button', label);
    node.type = 'button';
    return node;
  }

  function link(label, hash, className = 'dv-anchor') {
    const node = el('a', label, className);
    node.href = hash;
    return node;
  }

  function titled(title, ...content) {
    const block = el('section', undefined, 'wpp-block');
    block.append(el('h4', title), ...content);
    return block;
  }

  function putValues(node, pairs) {
    node.replaceChildren();
    for (const [name, value, code] of pairs) {
      const row = el('div');
      const description = el('dd');
      description.append(code ? el('code', value) : document.createTextNode(value));
      row.append(el('dt', name), description);
      node.append(row);
    }
  }

  function readRelease(value) {
    if (!value || value.schema !== 'workbench.release/v1' || value.schema_version !== 1 ||
        typeof value.version !== 'string' || !value.version.trim() || value.version.length > 120 ||
        typeof value.notes !== 'string' || value.notes.length > 2400 ||
        typeof value.source_sha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(value.source_sha256)) return null;
    if (value.released_at !== null && (typeof value.released_at !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}T[\d:.]+(?:Z|\+00:00)$/u.test(value.released_at) || !Number.isFinite(Date.parse(value.released_at)))) return null;
    return value;
  }

  function download(content, name) {
    const objectId = URL.createObjectURL(new Blob([content], {type:'application/json;charset=utf-8'}));
    const action = el('a');
    action.href = objectId;
    action.download = name;
    document.body.append(action);
    action.click();
    action.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectId),5000);
  }

  class InterfaceError extends Error {}

  async function readEndpoint(path) {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 7000);
    try {
      const response = await fetch(path, {method:'GET', mode:'same-origin', credentials:'same-origin',
        redirect:'error', cache:'no-store', headers:{Accept:'application/json'}, signal:abort.signal});
      if ([401,403].includes(response.status)) throw new InterfaceError(`服务器返回 ${response.status}。请通过当前服务的访问入口完成认证。`);
      if (!response.ok) throw new InterfaceError(`当前服务器返回 ${response.status}，本次未能取得接口数据。`);
      const declaredType = response.headers.get('content-type') ?? '';
      if (!/(?:^|\/)json(?:\s*;|$)|\+json(?:\s*;|$)/iu.test(declaredType)) throw new InterfaceError('当前地址返回的内容类型与工作台接口不符。');
      if (Number(response.headers.get('content-length')) > fileLimit) throw new InterfaceError('接口文件超过 512 KiB，无法在面板读取。');
      if (!response.body) throw new InterfaceError('接口响应缺少 JSON 内容。');
      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
      let bytes = 0;
      let raw = '';
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        bytes += chunk.value.byteLength;
        if (bytes > fileLimit) {
          abort.abort();
          throw new InterfaceError('接口文件超过 512 KiB，读取已结束。');
        }
        raw += decoder.decode(chunk.value,{stream:true});
      }
      raw += decoder.decode();
      try { return {raw,value:JSON.parse(raw.replace(/^\uFEFF/u,''))}; }
      catch { throw new InterfaceError('接口返回了无法读取的 JSON。'); }
    } catch (error) {
      if (error instanceof InterfaceError) throw error;
      if (error.name === 'AbortError') throw new InterfaceError('本次请求超时。请查看工作台服务器状态后重试。');
      throw new InterfaceError('本次未能连接当前服务器的工作台接口。');
    } finally { clearTimeout(timer); }
  }

  function validServer(response) {
    const platform = response?.platform;
    const identifiers = values => Array.isArray(values) && values.length <= 64 &&
      values.every(value=>typeof value === 'string' && /^[a-z][a-z0-9._-]{0,63}$/u.test(value));
    return response?.service === 'research-workbench' && response.api_version === 1 &&
      platform?.contract === 'workbench.exchange/v1' && platform.deployment === 'server' &&
      identifiers(platform.capabilities) && identifiers(platform.shareable_artifact_kinds) &&
      Number.isSafeInteger(platform.max_artifact_bytes) && platform.max_artifact_bytes > 0 &&
      platform.openapi === endpoints.schema;
  }

  function mount() {
    const data = document.getElementById('data-validation');
    const body = data?.querySelector('.dv-body');
    if (!body || document.getElementById('platform-maintenance')) return;

    const section = el('section', undefined, 'dv-card wpp-panel');
    section.id = 'platform-maintenance';
    section.tabIndex = -1;
    section.setAttribute('aria-labelledby','wpp-title');
    const header = el('header', undefined, 'wpp-header');
    const headline = el('h3','平台与更新');
    headline.id = 'wpp-title';
    header.append(headline, el('p','查看当前打开的构建、服务器实际提供的共享能力以及接口文档。'));

    const manifestText = document.getElementById(manifestId)?.textContent ?? '';
    let release = null;
    if (manifestText.length <= 16_384 && new TextEncoder().encode(manifestText).byteLength <= 16_384) {
      try { release = readRelease(JSON.parse(manifestText)); }
      catch { /* The build panel can show an absent or malformed manifest. */ }
    }
    const releaseFields = el('dl', undefined, 'wpp-facts');
    const releaseText = el('p', undefined, 'wpp-note');
    const saveBuild = button('下载构建清单 JSON');
    saveBuild.disabled = !release;
    if (release) {
      putValues(releaseFields, [
        ['构建版本',release.version],
        ['发布日期',release.released_at ? new Date(release.released_at).toISOString().slice(0, 10) + '（UTC）' : '待发布 · 构建预览'],
        ['构建指纹',release.source_sha256,true],
      ]);
      releaseText.textContent = release.notes || '此构建清单未列出更新说明。';
      saveBuild.addEventListener('click',()=>download(manifestText,'工作台_构建清单.json'));
    } else {
      putValues(releaseFields,[['构建版本','未读取到有效的嵌入清单']]);
      releaseText.textContent = '打开带随附发布清单的工作台版本后可查看日期和构建指纹。';
    }
    const build = titled('当前文件的发布记录', releaseFields, releaseText);
    if (release) build.append(el('p','构建指纹对应写入发布清单前的 HTML。','wpp-muted'));
    build.append(saveBuild);

    const status = el('p',undefined,'wpp-status');
    status.setAttribute('role','status');
    status.id = 'wpp-connection-status';
    const canCheck = location.protocol === 'https:' || location.protocol === 'http:';
    status.textContent = canCheck ? '尚未检查当前站点的工作台接口。' : '当前为文件模式。可查看构建清单及使用本地数据工具。';
    const check = button('检查当前服务');
    check.disabled = !canCheck;
    const downloadLive = button('下载服务元数据 JSON');
    downloadLive.disabled = true;
    const downloadSpec = button('下载 OpenAPI JSON');
    downloadSpec.disabled = !canCheck;
    const serviceFields = el('dl',undefined,'wpp-facts');
    serviceFields.hidden = true;
    const capabilityList = el('ul', undefined, 'wpp-capabilities');
    capabilityList.hidden = true;
    const difference = el('p',undefined,'wpp-note');
    difference.hidden = true;
    const serviceActions = el('div',undefined,'wpp-actions');
    serviceActions.append(check,downloadLive,downloadSpec);
    const service = titled('当前服务器的能力', status, serviceActions, serviceFields, difference, capabilityList);
    let verified = null;
    let busy = false;

    function setBusy(flag) {
      busy = flag;
      check.disabled = !canCheck || flag;
      downloadSpec.disabled = !canCheck || flag;
      downloadLive.disabled = !verified || flag;
      serviceActions.setAttribute('aria-busy',String(flag));
    }

    check.addEventListener('click', async () => {
      if (busy || !canCheck) return;
      verified = null;
      setBusy(true);
      status.dataset.state = 'checking';
      status.textContent = `正在读取 ${endpoints.platform}。`;
      serviceFields.hidden = capabilityList.hidden = difference.hidden = true;
      try {
        const record = await readEndpoint(endpoints.platform);
        if (!validServer(record.value)) throw new InterfaceError('接口已响应，返回结构与当前工作台版本不兼容。');
        verified = record.raw;
        const {platform,release:activeRelease} = record.value;
        const receivedRelease = readRelease(activeRelease);
        const bytes = platform.max_artifact_bytes;
        const fileSize = `${new Intl.NumberFormat('zh-CN').format(bytes)} 字节（${(bytes/1024**2).toLocaleString('zh-CN',{maximumFractionDigits:2})} MiB）`;
        const fields = [
          ['接口版本',String(record.value.api_version)], ['互联合约',platform.contract,true],
          ['服务端活动发布',receivedRelease?.version || '当前响应未登记有效的活动发布清单'],
          ['单件大小',fileSize],
          ['支持的工件',platform.shareable_artifact_kinds.join('、') || '当前服务未列出'],
        ];
        if (platform.artifacts === '/api/v1/exchange/artifacts') fields.push(['工件接口',platform.artifacts,true]);
        putValues(serviceFields,fields);
        capabilityList.replaceChildren(...platform.capabilities.map(value=>el('li',capabilityNames[value] || value)));
        if (!capabilityList.childElementCount) capabilityList.append(el('li','当前服务未列出可用的共享能力。'));
        serviceFields.hidden = capabilityList.hidden = false;
        difference.hidden = !release || !receivedRelease || (release.version===receivedRelease.version &&
          release.released_at===receivedRelease.released_at && release.source_sha256===receivedRelease.source_sha256);
        if (!difference.hidden) difference.textContent = '当前页面的版本或构建指纹与服务器活动发布清单不同。重新打开服务器页面可确认当前活动版本。';
        status.textContent = '当前服务器已返回可识别的工作台接口和能力列表。';
        status.dataset.state = 'ok';
      } catch (error) {
        status.textContent = error instanceof InterfaceError ? error.message : '本次未能核查工作台接口。';
        status.dataset.state = 'error';
      } finally { setBusy(false); }
    });

    downloadLive.addEventListener('click',()=>{
      if (verified) download(verified,'工作台_服务元数据.json');
    });

    downloadSpec.addEventListener('click', async () => {
      if (busy || !canCheck) return;
      setBusy(true);
      status.textContent = `正在读取 ${endpoints.schema}。`;
      status.dataset.state = 'checking';
      try {
        const spec = await readEndpoint(endpoints.schema);
        if (typeof spec.value?.openapi !== 'string' || !spec.value.openapi.startsWith('3.') ||
            !spec.value.paths || !Object.hasOwn(spec.value.paths,endpoints.platform)) {
          throw new InterfaceError('服务返回的 OpenAPI 文件缺少工作台平台接口。');
        }
        download(spec.raw,'工作台_OpenAPI.json');
        status.textContent = '已下载当前服务器返回的 OpenAPI 文档。';
        status.dataset.state = 'ok';
      } catch (error) {
        status.textContent = error instanceof InterfaceError ? error.message : '本次未能取得 OpenAPI 文档。';
        status.dataset.state = 'error';
      } finally { setBusy(false); }
    });

    const instructions = el('details', undefined, 'wpp-example');
    const pathList = el('ul');
    for (const [endpoint,note] of [[endpoints.platform,'读取接口版本、活动发布、工件类型和上限'],
      [endpoints.schema,'读取当前服务的接口定义']]) {
      const item = el('li');
      item.append(el('code',`GET ${endpoint}`),el('span',note));
      pathList.append(item);
    }
    const command = el('pre');
    command.append(el('code',"curl --fail --silent --show-error --user '账号' \\\n  'https://工作台域名/api/v1/platform'"));
    instructions.append(el('summary','查看只读接口示例'),pathList,command,
      el('p','将地址和账号换成服务器管理员提供的信息。使用 HTTPS 登录入口时，curl 会在终端提示输入密码。','wpp-muted'));
    const operations = titled('操作入口',instructions);
    const routes = el('div',undefined,'wpp-actions');
    routes.append(link('共享工件与数值作业','#data-validation/backend-workbench'),
      link('导入数据','#data-validation/dv-data-title'),link('分析报告','#data-validation/dv-report-title'));
    operations.append(routes);

    const columns = el('div', undefined, 'wpp-columns');
    columns.append(build,service);
    section.append(header,columns,operations);
    const backend = document.getElementById('backend-workbench');
    if (backend && body.contains(backend)) backend.after(section);
    else body.append(section);

    const home = document.querySelector('#home .gp-home-actions') ?? document.querySelector('#home .result-page-head');
    const shortcuts = data.querySelector('.dv-section-nav');
    if (home && !home.querySelector(`a[href="${panelLink}"]`)) home.append(link('平台与更新',panelLink,'se-home-entry wpp-launch'));
    if (shortcuts && !shortcuts.querySelector(`a[href="${panelLink}"]`)) shortcuts.append(link('平台与更新',panelLink,'dv-anchor wpp-launch'));
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',mount,{once:true});
  else mount();
})();
