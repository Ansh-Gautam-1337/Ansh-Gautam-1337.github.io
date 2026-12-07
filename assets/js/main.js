/* main.js: page behaviour. Boot, scroll-driven kill chain, reveals, recon, contact, CTF glue. */
(function () {
  'use strict';

  var AG = window.AG;
  var Scene = window.Scene || { setPhase: function () {}, setOpacity: function () {}, pwnAll: function () {}, flash: function () {} };
  function $(id) { return document.getElementById(id); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  /* ================================================================== block font (console + boot) */
  var FONT = {
    A: [' ███ ', '█   █', '█████', '█   █', '█   █'],
    N: ['█   █', '██  █', '█ █ █', '█  ██', '█   █'],
    S: [' ████', '█    ', ' ███ ', '    █', '████ '],
    H: ['█   █', '█   █', '█████', '█   █', '█   █']
  };
  function block(word) {
    var rows = ['', '', '', '', ''];
    word.split('').forEach(function (ch, i) { for (var r = 0; r < 5; r++) rows[r] += (i ? '  ' : '') + FONT[ch][r]; });
    return rows.join('\n');
  }

  /* ================================================================== inbound + fingerprint (all local) */
  var inbound = 'direct';
  try { if (document.referrer) { var rh = new URL(document.referrer).hostname.replace(/^www\./, ''); if (rh && rh !== location.hostname) inbound = rh; } } catch (e) { /* ignore */ }
  if (/(^|\.)lnkd\.in$/.test(inbound)) inbound = 'linkedin.com';
  $('inbound').textContent = inbound;

  function browserName() {
    var d = navigator.userAgentData;
    if (d && d.brands && d.brands.length) {
      var b = d.brands.filter(function (x) { return !/Not.?A.?Brand|Chromium/i.test(x.brand); })[0] || d.brands.filter(function (x) { return /Chromium/.test(x.brand); })[0];
      if (b) return b.brand.replace('Google ', '').replace('Microsoft ', '') + ' ' + b.version;
    }
    var ua = navigator.userAgent, m;
    if ((m = ua.match(/Firefox\/(\d+)/))) return 'Firefox ' + m[1];
    if ((m = ua.match(/Edg\/(\d+)/))) return 'Edge ' + m[1];
    if ((m = ua.match(/OPR\/(\d+)/))) return 'Opera ' + m[1];
    if ((m = ua.match(/Chrome\/(\d+)/))) return 'Chrome ' + m[1];
    if ((m = ua.match(/Version\/(\d+).*Safari/))) return 'Safari ' + m[1];
    return 'unknown';
  }
  function osName() {
    var d = navigator.userAgentData;
    if (d && d.platform) return d.platform;
    var ua = navigator.userAgent;
    if (/Windows/.test(ua)) return 'Windows';
    if (/iPhone|iPad/.test(ua)) return 'iOS';
    if (/Mac OS X/.test(ua)) return 'macOS';
    if (/Android/.test(ua)) return 'Android';
    if (/Linux/.test(ua)) return 'Linux';
    return 'unknown';
  }
  function gpuName() {
    try {
      var c = document.createElement('canvas');
      var gl = c.getContext('webgl') || c.getContext('experimental-webgl');
      if (!gl) return 'no WebGL';
      var ext = gl.getExtension('WEBGL_debug_renderer_info');
      var r = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      var lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
      var m = /ANGLE \(([^,]+),\s*([^,]+?)(\s+\(0x[0-9a-f]+\))?(\s+Direct3D[^,]*)?\s*(,|\))/i.exec(r || '');
      return (m ? m[2] : String(r || 'hidden')).replace(/\s+/g, ' ').trim().slice(0, 60);
    } catch (e) { return 'hidden'; }
  }
  function canvasData() {
    try {
      var c = document.createElement('canvas'); c.width = 240; c.height = 40;
      var x = c.getContext('2d');
      x.textBaseline = 'top'; x.font = '16px Arial';
      x.fillStyle = '#f60'; x.fillRect(100, 1, 62, 20);
      x.fillStyle = '#069'; x.fillText('ansh@gautam <canvas> 1337', 2, 15);
      x.fillStyle = 'rgba(102,204,0,0.7)'; x.fillText('ansh@gautam <canvas> 1337', 4, 17);
      return c.toDataURL();
    } catch (e) { return ''; }
  }
  var fp = {
    browser: browserName(),
    os: osName(),
    tz: (function () { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) { return 'unknown'; } })(),
    lang: (navigator.languages && navigator.languages.length ? navigator.languages.slice(0, 3).join(', ') : navigator.language) || 'unknown',
    screen: (screen.width || window.innerWidth) + '×' + (screen.height || window.innerHeight) + ' @' + (Math.round((window.devicePixelRatio || 1) * 100) / 100) + 'x',
    cores: navigator.hardwareConcurrency ? navigator.hardwareConcurrency + ' threads' : 'hidden',
    mem: navigator.deviceMemory ? '≥ ' + navigator.deviceMemory + ' GB' : 'hidden (good browser)',
    touch: navigator.maxTouchPoints > 0 ? navigator.maxTouchPoints + ' touch points' : 'mouse / trackpad',
    dnt: navigator.doNotTrack === '1' || window.doNotTrack === '1' ? 'on (most sites ignore it)' : 'off',
    net: navigator.connection && navigator.connection.effectiveType ? navigator.connection.effectiveType + (navigator.connection.downlink ? ' · ~' + navigator.connection.downlink + ' Mbps' : '') : 'hidden'
  };

  function renderFingerprint() {
    var list = $('fp-list');
    if (!list) return;
    fp.gpu = gpuName();
    var rows = [
      ['os', fp.os], ['browser', fp.browser], ['timezone', fp.tz], ['languages', fp.lang], ['screen', fp.screen],
      ['cpu', fp.cores], ['memory', fp.mem], ['gpu', fp.gpu], ['input', fp.touch], ['network', fp.net],
      ['do not track', fp.dnt], ['came from', inbound === 'direct' ? 'direct, or referrer stripped' : inbound],
      ['theme', window.matchMedia('(prefers-color-scheme: dark)').matches ? 'prefers dark' : 'prefers light'],
      ['local time', new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' (' + (new Date().getTimezoneOffset() <= 0 ? 'UTC+' : 'UTC-') + Math.abs(new Date().getTimezoneOffset() / 60) + ')']
    ];
    Promise.all([AG.sha256(canvasData()), AG.sha256(JSON.stringify(fp))]).then(function (h) {
      rows.push(['canvas hash', h[0].slice(0, 16)]);
      rows.push(['fingerprint', h[1].slice(0, 16)]);
      list.textContent = '';
      rows.forEach(function (r, i) {
        var d = document.createElement('div');
        if (i >= rows.length - 2) d.className = 'hash';
        var dt = document.createElement('dt'); dt.textContent = r[0];
        var dd = document.createElement('dd'); dd.textContent = r[1];
        d.appendChild(dt); d.appendChild(dd); list.appendChild(d);
      });
    });
  }

  /* ================================================================== boot */
  var boot = $('boot'), bootLog = $('boot-log');
  var booted = false;
  try { booted = sessionStorage.getItem('ag.booted') === '1'; sessionStorage.setItem('ag.booted', '1'); } catch (e) { /* ignore */ }

  function finishBoot() {
    if (!boot || boot.classList.contains('done')) return;
    boot.classList.add('crt', 'done');
    setTimeout(function () { boot.remove(); }, 700);
    afterBoot();
  }
  function runBoot() {
    if (booted || AG.reduced || !boot) { if (boot) boot.classList.add('done'); setTimeout(function () { if (boot) boot.remove(); }, 50); afterBoot(); return; }
    var t = 0;
    function ts() { t += 0.0031 + Math.random() * 0.02; return '[' + t.toFixed(6).padStart(10) + '] '; }
    var lines = [
      ['ansh.gautam engagement · build 2026.12', ''],
      ['resolving target ........... ', '<b>ansh.gautam</b>'],
      ['scope ...................... ', '1 host · written authorisation: <b>yes</b>'],
      ['loading modules ............ ', 'recon enum exploit privesc persist exfil'],
      ['fingerprinting visitor ..... ', '<em>' + escapeHtml(fp.os + ' · ' + fp.browser + ' · ' + fp.tz) + '</em>'],
      ['inbound .................... ', '<em>' + escapeHtml(inbound) + '</em>'],
      ['flags hidden ............... ', '<i>5</i>'],
      ['ready.', '']
    ];
    var i = 0;
    (function next() {
      if (boot.classList.contains('done')) return;
      if (i >= lines.length) { setTimeout(granted, 180); return; }
      var row = document.createElement('div');
      // only static strings and escaped values reach innerHTML here
      row.innerHTML = '<span>' + ts() + '</span>' + lines[i][0] + lines[i][1];
      bootLog.appendChild(row);
      i++;
      setTimeout(next, 85 + Math.random() * 60);
    })();
    ['keydown', 'pointerdown', 'wheel', 'touchstart'].forEach(function (ev) { window.addEventListener(ev, finishBoot, { once: true, passive: true }); });
  }
  function granted() {
    if (!boot || boot.classList.contains('done')) return;
    var g = document.createElement('div');
    g.className = 'boot-granted';
    g.textContent = 'ACCESS GRANTED';
    g.setAttribute('data-text', 'ACCESS GRANTED');
    boot.appendChild(g);
    setTimeout(finishBoot, 820);
  }
  function escapeHtml(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  /* ================================================================== scramble */
  var GLYPHS = '!<>-_\\/[]{}=+*^?#01ABCDEFX$%&';
  function scramble(el, dur) {
    if (AG.reduced) return;
    var final = el.getAttribute('data-final') || el.textContent;
    el.setAttribute('data-final', final);
    var chars = Array.from(final);
    var frames = dur || 34;
    var q = chars.map(function (ch, i) {
      var start = Math.floor(Math.random() * frames * 0.4);
      return { ch: ch, start: start, end: start + Math.floor(frames * 0.35) + Math.floor(Math.random() * frames * 0.4) + Math.floor(i * 0.6) };
    });
    var t0 = performance.now(), f = 0;
    (function tick() {
      f = (performance.now() - t0) / 22; // time-based, so slow or throttled frames can't stall it
      var out = '', done = 0;
      for (var i = 0; i < q.length; i++) {
        var c = q[i];
        if (f >= c.end || c.ch === ' ') { out += c.ch; done++; }
        else if (f >= c.start) out += GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
        else out += c.ch === ' ' ? ' ' : ' ';
      }
      el.textContent = out;
      if (done < q.length) requestAnimationFrame(tick); else el.textContent = final;
    })();
  }

  /* ================================================================== after boot */
  var afterBootDone = false;
  function afterBoot() {
    if (afterBootDone) return;
    afterBootDone = true;
    AG.emit('booted');
    $$('.hero-name [data-scramble]').forEach(function (el, i) { setTimeout(function () { scramble(el, 44); }, i * 160); });
    if (inbound === 'linkedin.com') setTimeout(function () { AG.toast('INBOUND · LINKEDIN', 'Welcome. Five flags are hidden on this site. Press ` to open a shell.'); }, 1400);
    else if (/github\.com$/.test(inbound)) setTimeout(function () { AG.toast('INBOUND · GITHUB', 'You read code. View source, then.'); }, 1400);
    if (AG.admin) setTimeout(enableAdmin, 900);
  }

  /* ================================================================== scroll: kill chain phase */
  var sections = $$('[data-phase]');
  var navLinks = $$('.nav-links a');
  var nav = $('nav'), bar = $('progress-bar');
  var ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(function () {
      ticking = false;
      var H = window.innerHeight, y = window.scrollY, center = y + H / 2;
      var docH = document.documentElement.scrollHeight - H;
      bar.style.transform = 'scaleX(' + (docH > 0 ? clamp(y / docH, 0, 1) : 0) + ')';
      nav.classList.toggle('scrolled', y > 20);

      var p = 0;
      for (var i = 0; i < sections.length; i++) {
        var s = sections[i], top = s.offsetTop, h = s.offsetHeight;
        if (center >= top && center < top + h) { p = +s.getAttribute('data-phase') - 0.5 + (center - top) / h; break; }
        if (center >= top + h) p = +s.getAttribute('data-phase') + 0.5;
      }
      p = clamp(p, 0, 6.5);
      Scene.setPhase(p);
      AG.emit('phase', p);
      var narrow = window.innerWidth < 900;
      var k = clamp((p - 0.3) / 0.6, 0, 1);
      Scene.setOpacity((narrow ? 0.85 : 1) - k * (narrow ? 0.7 : 0.4));

      var active = Math.round(p);
      navLinks.forEach(function (a) {
        var n = +a.getAttribute('data-nav');
        a.classList.toggle('active', n === active);
        a.classList.toggle('done', n < active);
      });
    });
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });

  /* ================================================================== reveal on scroll */
  var revealTargets = $$('.sec-head, .prose, .whois, .stats, .fp, .term-win, .arsenal, .mod, .lab, .rung, .persist-grid > article, .loot > *, .ctf-callout');
  revealTargets.forEach(function (el) { el.classList.add('reveal'); });
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      if (!e.isIntersecting) return;
      var el = e.target;
      var siblings = el.parentElement ? Array.prototype.indexOf.call(el.parentElement.children, el) : 0;
      el.style.transitionDelay = Math.min(siblings, 6) * 70 + 'ms';
      el.classList.add('in');
      io.unobserve(el);
      var h = el.querySelector && el.querySelector('h2[data-scramble]');
      if (h) scramble(h, 30);
      $$('[data-count]', el).forEach(countUp);
      if (el.contains($('nmap'))) typeNmap();
    });
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
  revealTargets.forEach(function (el) { io.observe(el); });

  function countUp(el) {
    if (el._counted) return;
    el._counted = true;
    var target = +el.getAttribute('data-count'), pre = el.getAttribute('data-prefix') || '', suf = el.getAttribute('data-suffix') || '';
    var sep = el.hasAttribute('data-sep');
    if (AG.reduced) return;
    var t0 = performance.now(), D = 1300;
    (function tick(now) {
      var k = clamp((now - t0) / D, 0, 1), e = 1 - Math.pow(1 - k, 3);
      var v = Math.round(target * e);
      el.textContent = pre + (sep ? v.toLocaleString('en-US') : v) + suf;
      if (k < 1) requestAnimationFrame(tick);
    })(t0);
  }

  /* ================================================================== nmap typing */
  var nmapEl = $('nmap'), nmapTyped = false;
  (function () {
    var d = new Date(), ist;
    try { ist = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(d).replace(',', ''); }
    catch (e) { ist = d.toISOString().slice(0, 16).replace('T', ' '); }
    $('nmap-date').textContent = ist;
  })();
  if (nmapEl && !AG.reduced) nmapEl.classList.add('typing');
  function typeNmap() {
    if (nmapTyped || !nmapEl) return;
    nmapTyped = true;
    if (AG.reduced) return;
    var rows = $$('tbody tr, .nm-post', nmapEl);
    rows.forEach(function (r, i) { setTimeout(function () { r.classList.add('on'); }, 260 + i * 95); });
    setTimeout(function () { nmapEl.classList.remove('typing'); }, 300 + rows.length * 95);
  }

  /* ================================================================== arsenal readout */
  var readout = $('readout-cmd'), typingTimer = null;
  function showCmd(btn) {
    $$('#tools button').forEach(function (b) { b.classList.toggle('on', b === btn); });
    var cmd = btn.getAttribute('data-cmd');
    clearInterval(typingTimer);
    if (AG.reduced) { readout.textContent = cmd; return; }
    var i = 0;
    readout.textContent = '';
    typingTimer = setInterval(function () {
      i += 2;
      readout.textContent = cmd.slice(0, i);
      if (i >= cmd.length) clearInterval(typingTimer);
    }, 12);
  }
  $$('#tools button').forEach(function (b) {
    b.addEventListener('mouseenter', function () { showCmd(b); });
    b.addEventListener('focus', function () { showCmd(b); });
    b.addEventListener('click', function () {
      showCmd(b);
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(b.getAttribute('data-cmd')).then(function () { AG.toast('COPIED', b.textContent + ' command is on your clipboard.', 'ok'); }, function () {});
      }
    });
  });

  /* ================================================================== 3D tilt */
  if (window.matchMedia('(pointer: fine)').matches && !AG.reduced) {
    $$('.tilt').forEach(function (card) {
      card.addEventListener('pointermove', function (e) {
        var r = card.getBoundingClientRect();
        var x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
        card.style.transform = 'rotateX(' + ((0.5 - y) * 7).toFixed(2) + 'deg) rotateY(' + ((x - 0.5) * 9).toFixed(2) + 'deg) translateZ(0)';
        card.style.setProperty('--mx', (x * 100).toFixed(1) + '%');
        card.style.setProperty('--my', (y * 100).toFixed(1) + '%');
      });
      card.addEventListener('pointerleave', function () { card.style.transform = ''; });
    });
  }

  /* ================================================================== clock */
  var clock = $('clock');
  var clockFmt;
  try { clockFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }); } catch (e) { clockFmt = null; }
  function tickClock() { clock.textContent = clockFmt ? clockFmt.format(new Date()) : new Date().toTimeString().slice(0, 8); }
  tickClock(); setInterval(tickClock, 1000);

  /* ================================================================== email decrypt */
  var cipher = $('mail-cipher'), decryptBtn = $('mail-decrypt'), copyBtn = $('mail-copy');
  if (decryptBtn) decryptBtn.addEventListener('click', function () {
    var email = AG.email();
    decryptBtn.disabled = true;
    var hex = cipher.textContent, frames = AG.reduced ? 1 : 26, f = 0;
    (function tick() {
      f++;
      var k = f / frames, n = Math.floor(email.length * k), out = email.slice(0, n);
      for (var i = n; i < email.length; i++) out += hex.charAt((i * 2 + f) % hex.length);
      cipher.textContent = out;
      if (f < frames) requestAnimationFrame(tick);
      else {
        cipher.textContent = '';
        var a = document.createElement('a');
        a.href = AG.mailto('Penetration Tester role', 'Hi Ansh,\n\n');
        a.textContent = email;
        cipher.appendChild(a);
        cipher.classList.add('plain');
        decryptBtn.textContent = 'Write to me';
        decryptBtn.disabled = false;
        decryptBtn.onclick = function () { location.href = a.href; };
        copyBtn.hidden = false;
      }
    })();
  }, { once: true });
  if (copyBtn) copyBtn.addEventListener('click', function () {
    var email = AG.email();
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(email).then(function () { AG.toast('COPIED', email, 'ok'); });
    else AG.toast('EMAIL', email, 'ok');
  });

  /* ================================================================== modals */
  var lastFocus = null;
  function openModal(id) {
    var m = $(id);
    if (!m) return;
    lastFocus = document.activeElement;
    m.hidden = false;
    requestAnimationFrame(function () { m.classList.add('open'); });
    var first = m.querySelector('a, button');
    if (first) setTimeout(function () { first.focus(); }, 30);
  }
  function closeModal(m) {
    m.classList.remove('open');
    setTimeout(function () { m.hidden = true; }, 250);
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  $$('.modal').forEach(function (m) {
    m.addEventListener('click', function (e) { if (e.target === m || e.target.hasAttribute('data-close')) closeModal(m); });
    m.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.stopPropagation(); closeModal(m); }
      if (e.key === 'Tab') {
        var f = $$('a[href], button:not([disabled])', m);
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    });
  });
  $('tldr-open').addEventListener('click', function () { openModal('tldr'); });
  $('tldr-mail').href = AG.mailto('Penetration Tester role', 'Hi Ansh,\n\n');
  AG.on('tldr', function () { if (AG.term) AG.term.close(); setTimeout(function () { openModal('tldr'); }, 300); });

  /* ================================================================== shell buttons */
  ['shell-open', 'hero-shell', 'ctf-shell'].forEach(function (id) {
    var b = $(id);
    if (b) b.addEventListener('click', function () { if (AG.term) AG.term.open(); });
  });
  var hintBtn = $('ctf-hint');
  if (hintBtn) hintBtn.addEventListener('click', function () { if (AG.term) AG.term.run('hint'); });

  /* ================================================================== CTF glue */
  function updateFlags() {
    var n = AG.found().length;
    $('hud-flags').textContent = n + '/' + AG.FLAG_TOTAL;
    var cc = $('ctf-count');
    if (cc) cc.textContent = n === AG.FLAG_TOTAL ? 'You found all five.' : n === 0 ? 'You\'ve found 0.' : 'You\'ve found ' + n + '.';
  }
  updateFlags();

  function showRooted() {
    var t = AG.elapsed();
    $('rooted-time').textContent = 'in ' + t + '.';
    var url = AG.SITE;
    var text = 'I just captured all 5 flags hidden in Ansh Gautam\'s pentest portfolio, in ' + t + '.\n\nNo scanners, no brute force. Just recon instincts.\n\nYour turn: ' + url;
    $('rooted-share').href = 'https://www.linkedin.com/feed/?shareActive=true&text=' + encodeURIComponent(text);
    $('rooted-tell').href = AG.mailto('5/5 flags on your portfolio', 'Hi Ansh,\n\nI captured all five flags on your site in ' + t + '.\n\n');
    if (AG.term) AG.term.close();
    setTimeout(function () { openModal('rooted'); }, 350);
  }

  AG.on('flag', function (d) {
    updateFlags();
    Scene.flash();
    AG.toast('FLAG CAPTURED · ' + d.count + '/' + AG.FLAG_TOTAL, d.flag.name, 'ok');
    if (d.count === AG.FLAG_TOTAL) setTimeout(showRooted, 1200);
  });
  AG.on('root', function () {
    Scene.flash();
    AG.toast('UID=0(ROOT)', 'sudo + vim + a shell escape. Classic.');
  });

  function enableAdmin() {
    document.body.classList.add('admin');
    var banner = $('admin-banner');
    $('admin-flag').textContent = AG.unx('0c1b1e0a1a0a010358065e063256135a6e5d0343324118160914');
    banner.hidden = false;
    Scene.pwnAll();
    AG.capture('cookie');
  }

  /* ================================================================== console, for the curious */
  try {
    console.log('%c' + block('ANSH'), 'color:#ff3d3d;font-family:monospace;line-height:1.15;font-size:12px');
    console.log('%cRecon is half the job, and you opened the console. Good.\n\n5 flags are hidden on this site · format ansh{...}\nSubmit them in the shell: press ` on the page.\nStuck? Start where crawlers are asked not to go.',
      'color:#a1a7ae;font-family:monospace;font-size:12px;line-height:1.5');
    console.log('%cHiring? Ansh is open to penetration tester / VAPT roles. In the shell: contact', 'color:#3dfc9a;font-family:monospace;font-size:12px');
  } catch (e) { /* ignore */ }

  /* ================================================================== tab title when you look away */
  var baseTitle = document.title;
  document.addEventListener('visibilitychange', function () {
    document.title = document.hidden ? 'session idle · ansh@gautam' : baseTitle;
  });

  /* ================================================================== no right-click, no Ctrl+C (with attitude) */
  // Typing fields stay normal: the labs and the shell need copy, paste and the shell's own ^C.
  var TAUNTS = {
    menu: [
      ['ACCESS DENIED', 'Right-click is a tourist move. Real recon starts at Ctrl+U.'],
      ['EACCES', 'The context menu needs uid=0. You\'re uid=65534(nobody). Try sudo -l in the shell.'],
      ['403 · RULE 1337', 'Right-click enumeration detected and blocked. The WAF on this page is real too.'],
      ['NICE TRY', 'Inspect Element via right-click? Bold. There are quieter ways in, and you know them.'],
      ['PERMISSION DENIED', 'This menu is out of scope. The shell isn\'t: press `.']
    ],
    copy: [
      ['SIGINT IGNORED', 'Ctrl+C only kills processes in a terminal. Press ` and try it there.'],
      ['DLP: BLOCKED', 'Clipboard exfiltration stopped by policy. Exfil the legit way: section 06.'],
      ['COPY DENIED', 'Copy-paste isn\'t a skill. Recon is. Why copy the work when you can hire the person who did it?'],
      ['NOT TODAY', 'Ctrl+C intercepted. Payloads are hand-crafted here, not copied from Stack Overflow.'],
      ['READ-ONLY FS', 'cp: cannot copy \'portfolio\': Read-only file system.']
    ],
    persistent: ['PERSISTENT, HUH?', 'Not giving up is a pentester trait. View source with Ctrl+U, then go to section 06 and hire me.']
  };
  var tauntCount = 0, lastTaunt = 0, tauntIdx = { menu: 0, copy: 0 };
  function isTyping(t) {
    return !!(t && t.closest && t.closest('input, textarea, select, [contenteditable="true"]'));
  }
  function taunt(kind) {
    var now = Date.now();
    if (now - lastTaunt < 1200) return;
    lastTaunt = now;
    tauntCount++;
    var m = tauntCount > 0 && tauntCount % 5 === 0 ? TAUNTS.persistent : TAUNTS[kind][tauntIdx[kind]++ % TAUNTS[kind].length];
    AG.toast(m[0], m[1]);
    if (!AG.reduced) {
      document.body.classList.remove('glitch');
      void document.body.offsetWidth;
      document.body.classList.add('glitch');
      setTimeout(function () { document.body.classList.remove('glitch'); }, 420);
    }
    Scene.flash();
  }
  document.addEventListener('contextmenu', function (e) {
    if (isTyping(e.target)) return;
    e.preventDefault();
    taunt('menu');
  });
  ['copy', 'cut'].forEach(function (ev) {
    document.addEventListener(ev, function (e) {
      if (isTyping(e.target) || isTyping(document.activeElement)) return;
      e.preventDefault();
      taunt('copy');
    });
  });
  document.addEventListener('keydown', function (e) {
    // Ctrl+C with nothing selected fires no copy event in some browsers; catch the keystroke too
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'c' || e.key === 'C' || e.key === 'x' || e.key === 'X') && !isTyping(e.target)) {
      e.preventDefault();
      taunt('copy');
    }
  });

  /* ================================================================== go */
  renderFingerprint();
  onScroll();
  runBoot();
})();
