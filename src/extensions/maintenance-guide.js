(() => {
  function mount() {
    const host = document.getElementById('platform-maintenance');
    if (!host || document.getElementById('platform-update-commands')) return;
    const data = document.getElementById('platform-release-manifest');
    let active;
    try {active = JSON.parse(data.textContent).version;} catch {return;}
    const section = document.createElement('details');
    section.id = 'platform-update-commands';
    section.className = 'wpp-block';
    const summary = document.createElement('summary');
    summary.textContent = '维护命令与扩展模块';
    section.append(summary);
    const help = document.createElement('p');
    help.textContent = '在平台源码目录运行命令。修改旧模块后可先比较、构建和检查，再用新版本号发布。';
    section.append(help);
    const commands = [
      'python tools/platform_release.py history',
      'python tools/platform_release.py check',
      ...(active !== 'preview' ? ['python tools/platform_release.py diff ' + active] : []),
      'python tools/platform_release.py build --target offline',
      'python tools/platform_release.py build --target web',
      'node tests/check_sources.cjs'
    ];
    const block = document.createElement('pre');
    const code = document.createElement('code');
    code.textContent = commands.join('\n');
    block.append(code);
    section.append(block);
    const footer = document.createElement('p');
    footer.textContent = '扩展清单在 src/extensions.json。将新模块放进 src/extensions，登记加载顺序后构建。发布、回退和服务器升级示例见交付目录中的 README.md。';
    section.append(footer);
    host.append(section);
    const review = document.createElement('details');
    review.className = 'wpp-block';
    const heading = document.createElement('summary');
    heading.textContent = '新版如何核对与交接资料';
    review.append(heading);
    const routes = [
      ['核对来源与两项读出的实验条件', '#signal-network/sn-pair-view', '用图内的通路和节点标识定位，逐项核对来源、细胞背景、时点和终点。'],
      ['用自己的 CSV 核验四种条件', '#data-validation/dv-pair-view', '按批次检查 00、01、10、11 的实测覆盖。模拟、缺单位或跨批拼齐只能用于查阅。'],
      ['带走文献标注和组图', '#data-validation/wb-portable-draft', '备份后可在另一份工作台预览差异，逐项选定需要合并的记录。'],
      ['核对算力任务的输入和结果', '#data-validation/xirang-code', '保留原作业清单，收到结果后核对任务号和文件指纹。'],
    ];
    const list = document.createElement('ul');
    for (const [title, href, detail] of routes) {
      const item = document.createElement('li');
      const a = document.createElement('a');
      a.textContent = title;
      a.href = href;
      item.append(a, '。' + detail);
      list.append(item);
    }
    const note = document.createElement('p');
    note.textContent = '页面访问口令用于本机展示。服务器的账号和课题工作区由部署管理员配置。普通归档只进本站工作区，明确提交交换并通过语义校验后才进入交换目录。';
    review.append(list, note);
    host.append(review);

  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',mount,{once:true});
  else mount();
})();
