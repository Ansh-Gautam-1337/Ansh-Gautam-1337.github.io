/* core.js: shared state, flag registry, hashing, toasts. Loaded first. */
(function () {
  'use strict';

  var AG = (window.AG = {});

  /* ---------- tiny event bus ---------- */
  var listeners = {};
  AG.on = function (evt, fn) { (listeners[evt] = listeners[evt] || []).push(fn); };
  AG.emit = function (evt, data) {
    (listeners[evt] || []).forEach(function (fn) {
      try { fn(data); } catch (err) { console.error(err); }
    });
  };

  AG.reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- storage that never throws (private mode, blocked storage) ---------- */
  AG.store = {
    get: function (k, d) {
      try { var v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; }
    },
    set: function (k, v) {
      try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ }
    }
  };

  /* ---------- light obfuscation. Not security: just keeps strings out of a casual grep. ---------- */
  var KEY = 'mumbai1337';
  AG.unx = function (hex) {
    var out = '';
    for (var i = 0; i < hex.length; i += 2) {
      out += String.fromCharCode(parseInt(hex.substr(i, 2), 16) ^ KEY.charCodeAt((i / 2) % KEY.length));
    }
    return out;
  };

  /* ---------- SHA-256: WebCrypto when available, pure JS otherwise (plain-http LAN testing) ---------- */
  function toHex(buf) {
    return Array.prototype.map.call(new Uint8Array(buf), function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }

  var PRIMES = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61, 67, 71, 73, 79, 83, 89, 97, 101, 103, 107,
    109, 113, 127, 131, 137, 139, 149, 151, 157, 163, 167, 173, 179, 181, 191, 193, 197, 199, 211, 223, 227, 229, 233, 239,
    241, 251, 257, 263, 269, 271, 277, 281, 283, 293, 307, 311];
  function frac32(x) { return ((x - Math.floor(x)) * 4294967296) >>> 0; }
  var K = PRIMES.map(function (p) { return frac32(Math.cbrt(p)); });
  var H0 = PRIMES.slice(0, 8).map(function (p) { return frac32(Math.sqrt(p)); });

  function sha256js(bytes) {
    var rotr = function (v, n) { return (v >>> n) | (v << (32 - n)); };
    var l = bytes.length;
    var padded = new Uint8Array(((l + 9 + 63) >> 6) << 6);
    padded.set(bytes);
    padded[l] = 0x80;
    var dv = new DataView(padded.buffer);
    var bits = l * 8;
    dv.setUint32(padded.length - 4, bits >>> 0);
    dv.setUint32(padded.length - 8, Math.floor(bits / 4294967296));
    var h = H0.slice();
    var w = new Uint32Array(64);
    for (var off = 0; off < padded.length; off += 64) {
      for (var i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
      for (i = 16; i < 64; i++) {
        var s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        var s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
      }
      var a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
      for (i = 0; i < 64; i++) {
        var S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        var ch = (e & f) ^ (~e & g);
        var t1 = (hh + S1 + ch + K[i] + w[i]) | 0;
        var S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var t2 = (S0 + maj) | 0;
        hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
      h[4] = (h[4] + e) | 0; h[5] = (h[5] + f) | 0; h[6] = (h[6] + g) | 0; h[7] = (h[7] + hh) | 0;
    }
    return h.map(function (x) { return (x >>> 0).toString(16).padStart(8, '0'); }).join('');
  }
  AG._sha256js = sha256js;

  AG.sha256 = function (str) {
    var data = new TextEncoder().encode(str);
    if (window.crypto && window.crypto.subtle) {
      return window.crypto.subtle.digest('SHA-256', data).then(toHex, function () { return sha256js(data); });
    }
    return Promise.resolve(sha256js(data));
  };

  /* ---------- the CTF ---------- */
  // Only hashes live here. The flags themselves are where they belong.
  AG.flags = [
    { id: 'source', name: 'view-source', hash: 'a7c3622287252e302df93d98a463eb89c4c35cea78bde4951eae6df9e35bea8b',
      hints: ['Developers leave notes in places browsers never render.', 'View the page source (Ctrl+U). The note is encoded, not encrypted.'] },
    { id: 'robots', name: 'robots.txt', hash: '0edfe4caa544d786fede916e204bacaca282d976f28a06d350ca00f9386e5f66',
      hints: ['Crawlers get a list of places they are asked not to go. So do you.', 'Read /robots.txt. "Disallow" is a request, not access control.'] },
    { id: 'cookie', name: 'cookie tampering', hash: 'f03dc6afa3d259966df2ce217c72d967ea6c0817baaf03ef056d006fbab69625',
      hints: ['This site sets exactly one cookie, and it decides who you are.', 'DevTools > Application > Cookies. The value is base64 of a role name. What would an admin\'s look like? Reload after.'] },
    { id: 'wellknown', name: 'security.txt', hash: 'b9494854a75ff17c0bfd63f7f5d7868b7084f6bd3d339b4bea14e7f343d36ef2',
      hints: ['There is an RFC that tells researchers how to reach a site\'s security team.', 'RFC 9116 lives at /.well-known/security.txt. Read the comments too.'] },
    { id: 'root', name: 'privesc', hash: '11e9a2c026cb2a99c62d62f12cadb8a6c1ca9482e80b8e142c82e6abb2a14515',
      hints: ['In the shell you are ansh. Find out what ansh is allowed to run as root.', 'Run sudo -l. Then look the binary up on GTFOBins.'] }
  ];
  AG.FLAG_TOTAL = AG.flags.length;

  AG.found = function () {
    var f = AG.store.get('ag.flags', []);
    return Array.isArray(f) ? f.filter(function (id) { return AG.flags.some(function (x) { return x.id === id; }); }) : [];
  };

  if (!AG.store.get('ag.t0', 0)) AG.store.set('ag.t0', Date.now());
  AG.elapsed = function () {
    var ms = Math.max(0, (AG.store.get('ag.done', 0) || Date.now()) - AG.store.get('ag.t0', Date.now()));
    var s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    var pad = function (n) { return String(n).padStart(2, '0'); };
    return (h ? h + 'h ' : '') + pad(m) + 'm ' + pad(r) + 's';
  };

  AG.capture = function (id) {
    var found = AG.found();
    var flag = AG.flags.filter(function (x) { return x.id === id; })[0];
    if (!flag) return null;
    if (found.indexOf(id) !== -1) return { flag: flag, dup: true, count: found.length };
    found.push(id);
    AG.store.set('ag.flags', found);
    if (found.length === AG.FLAG_TOTAL) AG.store.set('ag.done', Date.now());
    AG.emit('flag', { flag: flag, count: found.length });
    return { flag: flag, dup: false, count: found.length };
  };

  AG.submit = function (raw) {
    var candidate = String(raw || '').trim();
    return AG.sha256(candidate).then(function (hash) {
      var flag = AG.flags.filter(function (x) { return x.hash === hash; })[0];
      if (!flag) return { ok: false };
      var r = AG.capture(flag.id);
      return { ok: true, flag: flag, dup: r.dup, count: r.count };
    });
  };

  var hintLevel = {};
  AG.nextHint = function () {
    var found = AG.found();
    var next = AG.flags.filter(function (f) { return found.indexOf(f.id) === -1; })[0];
    if (!next) return null;
    var lvl = Math.min((hintLevel[next.id] || 0), next.hints.length - 1);
    hintLevel[next.id] = lvl + 1;
    return { flag: next, text: next.hints[lvl], level: lvl + 1, of: next.hints.length };
  };

  /* ---------- the one cookie ---------- */
  function readCookie(name) {
    var m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
    return m ? m[1] : null;
  }
  var role = readCookie('role');
  if (role === null) {
    document.cookie = 'role=Z3Vlc3Q=; path=/; max-age=2592000; SameSite=Lax';
    role = 'Z3Vlc3Q=';
  }
  AG.role = 'guest';
  try {
    var decoded = atob(decodeURIComponent(role).trim()).trim().toLowerCase();
    if (decoded) AG.role = decoded;
  } catch (e) { AG.role = 'guest'; }
  AG.admin = AG.role === 'admin' || AG.role === 'root';

  /* ---------- toasts ---------- */
  AG.toast = function (title, body, kind) {
    var box = document.getElementById('toasts');
    if (!box) return;
    var t = document.createElement('div');
    t.className = 'toast' + (kind ? ' ' + kind : '');
    var b = document.createElement('b');
    b.textContent = title;
    t.appendChild(b);
    if (body) t.appendChild(document.createTextNode(body));
    box.appendChild(t);
    setTimeout(function () { t.classList.add('out'); }, 4200);
    setTimeout(function () { t.remove(); }, 4600);
  };

  /* ---------- email, kept out of the HTML so scrapers don't get it ---------- */
  AG.EMAIL_HEX = '0a1418160004505d405f54465856210e5c525a5b4316020f';
  AG.email = function () { return AG.unx(AG.EMAIL_HEX); };
  AG.mailto = function (subject, body) {
    var q = [];
    if (subject) q.push('subject=' + encodeURIComponent(subject));
    if (body) q.push('body=' + encodeURIComponent(body));
    return 'mailto:' + AG.email() + (q.length ? '?' + q.join('&') : '');
  };

  AG.SITE = location.origin + location.pathname.replace(/[^/]*$/, '');
})();
