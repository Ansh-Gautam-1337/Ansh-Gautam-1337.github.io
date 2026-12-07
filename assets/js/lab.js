/* lab.js: three small labs. Everything user-typed is rendered with textContent, never innerHTML.
   (A pentester's portfolio with an XSS in its own XSS demo would be a very short story.) */
(function () {
  'use strict';

  var AG = window.AG || {};
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  /* ================================================================== tabs */
  var tabs = Array.prototype.slice.call(document.querySelectorAll('.lab-tabs [role="tab"]'));
  function selectTab(name, focus) {
    tabs.forEach(function (t) {
      var on = t.getAttribute('data-tab') === name;
      t.setAttribute('aria-selected', on ? 'true' : 'false');
      t.tabIndex = on ? 0 : -1;
      var pane = $(t.getAttribute('aria-controls'));
      if (pane) pane.hidden = !on;
      if (on && focus) t.focus();
    });
  }
  tabs.forEach(function (t, i) {
    t.addEventListener('click', function () { selectTab(t.getAttribute('data-tab')); });
    t.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      var next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
      selectTab(next.getAttribute('data-tab'), true);
    });
  });
  document.querySelectorAll('[data-lab]').forEach(function (a) {
    a.addEventListener('click', function () { selectTab(a.getAttribute('data-lab')); });
  });
  AG.selectLab = selectTab;

  /* ================================================================== WAF */
  var RULES = [
    { id: '942100', fam: 'SQLi', name: 'boolean tautology', re: /(['"`]\s*\)?\s*\b(or|and|xor)\b)|(\b(or|and|xor)\b\s+\(?\s*['"]?\w+['"]?\s*(=|<|>|<>|!=|\blike\b)\s*['"]?\w+)/i },
    { id: '942190', fam: 'SQLi', name: 'UNION-based', re: /\bunion\b[\s(]+(all\s+|distinct\s+)?\(?\s*select\b/i },
    { id: '942160', fam: 'SQLi', name: 'time-based blind', re: /\b(sleep|benchmark|pg_sleep)\s*\(|\bwaitfor\s+delay\b/i },
    { id: '942440', fam: 'SQLi', name: 'comment termination', re: /['"`]\s*(--|#|\/\*)/ },
    { id: '942350', fam: 'SQLi', name: 'stacked query', re: /;\s*(drop|delete|insert|update|shutdown|exec)\b/i },
    { id: '941110', fam: 'XSS', name: 'script tag', re: /<\s*\/?\s*script\b/i },
    { id: '941160', fam: 'XSS', name: 'event handler', re: /<[^>]*\bon[a-z]+\s*=|\bon(load|error|mouseover|focus|click|toggle|begin|animationstart)\s*=/i },
    { id: '941170', fam: 'XSS', name: 'javascript: URI', re: /\bjavascript\s*:/i },
    { id: '941180', fam: 'XSS', name: 'dangerous element', re: /<\s*(iframe|object|embed|base|meta|form)\b/i },
    { id: '930100', fam: 'LFI', name: 'path traversal', re: /(\.\.[\/\\])|(\/etc\/(passwd|shadow|hosts))|(win\.ini)/i },
    { id: '932100', fam: 'RCE', name: 'command injection', re: /(;|\|\|?|&&|`|\$\()\s*(cat|ls|id|whoami|uname|nc|ncat|bash|sh|curl|wget|ping|powershell|python3?)\b/i },
    { id: '944150', fam: 'JNDI', name: 'Log4Shell lookup', re: /\$\{\s*(jndi|lower|upper|env|sys|date|::-)/i },
    { id: '934130', fam: 'SSTI', name: 'template expression', re: /\{\{[\s\S]*\}\}|\{%[\s\S]*%\}|#\{[^}]*\}/ }
  ];

  function urlDecodeOnce(s) {
    try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch (e) {
      return s.replace(/%([0-9a-f]{2})/gi, function (_, h) { return String.fromCharCode(parseInt(h, 16)); });
    }
  }
  var NAMED = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&', sol: '/', lpar: '(', rpar: ')', colon: ':', semi: ';', tab: '\t', newline: '\n' };
  function entityDecode(s) {
    return s
      .replace(/&#x([0-9a-f]+);?/gi, function (_, h) { var c = parseInt(h, 16); return c < 0x110000 ? String.fromCodePoint(c) : _; })
      .replace(/&#(\d+);?/g, function (_, d) { var c = +d; return c < 0x110000 ? String.fromCodePoint(c) : _; })
      .replace(/&([a-z]+);/gi, function (m, n) { var v = NAMED[n.toLowerCase()]; return v === undefined ? m : v; });
  }

  function normalize(raw) {
    var steps = [{ k: 'raw', v: raw }];
    var cur = raw, n = 0, d;
    while (n < 4) { d = urlDecodeOnce(cur); if (d === cur) break; cur = d; n++; }
    steps.push({ k: n > 1 ? 'url-decode ×' + n : 'url-decode', v: cur });
    var prev;
    do { prev = cur; cur = entityDecode(cur); } while (cur !== prev);
    steps.push({ k: 'html entities', v: cur });
    cur = cur.normalize('NFKC');
    steps.push({ k: 'unicode NFKC', v: cur });
    cur = cur.replace(/\/\*!\d*\s*([\s\S]*?)\*\//g, ' $1 ').replace(/\/\*[\s\S]*?\*\//g, ' ');
    steps.push({ k: 'sql comments', v: cur });
    cur = cur.replace(/\u0000/g, '').replace(/[\s  -​]+/g, ' ').toLowerCase();
    steps.push({ k: 'case + space', v: cur });
    return steps;
  }

  function match(s) {
    for (var i = 0; i < RULES.length; i++) if (RULES[i].re.test(s)) return RULES[i];
    return null;
  }

  var wafMode = 'hardened';
  var wafIn = $('waf-in'), wafOut = $('waf-out'), wafRate = $('waf-rate'), wafReport = $('waf-report');
  var hits = [], limitedUntil = 0;

  function renderWaf(counted) {
    if (!wafIn || !wafOut) return;
    var raw = wafIn.value;
    var now = Date.now();
    hits = hits.filter(function (t) { return now - t < 10000; });
    if (counted && now >= limitedUntil) {
      hits.push(now);
      if (hits.length > 8) { limitedUntil = now + 5000; hits = []; }
    }
    if (wafRate) wafRate.textContent = (now < limitedUntil ? 'rate limited' : hits.length + ' / 8 requests') + ' · 10s window';

    wafOut.textContent = '';
    var reqLine = el('div', 'waf-step');
    reqLine.appendChild(el('span', 'k', '>'));
    reqLine.appendChild(el('span', 'k', 'request'));
    reqLine.appendChild(el('span', 'v', 'GET /search?q=' + (raw.length > 140 ? raw.slice(0, 140) + '…' : raw) + ' HTTP/1.1'));
    wafOut.appendChild(reqLine);

    if (now < limitedUntil) {
      var lim = el('div', 'waf-verdict limit');
      lim.appendChild(el('b', '', '429 Too Many Requests'));
      lim.appendChild(document.createTextNode(' · more than 8 requests in 10 seconds. The prototype rate-limits too. Cooling down…'));
      wafOut.appendChild(lim);
      setTimeout(function () { renderWaf(false); }, limitedUntil - now + 50);
      return;
    }
    if (!raw) {
      wafOut.appendChild(el('div', 'waf-verdict dim', 'Type a payload, or pick one of the examples.'));
      return;
    }

    var steps = normalize(raw);
    var hardRule = match(steps[steps.length - 1].v) || match(raw);
    var naiveRule = match(raw);
    var rule = wafMode === 'hardened' ? hardRule : naiveRule;

    if (wafMode === 'hardened') {
      steps.forEach(function (st, i) {
        var row = el('div', 'waf-step' + (i > 0 && st.v !== steps[i - 1].v ? ' changed' : ''));
        row.appendChild(el('span', 'k', String(i + 1)));
        row.appendChild(el('span', 'k', st.k));
        row.appendChild(el('span', 'v', i > 0 && st.v === steps[i - 1].v ? '(unchanged)' : st.v));
        wafOut.appendChild(row);
      });
    } else {
      var row = el('div', 'waf-step');
      row.appendChild(el('span', 'k', '1'));
      row.appendChild(el('span', 'k', 'match raw'));
      row.appendChild(el('span', 'v', raw));
      wafOut.appendChild(row);
    }

    var v = el('div', 'waf-verdict ' + (rule ? 'block' : 'pass'));
    if (rule) {
      v.appendChild(el('b', '', '403 Forbidden'));
      v.appendChild(document.createTextNode(' · rule ' + rule.id + ' · ' + rule.fam + ': ' + rule.name));
    } else {
      v.appendChild(el('b', '', '200 OK'));
      v.appendChild(document.createTextNode(' · no rule matched'));
    }
    wafOut.appendChild(v);

    if (wafMode === 'naive' && !naiveRule && hardRule) {
      var changed = steps.filter(function (st, i) { return i > 0 && st.v !== steps[i - 1].v; }).map(function (st) { return st.k; });
      wafOut.appendChild(el('div', 'waf-note', '↳ Bypass. Naive matching let this through, but the backend will decode it into an attack. Hardened mode catches it (rule ' + hardRule.id + ') after: ' + (changed.join(', ') || 'matching') + '.'));
    } else if (wafMode === 'hardened' && !rule && /['"<>;`$(){}|&%\\]/.test(raw)) {
      wafOut.appendChild(el('div', 'waf-note', '↳ Either this is harmless, or you just found a bypass. If it\'s the second one, report it below.'));
    }

    if (wafReport && AG.mailto) {
      wafReport.href = AG.mailto('WAF bypass from your portfolio', 'Mode: ' + wafMode + '\nPayload: ' + raw + '\n\nWhy I think it works:\n');
    }
  }

  if (wafIn) {
    var deb;
    wafIn.addEventListener('input', function () { clearTimeout(deb); deb = setTimeout(function () { renderWaf(false); }, 120); });
    wafIn.addEventListener('keydown', function (e) { if (e.key === 'Enter') renderWaf(true); });
    $('waf-send').addEventListener('click', function () { renderWaf(true); });
    document.querySelectorAll('#waf-presets button').forEach(function (b) {
      b.addEventListener('click', function () { wafIn.value = b.textContent; renderWaf(true); });
    });
    document.querySelectorAll('.seg [data-mode]').forEach(function (b) {
      b.addEventListener('click', function () {
        wafMode = b.getAttribute('data-mode');
        document.querySelectorAll('.seg [data-mode]').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
        renderWaf(false);
      });
    });
    if (wafReport) wafReport.addEventListener('click', function () {
      if (!wafReport.href || wafReport.getAttribute('href') === '#') wafReport.href = AG.mailto('WAF bypass from your portfolio', '');
    });
    wafIn.value = "' OR 1=1-- -";
    renderWaf(false);
  }

  /* ================================================================== password */
  var COMMON = ['123456', 'password', '12345678', 'qwerty', '123456789', '12345', '1234', '111111', '1234567', 'dragon', '123123',
    'baseball', 'abc123', 'football', 'monkey', 'letmein', '696969', 'shadow', 'master', '666666', 'qwertyuiop', '123321',
    'mustang', '1234567890', 'michael', '654321', 'superman', '1qaz2wsx', '7777777', '121212', '000000', 'qazwsx', '123qwe',
    'killer', 'trustno1', 'jordan', 'jennifer', 'zxcvbnm', 'asdfgh', 'hunter', 'buster', 'soccer', 'harley', 'batman', 'andrew',
    'tigger', 'sunshine', 'iloveyou', 'charlie', 'robert', 'thomas', 'hockey', 'ranger', 'daniel', 'starwars', '112233', 'george',
    'computer', 'michelle', 'jessica', 'pepper', '1111', 'zxcvbn', '555555', '11111111', '131313', 'freedom', '777777', 'pass',
    'maggie', '159753', 'aaaaaa', 'ginger', 'princess', 'joshua', 'cheese', 'amanda', 'summer', 'love', 'ashley', 'nicole',
    'chelsea', 'matthew', 'access', 'yankees', '987654321', 'dallas', 'austin', 'thunder', 'taylor', 'matrix', 'admin', 'welcome',
    'login', 'passw0rd', 'p@ssw0rd', 'admin123', 'root', 'toor', 'changeme', 'india123', 'qwerty123', 'password1', 'password123'];
  var WORDS = ['password', 'admin', 'welcome', 'login', 'dragon', 'monkey', 'master', 'shadow', 'sunshine', 'princess', 'football',
    'baseball', 'cricket', 'superman', 'batman', 'iloveyou', 'letmein', 'qwerty', 'hello', 'secret', 'summer', 'winter', 'spring',
    'autumn', 'monsoon', 'mumbai', 'india', 'delhi', 'bharat', 'love', 'google', 'microsoft', 'apple', 'samsung', 'angel', 'tiger',
    'lucky', 'super', 'star', 'money', 'king', 'queen', 'ansh', 'gautam', 'hacker', 'hack', 'kali', 'root', 'linux', 'computer',
    'internet', 'freedom', 'killer', 'soccer', 'pokemon', 'naruto', 'pass', 'word', 'user', 'test', 'guest', 'secure', 'company',
    'office', 'family', 'mother', 'father', 'friend', 'cool', 'dark', 'night', 'shadow', 'magic', 'black', 'white', 'red', 'blue'];
  WORDS.sort(function (a, b) { return b.length - a.length; });
  var LEET = { '@': 'a', '4': 'a', '3': 'e', '1': 'i', '!': 'i', '0': 'o', '$': 's', '5': 's', '7': 't', '+': 't' };
  var ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm', '1234567890', '!@#$%^&*()', '1qaz2wsx3edc', 'qazwsxedc'];

  function analyze(pw) {
    var chars = Array.from(pw), n = chars.length;
    var pool = 0;
    if (/[a-z]/.test(pw)) pool += 26;
    if (/[A-Z]/.test(pw)) pool += 26;
    if (/\d/.test(pw)) pool += 10;
    if (/[^a-zA-Z0-9\u0080-￿]/.test(pw)) pool += 33;
    if (/[^\x00-\x7f]/.test(pw)) pool += 100;
    var lg = Math.log2(Math.max(pool, 2));
    var naive = n * lg;
    var lower = chars.map(function (c) { return c.toLowerCase(); });
    var de = lower.map(function (c) { return LEET[c] || c; }).join('');
    var flags = [];

    var ci = COMMON.indexOf(lower.join('')), cd = COMMON.indexOf(de);
    if (ci !== -1 || cd !== -1) {
      var rank = Math.max(0, Math.min(ci === -1 ? 999 : ci, cd === -1 ? 999 : cd));
      flags.push('In the top-100 leaked passwords. It is in every wordlist ever made.');
      return { n: n, pool: pool, naive: naive, bits: Math.log2(rank + 2), flags: flags };
    }

    var used = new Array(n).fill(false), bits = 0;
    function free(i, len) { for (var k = i; k < i + len; k++) if (used[k]) return false; return true; }
    function take(i, len) { for (var k = i; k < i + len; k++) used[k] = true; }

    WORDS.forEach(function (w) {
      var from = 0, idx;
      while ((idx = de.indexOf(w, from)) !== -1) {
        from = idx + 1;
        if (!free(idx, w.length)) continue;
        take(idx, w.length);
        var orig = chars.slice(idx, idx + w.length).join('');
        var leet = orig.toLowerCase() !== w;
        var caps = /[A-Z]/.test(orig.slice(1));
        bits += Math.log2(WORDS.length * 40) + (leet ? 1 : 0) + (caps ? 2 : 0);
        if (w === 'ansh' || w === 'gautam') flags.push('Contains "' + w + '". A targeted wordlist tries the target\'s own name first.');
        else flags.push('Dictionary word "' + w + '"' + (leet ? ', and leetspeak is rule #1 in best64.rule' : '') + '.');
      }
    });

    // unknown words still aren't random: assume a ~50k-word dictionary
    var wre = /[a-z]{4,}/gi, wm, wordish = false;
    while ((wm = wre.exec(pw))) {
      var wl = wm[0].length;
      if (!free(wm.index, wl)) continue;
      var vr = (wm[0].match(/[aeiouy]/gi) || []).length / wl;
      if (vr < 0.2 || vr > 0.65) continue;
      take(wm.index, wl);
      bits += Math.min(wl * Math.log2(26), 15.6 + (/[A-Z]/.test(wm[0].slice(1)) ? 2 : 0));
      wordish = true;
    }
    if (wordish) flags.push('Looks like real words. Passphrases beat complexity rules, but crackers run word-combination attacks too.');

    var re = /(19[4-9]\d|20[0-3]\d)/g, m;
    while ((m = re.exec(pw))) {
      if (!free(m.index, 4)) continue;
      take(m.index, 4); bits += 7;
      flags.push('Year "' + m[0] + '". Birth and graduation years are the first suffix crackers append.');
    }

    ROWS.forEach(function (row) {
      for (var len = row.length; len >= 4; len--) {
        for (var st = 0; st + len <= row.length; st++) {
          var seq = row.slice(st, st + len);
          var rev = seq.split('').reverse().join('');
          [seq, rev].forEach(function (sq) {
            var from2 = 0, at;
            while ((at = lower.join('').indexOf(sq, from2)) !== -1) {
              from2 = at + 1;
              if (!free(at, sq.length)) continue;
              take(at, sq.length); bits += 5;
              flags.push('Keyboard walk / sequence "' + chars.slice(at, at + sq.length).join('') + '".');
            }
          });
        }
      }
    });

    var rep = /(.)\1{2,}/g;
    while ((m = rep.exec(pw))) {
      if (!free(m.index, m[0].length)) continue;
      take(m.index, m[0].length); bits += lg + Math.log2(m[0].length);
      flags.push('Repeated characters "' + m[0] + '".');
    }

    var rest = 0;
    for (var i = 0; i < n; i++) if (!used[i]) rest++;
    bits += rest * lg;
    if (/^[A-Z][a-z]+/.test(pw) && /[\d!@#$%]+$/.test(pw)) flags.push('Capital first, digits or a symbol last: the single most common pattern there is.');
    if (n < 10) flags.push('Under 10 characters. Length beats complexity.');

    return { n: n, pool: pool, naive: naive, bits: Math.min(bits, naive), flags: flags };
  }

  function fmtDur(sec) {
    if (!isFinite(sec) || sec > 1e30) return 'longer than the universe';
    if (sec < 1) return 'instantly';
    var units = [[31557600 * 1e9, 'billion years'], [31557600 * 1e6, 'million years'], [31557600 * 1e3, 'thousand years'],
      [31557600, 'years'], [86400, 'days'], [3600, 'hours'], [60, 'minutes'], [1, 'seconds']];
    for (var i = 0; i < units.length; i++) {
      if (sec >= units[i][0]) {
        var v = sec / units[i][0];
        if (units[i][1] === 'billion years' && v > 1000) return 'longer than the universe';
        return (v < 10 ? v.toFixed(1).replace(/\.0$/, '') : Math.round(v).toLocaleString('en-US')) + ' ' + units[i][1];
      }
    }
    return 'instantly';
  }

  var RATES = [
    ['online login, rate-limited', 10],
    ['bcrypt cost 10 · 1× RTX 4090', 5.7e3],
    ['MD5 · 1× RTX 4090', 164e9],
    ['NTLM · 1× RTX 4090', 288e9]
  ];

  var pwIn = $('pw-in'), pwOut = $('pw-out'), pwToggle = $('pw-toggle');
  function renderPw() {
    if (!pwOut) return;
    pwOut.textContent = '';
    var pw = pwIn.value;
    if (!pw) { pwOut.appendChild(el('p', 'dim small', 'Waiting for input. Try something you think is strong.')); return; }
    var r = analyze(pw);
    var meter = el('div', 'meter'); var fill = el('span');
    var pct = Math.min(100, (r.bits / 100) * 100);
    fill.style.width = pct.toFixed(1) + '%';
    fill.style.background = r.bits < 40 ? 'var(--red)' : r.bits < 64 ? 'var(--amber)' : 'var(--green)';
    meter.appendChild(fill); pwOut.appendChild(meter);

    var ntlmSec = Math.pow(2, r.bits) / 2 / 288e9;
    var verdict = ntlmSec < 3600 ? 'cracked' : ntlmSec < 31557600 ? 'weak' : ntlmSec < 31557600 * 1000 ? 'decent' : 'strong';
    var sum = el('div', 'pw-sum');
    [['verdict', verdict], ['effective entropy', r.bits.toFixed(1) + ' bits'], ['naive entropy', r.naive.toFixed(1) + ' bits'],
      ['length', String(r.n)], ['charset', String(r.pool)]].forEach(function (p) {
      var s = el('span', '', p[0] + ' '); s.appendChild(el('b', '', p[1])); sum.appendChild(s);
    });
    pwOut.appendChild(sum);

    var grid = el('div', 'pw-grid');
    RATES.forEach(function (rt) {
      var c = el('div');
      c.appendChild(el('span', '', rt[0]));
      var secs = Math.pow(2, r.bits) / 2 / rt[1];
      var b = el('b', '', fmtDur(secs));
      b.style.color = secs < 86400 ? 'var(--red)' : secs < 31557600 * 100 ? 'var(--amber)' : 'var(--green)';
      c.appendChild(b); grid.appendChild(c);
    });
    pwOut.appendChild(grid);

    if (r.flags.length) {
      var ul = el('ul', 'pw-flags');
      r.flags.slice(0, 6).forEach(function (f) { ul.appendChild(el('li', '', f)); });
      pwOut.appendChild(ul);
    }
  }
  if (pwIn) {
    pwIn.addEventListener('input', renderPw);
    pwToggle.addEventListener('click', function () {
      var show = pwIn.type === 'password';
      pwIn.type = show ? 'text' : 'password';
      pwToggle.textContent = show ? 'hide' : 'show';
      pwToggle.setAttribute('aria-pressed', show ? 'true' : 'false');
    });
    renderPw();
  }

  /* ================================================================== homograph */
  var SCRIPTS = [];
  try {
    SCRIPTS = [['Latin', /\p{Script=Latin}/u], ['Cyrillic', /\p{Script=Cyrillic}/u], ['Greek', /\p{Script=Greek}/u],
      ['Armenian', /\p{Script=Armenian}/u], ['Cherokee', /\p{Script=Cherokee}/u], ['Devanagari', /\p{Script=Devanagari}/u]];
  } catch (e) { SCRIPTS = []; }
  function scriptOf(ch) {
    var cp = ch.codePointAt(0);
    if (cp < 128) return /[a-z]/i.test(ch) ? 'Latin' : 'ASCII';
    for (var i = 0; i < SCRIPTS.length; i++) if (SCRIPTS[i][1].test(ch)) return SCRIPTS[i][0];
    return 'other';
  }
  function toAscii(domain) {
    try { return new URL('http://' + domain).hostname; } catch (e) { return null; }
  }
  var idnOut = $('idn-out'), idnIn = $('idn-in');
  function renderIdn(domain, picked) {
    if (!idnOut) return;
    idnOut.textContent = '';
    domain = (domain || '').trim();
    if (!domain) return;
    var chars = Array.from(domain);
    var alien = chars.some(function (c) { return c.codePointAt(0) > 127; });
    var ascii = toAscii(domain);
    var verdict = el('p', 'verdict');
    if (alien) {
      verdict.appendChild(el('b', 'bad', picked ? 'That was the fake. ' : 'Lookalike characters. '));
      verdict.appendChild(document.createTextNode('Your browser would actually connect to '));
      verdict.appendChild(el('b', 'bad', ascii || '(invalid hostname)'));
      verdict.appendChild(document.createTextNode('.'));
    } else {
      verdict.appendChild(el('b', 'good', picked ? 'Correct, that one is real. ' : 'Plain ASCII. '));
      verdict.appendChild(document.createTextNode('What you see is what you connect to: ' + (ascii || domain) + '.'));
    }
    idnOut.appendChild(verdict);
    var row = el('div', 'idn-chars');
    chars.forEach(function (c) {
      var sc = scriptOf(c);
      var box = el('div', c.codePointAt(0) > 127 ? 'alien' : '');
      box.appendChild(el('b', '', c));
      box.appendChild(el('span', '', 'U+' + c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')));
      box.appendChild(el('span', '', sc));
      row.appendChild(box);
    });
    idnOut.appendChild(row);
    if (alien) idnOut.appendChild(el('p', 'dim small', 'Modern browsers often show the xn-- form in the address bar for mixed-script names. Email clients, chat apps and printed QR codes usually don\'t.'));
  }
  document.querySelectorAll('#idn-pick button').forEach(function (b) {
    b.addEventListener('click', function () {
      document.querySelectorAll('#idn-pick button').forEach(function (x) {
        x.classList.add(/[^\x00-\x7f]/.test(x.getAttribute('data-d')) ? 'fake' : 'real');
      });
      renderIdn(b.getAttribute('data-d'), true);
    });
  });
  if (idnIn) idnIn.addEventListener('input', function () { renderIdn(idnIn.value, false); });
})();
