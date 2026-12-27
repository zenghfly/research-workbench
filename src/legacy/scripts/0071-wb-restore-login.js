
(() => {
  'use strict';
  const root = document.documentElement;
  const login = document.getElementById('workbench-startup');
  const archived = document.getElementById('workbench-login-archive');
  const archivedLogin = archived.content.firstElementChild;
  const form = archivedLogin.querySelector('form').cloneNode(true);
  const title = form.querySelector('#login-title');
  const status = form.querySelector('#login-status');
  const password = form.querySelector('#workbench-password');
  const reveal = form.querySelector('#login-reveal');
  const submit = form.querySelector('#login-submit');
  const error = form.querySelector('#login-error');
  const video = archivedLogin.querySelector('#login-video').cloneNode(true);
  const fallback = form.querySelector('#login-video-note');
  const feedback = document.createElement('div');
  feedback.className = 'wb-login-feedback';
  error.before(feedback);
  feedback.append(error,fallback);
  fallback.textContent = '动画暂时无法播放，仍可登录。';
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const lifecycle = new AbortController();
  const options = {signal:lifecycle.signal};
  const expectedHash = '1523761867a669028e392669bc2d400afbfd5b33c114934ab6afc4cedbbdb9d7';

  const frame = document.createElement('div');
  frame.className = 'wb-login-frame';
  const media = document.createElement('div');
  media.className = 'wb-login-media';
  media.setAttribute('aria-hidden','true');
  if (reducedMotion.matches) video.autoplay = false;
  video.muted = true;
  media.append(video);
  form.querySelector('.login-edition').remove();
  title.textContent = '耦联探索平台';
  status.textContent = '正在载入工作台…';
  submit.textContent = '进入工作台';
  submit.disabled = false;
  frame.append(media,form);
  frame.inert = true;
  frame.setAttribute('role','dialog');
  frame.setAttribute('aria-modal','true');
  frame.setAttribute('aria-labelledby','login-title');

  const intro = document.createElement('div');
  intro.className = 'wb-startup-intro';
  intro.setAttribute('role','status');
  intro.append(login.querySelector('.wb-startup-card'));
  login.classList.add('wb-startup-login');
  login.removeAttribute('role');
  login.dataset.startupPhase = 'intro';
  login.append(frame,intro);
  root.setAttribute('data-ui-locked','');

  function positionLogin() {
    if (reducedMotion.matches) {
      frame.dataset.dock = 'flow';
      return;
    }
    const width = login.clientWidth;
    const height = login.clientHeight;
    const edge = Math.max(12,Math.min(20,Math.round(width * .018)));
    frame.style.setProperty('--wb-login-edge',edge + 'px');
    const {width:cardWidth,height:cardHeight} = form.getBoundingClientRect();
    const fullSize = Math.min(width,height);
    const gap = 10;
    // The padded bounds of the moving character, measured across the clip,
    // extend 44% to the right and 32% below the video's midpoint.
    const rightSize = Math.min(fullSize,(width / 2 - cardWidth - edge - gap) / .44);
    const bottomSize = Math.min(fullSize,(height / 2 - cardHeight - edge - gap) / .32);
    const size = Math.max(rightSize,bottomSize);
    if (cardHeight + 2 * edge > height || size < Math.min(150,fullSize * .55)) {
      frame.dataset.dock = 'flow';
      return;
    }
    const useRight = rightSize > bottomSize || (rightSize === bottomSize && width >= height);
    frame.style.setProperty('--wb-login-video-size',Math.floor(size) + 'px');
    frame.dataset.dock = useRight ? 'right' : 'bottom';
  }

  const layout = new ResizeObserver(positionLogin);
  layout.observe(login);
  options.signal.addEventListener('abort',() => layout.disconnect(),{once:true});
  positionLogin();

  let granted = false;

  function syncVideo() {
    if (reducedMotion.matches) {
      video.autoplay = false;
      video.pause();
    } else {
      video.autoplay = true;
      video.play().catch(() => {});
    }
  }

  function firstRender() {
    return new Promise(resolve => {
      const frame = requestAnimationFrame(() => {
        clearTimeout(fallback);
        resolve();
      });
      const fallback = setTimeout(() => {
        cancelAnimationFrame(frame);
        resolve();
      },160);
    });
  }

  function videoFrameReady() {
    if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA || video.error) return Promise.resolve();
    const mediaEvents = new AbortController();
    return new Promise(resolve => {
      const finish = () => {
        clearTimeout(fallback);
        mediaEvents.abort();
        resolve();
      };
      const fallback = setTimeout(finish,520);
      video.addEventListener('loadeddata',finish,{signal:mediaEvents.signal});
      video.addEventListener('error',finish,{signal:mediaEvents.signal});
    });
  }

  async function showLogin() {
    if (!reducedMotion.matches && !document.hidden) {
      await firstRender();
      const paint = performance.getEntriesByName('first-contentful-paint','paint')[0];
      const visibleFor = paint ? performance.now() - paint.startTime : 0;
      await Promise.all([
        new Promise(resolve => setTimeout(resolve,Math.max(0,270 - visibleFor))),
        videoFrameReady(),
      ]);
    }
    frame.inert = false;
    login.dataset.startupPhase = 'login';
    intro.setAttribute('aria-hidden','true');
    if (reducedMotion.matches || document.hidden) {
      intro.remove();
      return;
    }
    const cleanup = setTimeout(() => intro.remove(),420);
    intro.addEventListener('transitionend',event => {
      if (event.target !== intro || event.propertyName !== 'opacity') return;
      clearTimeout(cleanup);
      intro.remove();
    });
  }

  function unlockWhenReady() {
    if (!root.hasAttribute('data-ui-ready')) return;
    if (!granted) {
      status.textContent = '输入访问密码后进入。';
      return;
    }
    lifecycle.abort();
    root.removeAttribute('data-ui-locked');
    document.querySelector('.edition-brand')?.focus({preventScroll:true});
    document.dispatchEvent(new Event('workbench:unlock'));
    dispatchEvent(new Event('resize'));
  }

  form.addEventListener('submit',async event => {
    event.preventDefault();
    if (frame.inert || submit.disabled) return;
    submit.disabled = true;
    error.textContent = '';
    try {
      const bytes = new TextEncoder().encode(password.value);
      const digest = await crypto.subtle.digest('SHA-256',bytes);
      const hash = Array.from(new Uint8Array(digest),byte => byte.toString(16).padStart(2,'0')).join('');
      password.value = '';
      granted = hash === expectedHash;
      if (granted) {
        status.textContent = '正在进入工作台…';
        password.disabled = true;
        reveal.disabled = true;
        unlockWhenReady();
      } else {
        error.textContent = '密码不正确，请重新输入。';
        password.focus({preventScroll:true});
      }
    } catch {
      error.textContent = '当前环境无法校验密码，请用新版 Chrome 或 Edge 打开。';
    } finally {
      if (!granted) submit.disabled = false;
    }
  },options);

  reveal.addEventListener('click',() => {
    const showing = password.type === 'password';
    password.type = showing ? 'text' : 'password';
    reveal.textContent = showing ? '隐藏' : '显示';
    reveal.setAttribute('aria-label',showing ? '隐藏密码' : '显示密码');
    reveal.setAttribute('aria-pressed',String(showing));
    password.focus({preventScroll:true});
  },options);

  document.addEventListener('keydown',event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (event.key !== 'Tab') return;
    if (frame.inert) {
      event.preventDefault();
      return;
    }
    const controls = Array.from(form.elements).filter(control => !control.disabled);
    const edge = event.shiftKey ? controls[0] : controls.at(-1);
    if (event.target !== edge && form.contains(event.target)) return;
    event.preventDefault();
    (event.shiftKey ? controls.at(-1) : controls[0])?.focus();
  },{capture:true,signal:lifecycle.signal});

  video.addEventListener('error',() => {fallback.hidden = false;},options);
  reducedMotion.addEventListener('change',() => {
    syncVideo();
    positionLogin();
  },options);
  window.addEventListener('workbench:ready',unlockWhenReady,options);
  syncVideo();
  showLogin();
})();
