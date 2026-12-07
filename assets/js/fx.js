/* fx.js: the layer that makes it feel alive. Extruded 3D name, target-lock cursor, kill-chain HUD,
   Kali-prompt section headers, redaction reveals, live engagement log, exfil progress, hover glitches.
   Loaded before main.js so the hero name is rebuilt before main.js starts decrypting it. */
(function () {
  'use strict';

  var AG = window.AG;
  if (!AG) return;
  function $(id) { return document.getElementById(id); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  var reduced = AG.reduced;
  var fine = window.matchMedia('(pointer: fine)').matches;

  /* ================================================================== 1. extruded 3D name */
  var stage = null;
  (function name3d() {
    var h1 = document.querySelector('.hero-name');
    if (!h1) return;
    stage = document.createElement('span');
    stage.className = 'name3d';
    var lines = $$('.line', h1);
    lines.forEach(function (l) { stage.appendChild(l); });
    h1.appendChild(stage);
    var LAYERS = reduced ? 6 : 16;
    lines.forEach(function (line, li) {
      var text = line.textContent;
      line.textContent = '';
      var face = document.createElement('span');
      face.className = 'face';
      face.textContent = text;
      face.setAttribute('data-text', text);
      if (line.hasAttribute('data-scramble')) { line.removeAttribute('data-scramble'); face.setAttribute('data-scramble', ''); }
      var depth = document.createElement('span');
      depth.className = 'depth';
      depth.setAttribute('aria-hidden', 'true');
      face.setAttribute('aria-hidden', 'true');
      for (var i = 1; i <= LAYERS; i++) {
        var d = document.createElement('span');
        var k = i / LAYERS;
        d.className = 'd';
        d.textContent = text;
        d.style.transform = 'translateZ(' + (-i * 2.1).toFixed(1) + 'px)';
        if (li === 0) d.style.color = 'rgb(' + Math.round(255 - 210 * k) + ',' + Math.round(61 - 52 * k) + ',' + Math.round(61 - 52 * k) + ')';
        else d.style.webkitTextStrokeColor = 'rgba(255,61,61,' + (0.85 - 0.75 * k).toFixed(2) + ')';
        depth.appendChild(d);
      }
      line.appendChild(depth);
      line.appendChild(face);
      // main.js decrypts the face; keep the extrusion in step with it
      new MutationObserver(function () {
        var t = face.textContent;
        for (var c = depth.firstChild; c; c = c.nextSibling) c.textContent = t;
        face.setAttribute('data-text', t);
      }).observe(face, { childList: true, characterData: true, subtree: true });
    });

    h1.classList.add('is-3d');
    var started = false;
    function enter() {
      if (started) return;
      started = true;
      h1.classList.add('enter');
    }
    AG.on('booted', enter);
    setTimeout(enter, 3500);

    // follow the cursor
    // resting pose is already turned, so the extrusion reads as 3D even before anyone moves the mouse
    var rx = 7, ry = -14, trx = 7, try_ = -14, lastMove = 0;
    if (reduced) stage.style.transform = 'rotateX(7deg) rotateY(-14deg)';
    if (!reduced) {
      window.addEventListener('pointermove', function (e) {
        if (e.pointerType === 'touch') return;
        lastMove = performance.now();
        try_ = (e.clientX / window.innerWidth - 0.35) * 30 - 6;
        trx = -(e.clientY / window.innerHeight - 0.45) * 18 + 3;
      }, { passive: true });
      (function tilt() {
        var now = performance.now();
        if (now - lastMove > 2600) { try_ = -14 + Math.sin(now / 1700) * 9; trx = 7 + Math.cos(now / 2300) * 4; }
        rx += (trx - rx) * 0.07; ry += (try_ - ry) * 0.07;
        if (window.scrollY < window.innerHeight) stage.style.transform = 'rotateX(' + rx.toFixed(2) + 'deg) rotateY(' + ry.toFixed(2) + 'deg)';
        requestAnimationFrame(tilt);
      })();
      // glitch now and then
      (function glitchLoop() {
        setTimeout(function () {
          if (window.scrollY < window.innerHeight && !document.hidden) {
            stage.classList.add('glitch');
            setTimeout(function () { stage.classList.remove('glitch'); }, 280);
          }
          glitchLoop();
        }, 4200 + Math.random() * 4200);
      })();
    }
  })();

  /* ================================================================== 2. target-lock cursor */
  (function reticle() {
    var r = $('reticle'), label = $('reticle-label');
    if (!r || !fine || reduced) { if (r) r.remove(); return; }
    document.body.classList.add('has-reticle');
    var x = -100, y = -100, tx = -100, ty = -100, w = 22, h = 22, tw = 22, th = 22, lock = null, visible = false;
    var LOCKABLE = 'a, button, [role="tab"], .rail-i, summary';
    window.addEventListener('pointermove', function (e) {
      if (e.pointerType === 'touch') return;
      tx = e.clientX; ty = e.clientY;
      if (!visible) { visible = true; x = tx; y = ty; r.classList.add('on'); }
    }, { passive: true });
    document.addEventListener('pointerleave', function () { visible = false; r.classList.remove('on'); });
    document.addEventListener('pointerover', function (e) {
      var t = e.target;
      if (t.closest && t.closest('input, textarea, select')) { r.classList.add('text'); lock = null; return; }
      r.classList.remove('text');
      var l = t.closest ? t.closest(LOCKABLE) : null;
      if (l && l.getClientRects().length) {
        lock = l;
        r.classList.add('lock');
        var txt = (l.getAttribute('aria-label') || l.textContent || '').replace(/\s+/g, ' ').trim();
        label.textContent = 'LOCK · ' + (txt.length > 22 ? txt.slice(0, 22) + '…' : txt || l.tagName.toLowerCase());
      } else {
        lock = null;
        r.classList.remove('lock');
        label.textContent = t.closest && t.closest('#scene-drag') ? 'ORBIT · PING' : '';
      }
    });
    window.addEventListener('pointerdown', function () {
      r.classList.remove('fire'); void r.offsetWidth; r.classList.add('fire');
    });
    (function loop() {
      if (lock && document.body.contains(lock)) {
        var b = lock.getBoundingClientRect();
        tx = b.left + b.width / 2; ty = b.top + b.height / 2; tw = b.width + 14; th = b.height + 12;
      } else { tw = 22; th = 22; }
      var k = lock ? 0.3 : 0.45;
      x += (tx - x) * k; y += (ty - y) * k; w += (tw - w) * 0.25; h += (th - h) * 0.25;
      r.style.transform = 'translate(' + (x - w / 2).toFixed(1) + 'px,' + (y - h / 2).toFixed(1) + 'px)';
      r.style.width = w.toFixed(1) + 'px'; r.style.height = h.toFixed(1) + 'px';
      requestAnimationFrame(loop);
    })();
  })();

  /* ================================================================== 3. kill-chain HUD rail */
  var PHASES = [['recon', 'recon'], ['enum', 'enumeration'], ['exploit', 'exploitation'], ['privesc', 'privilege escalation'], ['persist', 'persistence'], ['exfil', 'exfiltration']];
  (function rail() {
    var el = document.createElement('div');
    el.className = 'rail';
    el.setAttribute('aria-hidden', 'true');
    var html = '<p class="rail-top">PHASE <b id="rail-n">00</b>/06</p><ol>';
    PHASES.forEach(function (p, i) { html += '<li class="rail-i" data-go="' + p[0] + '"><span>' + p[1] + '</span></li>'; });
    html += '</ol><p class="rail-pct"><b id="rail-pct">0</b>% owned</p>';
    el.innerHTML = html; // static markup only
    document.body.appendChild(el);
    $$('.rail-i', el).forEach(function (li) {
      li.addEventListener('click', function () {
        var t = $(li.getAttribute('data-go'));
        if (t) t.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' });
      });
    });
    var items = $$('.rail-i', el), nEl = $('rail-n'), pctEl = $('rail-pct');
    AG.on('phase', function (p) {
      var cur = Math.round(p);
      el.classList.toggle('show', p > 0.45);
      items.forEach(function (li, i) {
        li.classList.toggle('on', i + 1 === cur);
        li.classList.toggle('done', i + 1 < cur);
      });
      nEl.textContent = String(clamp(cur, 0, 6)).padStart(2, '0');
      pctEl.textContent = String(Math.round(clamp(p / 6.5, 0, 1) * 100));
    });
  })();

  /* ================================================================== 4. Kali-prompt section headers */
  $$('.sec-tag').forEach(function (tag) {
    var num = (tag.querySelector('b') || {}).textContent || '';
    var name = (tag.querySelector('span') || {}).textContent || '';
    var cmd = ((tag.querySelector('code') || {}).textContent || '').replace(/^\$\s*/, '');
    tag.textContent = '';
    tag.classList.add('prompt');
    function sp(cls, t) { var s = document.createElement('span'); s.className = cls; s.textContent = t; return s; }
    var l1 = sp('pl1', '');
    l1.appendChild(sp('c-b', '┌──('));
    l1.appendChild(sp('c-r', 'ansh㉿gautam'));
    l1.appendChild(sp('c-b', ')-['));
    l1.appendChild(sp('c-w', 'phase ' + num + '/06 · ' + name));
    l1.appendChild(sp('c-b', ']'));
    var l2 = sp('pl2', '');
    l2.appendChild(sp('c-b', '└─'));
    l2.appendChild(sp('c-b', /^msf6/.test(cmd) ? '' : '$ '));
    var typed = sp('typed', reduced ? cmd : '');
    typed.setAttribute('data-cmd', cmd);
    l2.appendChild(typed);
    l2.appendChild(sp('caret', ''));
    tag.appendChild(l1); tag.appendChild(l2);
    // big phase number floating behind the heading
    var wrap = tag.closest('.wrap');
    if (wrap && num) {
      var big = document.createElement('span');
      big.className = 'sec-num';
      big.setAttribute('aria-hidden', 'true');
      big.textContent = num;
      wrap.appendChild(big);
    }
  });
  var typeIO = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      if (!e.isIntersecting) return;
      typeIO.unobserve(e.target);
      var t = e.target.querySelector('.typed');
      if (!t || reduced) return;
      var cmd = t.getAttribute('data-cmd'), i = 0;
      (function step() {
        i++;
        t.textContent = cmd.slice(0, i);
        if (i < cmd.length) setTimeout(step, 26 + Math.random() * 40);
        else e.target.classList.add('ran');
      })();
    });
  }, { threshold: 0.4 });
  $$('.sec-head').forEach(function (h) { typeIO.observe(h); });

  // parallax for the big numbers
  var nums = $$('.sec-num');
  function parallax() {
    var H = window.innerHeight;
    nums.forEach(function (n) {
      var r = n.parentElement.getBoundingClientRect();
      if (r.bottom < -200 || r.top > H + 200) return;
      n.style.setProperty('--py', ((r.top - H * 0.3) * -0.18).toFixed(1) + 'px');
    });
  }
  window.addEventListener('scroll', parallax, { passive: true });
  parallax();

  /* ================================================================== 5. redactions */
  $$('.prose').forEach(function (p) {
    $$('.redact', p).forEach(function (m, i) { m.style.setProperty('--i', i); });
  });

  /* ================================================================== 6. hover glitch on buttons + magnetic primaries */
  var GL = '!<>-_\\/[]{}=+*^?#01$%&';
  function scrambleText(el) {
    if (reduced || el._scr) return;
    el._scr = true;
    var nodes = [], walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
    while (walker.nextNode()) if (walker.currentNode.nodeValue.trim()) nodes.push(walker.currentNode);
    var orig = nodes.map(function (n) { return n.nodeValue; });
    var f = 0, total = 10;
    (function tick() {
      f++;
      nodes.forEach(function (n, i) {
        var s = orig[i], out = '';
        for (var c = 0; c < s.length; c++) {
          out += (s[c] === ' ' || c < (f / total) * s.length) ? s[c] : GL[Math.floor(Math.random() * GL.length)];
        }
        n.nodeValue = out;
      });
      if (f < total) setTimeout(tick, 28);
      else { nodes.forEach(function (n, i) { n.nodeValue = orig[i]; }); el._scr = false; }
    })();
  }
  if (fine) {
    $$('.nav-links a, .btn, .btn-ghost, .btn-shell, .go, .lab-tabs button, .loot-item b').forEach(function (b) {
      b.addEventListener('mouseenter', function () { scrambleText(b); });
    });
    $$('.btn-primary, .btn-shell').forEach(function (b) {
      if (reduced) return;
      b.addEventListener('pointermove', function (e) {
        var r = b.getBoundingClientRect();
        var dx = (e.clientX - (r.left + r.width / 2)) / r.width, dy = (e.clientY - (r.top + r.height / 2)) / r.height;
        b.style.transform = 'translate(' + (dx * 10).toFixed(1) + 'px,' + (dy * 8).toFixed(1) + 'px)';
      });
      b.addEventListener('pointerleave', function () { b.style.transform = ''; });
    });
  }

  /* ================================================================== 7. live engagement log in the hero */
  (function heroLog() {
    var box = $('hero-log');
    if (!box) return;
    var LOG = [
      ['ok', '10.0.1.14   22/tcp   open   OpenSSH 9.6p1'],
      ['info', 'ffuf  /backup  [Status: 200, Size: 4127]'],
      ['ok', 'sqlmap: GET param \'id\' is injectable (boolean blind)'],
      ['bad', 'JWT accepted with alg=none on /api/auth'],
      ['info', 'hashcat: 4/9 NTLM cracked · best64.rule'],
      ['ok', 'linpeas: (root) NOPASSWD: /usr/bin/vim'],
      ['info', 'burp intruder 412/1000 · 3 anomalies'],
      ['ok', 'smb: guest read on \\\\10.0.2.7\\backups'],
      ['bad', 'waf: payload blocked · rule 942100'],
      ['info', 'nmap 10.0.3.0/24 · 14 hosts up'],
      ['ok', 'DC01: domain admin · krbtgt hash dumped'],
      ['info', 'report.pdf · 3 critical · 5 high · 9 medium']
    ];
    var i = 0, fmt;
    try { fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }); } catch (e) { fmt = null; }
    function add() {
      var l = LOG[i++ % LOG.length];
      var row = document.createElement('p');
      row.className = 'hl ' + l[0];
      var ts = document.createElement('span');
      ts.className = 'ts';
      ts.textContent = (fmt ? fmt.format(new Date()) : '') + ' ';
      var tag = document.createElement('b');
      tag.textContent = l[0] === 'ok' ? '[+] ' : l[0] === 'bad' ? '[!] ' : '[*] ';
      row.appendChild(ts); row.appendChild(tag); row.appendChild(document.createTextNode(l[1]));
      box.appendChild(row);
      while (box.children.length > 7) box.removeChild(box.firstChild);
    }
    for (var s = 0; s < 4; s++) add();
    if (!reduced) setInterval(function () { if (!document.hidden && window.scrollY < window.innerHeight) add(); }, 1700);
  })();

  /* ================================================================== 8. exfil progress */
  (function exfilBar() {
    var bar = $('exfil-bar');
    if (!bar) return;
    var fill = $('xb-fill'), pct = $('xb-pct'), msg = $('xb-msg');
    var io = new IntersectionObserver(function (entries) {
      if (!entries[0].isIntersecting) return;
      io.disconnect();
      var t0 = performance.now(), D = reduced ? 1 : 2200;
      (function tick(now) {
        var k = clamp((now - t0) / D, 0, 1), e = 1 - Math.pow(1 - k, 2);
        fill.style.width = (e * 100).toFixed(1) + '%';
        pct.textContent = Math.round(e * 100) + '%';
        msg.textContent = k < 1 ? 'exfiltrating loot.tgz · ' + Math.round(e * 2148) + ' / 2148 bytes' : 'loot.tgz · 5 files · transfer complete · no alerts fired';
        if (k < 1) requestAnimationFrame(tick); else bar.classList.add('done');
      })(t0);
    }, { threshold: 0.6 });
    io.observe(bar);
  })();
})();
