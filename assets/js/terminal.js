/* terminal.js: a small fake zsh with a fake filesystem, real pipes, real HTTP to this origin,
   and one deliberately misconfigured sudo rule. */
(function () {
  'use strict';

  var AG = window.AG;
  function $(id) { return document.getElementById(id); }
  var term = $('term'), outEl = $('term-out'), input = $('term-in'), promptEl = $('term-prompt'),
    ps2 = $('term-ps2'), body = $('term-body'), titleEl = $('term-title');
  if (!term || !AG) return;

  var HOME = '/home/ansh';
  var S = { user: 'ansh', cwd: HOME, mode: 'sh', busy: false, vimSudo: false, pwTries: 0, pwLabel: '', pwDone: null, welcomed: false };
  var hist = AG.store.get('ag.hist', []);
  if (!Array.isArray(hist)) hist = [];
  var hIdx = hist.length;
  var loadedAt = Date.now();

  /* ================================================================== output */
  var MARK = /\[\[(\w+):([\s\S]*?)\]\]/g;
  function safeHref(h) { return /^(https?:|mailto:|#|assets\/|\.\/)/i.test(h) ? h : '#'; }
  function fmt(str) {
    var frag = document.createDocumentFragment(), last = 0, m;
    MARK.lastIndex = 0;
    while ((m = MARK.exec(str))) {
      if (m.index > last) frag.appendChild(document.createTextNode(str.slice(last, m.index)));
      if (m[1] === 'a') {
        var parts = m[2].split('|'), a = document.createElement('a');
        a.href = safeHref(parts[0]); a.textContent = parts[1] || parts[0];
        if (/^https?:|^assets\//.test(parts[0])) { a.target = '_blank'; a.rel = 'noopener'; }
        frag.appendChild(a);
      } else {
        var sp = document.createElement('span'); sp.className = 'c-' + m[1]; sp.textContent = m[2]; frag.appendChild(sp);
      }
      last = MARK.lastIndex;
    }
    if (last < str.length) frag.appendChild(document.createTextNode(str.slice(last)));
    return frag;
  }
  // user-supplied text must never be parsed as markup
  function esc(s) { return String(s).replace(/\[\[/g, '[\u200b['); }
  function raw(s) { return { raw: String(s) }; }
  function plain(line) {
    if (line && typeof line === 'object') return line.raw;
    return String(line).replace(MARK, function (_, t, x) { return t === 'a' ? (x.split('|')[1] || x.split('|')[0]) : x; });
  }
  function printLine(line) {
    var d = document.createElement('div'); d.className = 'l';
    if (line && typeof line === 'object') d.textContent = line.raw; else d.appendChild(fmt(String(line)));
    outEl.appendChild(d);
    scroll();
  }
  function scroll() { body.scrollTop = body.scrollHeight; }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  async function printAll(lines, slow) {
    if (!lines) return;
    for (var i = 0; i < lines.length; i++) {
      printLine(lines[i]);
      if (slow && !AG.reduced) await wait(slow);
    }
  }
  function span(cls, text) { var s = document.createElement('span'); if (cls) s.className = cls; s.textContent = text; return s; }

  /* ================================================================== prompt */
  function displayPath() {
    var home = S.user === 'root' ? '/root' : HOME;
    if (S.cwd === home) return '~';
    if (S.cwd.indexOf(home + '/') === 0) return '~' + S.cwd.slice(home.length);
    return S.cwd;
  }
  function promptNode() {
    var d = document.createElement('div');
    d.appendChild(span('c-b', '┌──('));
    d.appendChild(span(S.user === 'root' ? 'c-r' : 'c-b', S.user + '㉿gautam'));
    d.appendChild(span('c-b', ')-['));
    d.appendChild(span('c-w', displayPath()));
    d.appendChild(span('c-b', ']'));
    return d;
  }
  function ps2Node() {
    var f = document.createDocumentFragment();
    f.appendChild(span('c-b', '└─'));
    f.appendChild(span(S.user === 'root' ? 'c-r' : 'c-b', S.user === 'root' ? '# ' : '$ '));
    return f;
  }
  function renderPrompt() {
    promptEl.textContent = ''; ps2.textContent = '';
    term.classList.toggle('pw', S.mode === 'pw');
    if (S.mode === 'sh') {
      promptEl.hidden = false;
      promptEl.appendChild(promptNode());
      ps2.appendChild(ps2Node());
      input.placeholder = '';
    } else if (S.mode === 'vim') {
      promptEl.hidden = true;
      input.placeholder = 'type :q to exit (or don\'t)';
    } else if (S.mode === 'pw') {
      promptEl.hidden = true;
      ps2.textContent = S.pwLabel;
      input.placeholder = '';
    }
    titleEl.textContent = S.user + '@gautam: ' + displayPath() + (S.mode === 'vim' ? ' (vim)' : '');
  }
  function echoCommand(cmd) {
    if (S.mode === 'sh') {
      outEl.appendChild(promptNode());
      var l = document.createElement('div'); l.className = 'l';
      l.appendChild(ps2Node()); l.appendChild(document.createTextNode(cmd));
      outEl.appendChild(l);
    } else if (S.mode === 'vim') {
      printLine(raw(cmd));
    } else {
      printLine(raw(S.pwLabel));
    }
    scroll();
  }

  /* ================================================================== filesystem */
  function D(perm) { return { t: 'd', perm: perm || '' }; }
  function F(c, perm) { return { t: 'f', c: c, perm: perm || '' }; }
  function R(url) { return { t: 'r', url: url }; }
  var BIN = '\u007fELF\u0002\u0001\u0001 (binary file. you wanted to run it, not read it.)';

  var FS = {
    '/': D(), '/bin': D(), '/etc': D(), '/home': D(), '/root': D('root'), '/tmp': D(), '/usr': D(), '/usr/bin': D(),
    '/var': D(), '/var/log': D(), '/var/www': D(), '/var/www/html': D(), '/var/www/html/.well-known': D(),
    '/home/ansh': D(), '/home/ansh/projects': D(), '/home/ansh/writeups': D(), '/home/ansh/.ssh': D(),

    '/home/ansh/about.txt': F([
      'Ansh Gautam. Penetration tester. Mumbai, India (open to remote).',
      '',
      'M.Sc. Cybersecurity, University of Mumbai (CGPA 8.50)',
      'Assistant Professor, Cybersecurity & IT, MVM Education Campus',
      'TryHackMe top 6% globally · 67 rooms · 8,280 points',
      'CAAPT: Certified Android Application Penetration Tester',
      'Published: "Advanced Techniques for Preventing the Bypass of Web Application Firewalls" (IJAMRED, 2025)',
      '',
      'Looking for: Penetration Tester / VAPT role.',
      '[[d:next: ]][[w:contact]][[d:, ]][[w:open resume]][[d:, or ]][[w:man ansh]]'
    ]),
    '/home/ansh/skills.txt': F([
      '[[r:offensive]]   web app pentesting, network pentesting, VAPT, Linux & Windows privesc,',
      '            Android app pentesting, password attacks, phishing & social engineering,',
      '            Wi-Fi security testing, prompt injection, OWASP Top 10',
      '[[r:tools]]       nmap, metasploit, hydra, burp suite, sqlmap, gobuster, ffuf, nikto, nessus,',
      '            wireshark, john, hashcat, kali, dvwa',
      '[[r:defensive]]   WAF (SafeLine, custom prototype), UFW, firewalld, SSH hardening, CIS Benchmarks,',
      '            Active Directory, VMware ESXi, Xen Server, Docker, Portainer, OpenWrt',
      '[[r:code]]        python, bash, php, mysql, wordpress',
      '[[r:os]]          kali, RHEL, windows, windows server, macos'
    ]),
    '/home/ansh/contact.txt': F(function () { return contactLines(); }),
    '/home/ansh/resume.pdf': F(['%PDF-1.7', '%\u00e2\u00e3\u00cf\u00d3', '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj', '\u0000\u0000\u0000 (binary)', '', '[[d:that\'s a PDF. try ]][[w:open resume]]']),
    '/home/ansh/notes.txt': F([
      '- renew security.txt before it expires. RFC 9116 says it MUST have an Expires field',
      '- students keep asking how to exit vim. teach :q! first. never teach the other thing',
      '- the site trusts the role cookie. it is literally base64. fix after launch',
      '- reminder: robots.txt is a suggestion, not access control',
      '- apply: pentest / VAPT roles. update resume.pdf'
    ]),
    '/home/ansh/.bash_history': F([
      'nmap -sC -sV -oA scans/initial 10.10.84.12',
      'gobuster dir -u http://10.10.84.12 -w /usr/share/wordlists/dirb/common.txt -x php,txt',
      'python3 -c \'import pty; pty.spawn("/bin/bash")\'',
      'sudo -l',
      'sudo vim /etc/hosts',
      'curl -s localhost/.well-known/security.txt',
      'history -c'
    ]),
    '/home/ansh/.zshrc': F(['export EDITOR=vim', 'alias ll="ls -la"', 'alias please="sudo"', '# PROMPT is the kali default. obviously.']),
    '/home/ansh/.ssh/id_rsa': F(['-----BEGIN OPENSSH PRIVATE KEY-----', 'nice try. private keys do not go in portfolios.', '-----END OPENSSH PRIVATE KEY-----']),
    '/home/ansh/.ssh/authorized_keys': F(['# your key could be here.', '# run: contact']),
    '/home/ansh/projects/waf-prototype.md': F([
      '# Web Application Firewall (prototype) · M.Sc. project',
      'Detects SQL injection and XSS payloads in HTTP requests, with request rate limiting.',
      'Research: "Advanced Techniques for Preventing the Bypass of Web Application Firewalls", IJAMRED Vol.1 Iss.4 (2025)',
      '[[a:https://www.ijamred.com/volume1/issue4/IJAMRED-V1I4P32.pdf|read the paper]] · or attack the live model: [[w:open lab]]'
    ]),
    '/home/ansh/projects/linux-hardening-audit.md': F([
      '# Linux Hardening Audit Tool · Python',
      'CLI that audits Linux hosts against CIS Benchmarks: firewall state, SSH configuration,',
      'file permissions and password policy.'
    ]),
    '/home/ansh/projects/password-analyzer.md': F([
      '# Password Analyzer & Custom Wordlist Generator · Python',
      'Scores password strength by entropy and generates targeted wordlists for cracking assessments.',
      'try it: [[w:open lab]] (entropy.py tab)'
    ]),
    '/home/ansh/projects/aes256-vault.md': F([
      '# Secure File Storage with AES-256 · Python, PyQt5',
      'Cross-platform encrypted file vault: AES-256, PBKDF2 key derivation, SHA-256 integrity checks.'
    ]),
    '/home/ansh/writeups/backupcorp.md': F([
      '# BackupCorp (Linux)',
      '[[d:01]] command injection  [[r:→]]  [[d:02]] hardcoded credentials  [[r:→]]  [[d:03]] sudo abuse  [[r:→]]  [[r:# root]]',
      'full writeup: [[a:https://github.com/Ansh-Gautam-1337|github.com/Ansh-Gautam-1337]]'
    ]),
    '/home/ansh/writeups/advent-of-cyber-2025.md': F([
      '# TryHackMe Advent of Cyber 2025',
      'Completed 2024 and 2025. The full 2025 solution set is published on GitHub.'
    ]),

    '/etc/passwd': F([
      'root:x:0:0:root:/root:/usr/bin/zsh',
      'daemon:x:1:1:daemon:/usr/sbin:/usr/sbin/nologin',
      'www-data:x:33:33:www-data:/var/www:/usr/sbin/nologin',
      'sshd:x:110:65534::/run/sshd:/usr/sbin/nologin',
      'ansh:x:1000:1000:Ansh Gautam,,,:/home/ansh:/usr/bin/zsh',
      'recruiter:x:1001:1001:you?,,,:/home/recruiter:/usr/bin/hire-ansh'
    ]),
    '/etc/shadow': F([
      'root:*:20428:0:99999:7:::',
      'ansh:$y$j9T$n1c3.try$ThisIsNotARealHashSoPleaseDontPointHashcatAtIt:20428:0:99999:7:::',
      'recruiter:!:20428:0:99999:7:::'
    ], 'root'),
    '/etc/sudoers': F([
      'Defaults   env_reset',
      'Defaults   secure_path="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"',
      'root    ALL=(ALL:ALL) ALL',
      '# TODO(ansh): this is a finding. it is also how you got here.',
      'ansh    ALL=(root) NOPASSWD: /usr/bin/vim'
    ], 'root'),
    '/etc/hostname': F(['gautam']),
    '/etc/hosts': F(['127.0.0.1   localhost', '127.0.1.1   gautam ansh.gautam', '10.10.14.7  tun0 # vpn']),
    '/etc/os-release': F(['PRETTY_NAME="Kali GNU/Linux Rolling"', 'NAME="Kali GNU/Linux"', 'VERSION_ID="2026.4"', 'ID=kali', 'ID_LIKE=debian']),

    '/root/flag.txt': F(function () {
      setTimeout(function () { var r = AG.capture('root'); if (r && !r.dup) printLine('[[g:[+] flag captured automatically · ' + r.count + '/' + AG.FLAG_TOTAL + ']]'); }, 50);
      return ['[[r:' + AG.unx('0c1b1e0a1a0e455503555c1b1e3d17585c6c470732075d521514') + ']]'];
    }, 'root'),
    '/root/README': F([
      'If you got here through vim, you already know GTFOBins.',
      'NOPASSWD on anything with a shell escape is root for whoever finds it first.',
      'We should talk: [[w:contact]]'
    ], 'root'),

    '/var/log/auth.log': F([
      'Dec  6 13:58:02 gautam sshd[1201]: Accepted publickey for ansh from 10.10.14.7 port 51337 ssh2',
      'Dec  6 13:58:40 gautam sudo:     ansh : TTY=pts/0 ; PWD=/home/ansh ; USER=root ; COMMAND=/usr/bin/vim /etc/hosts',
      'Dec  6 13:59:11 gautam sudo:     ansh : 3 incorrect password attempts ; TTY=pts/0 ; PWD=/home/ansh ; USER=root ; COMMAND=/usr/bin/su'
    ]),
    '/var/www/html/index.html': R('./'),
    '/var/www/html/robots.txt': R('robots.txt'),
    '/var/www/html/humans.txt': R('humans.txt'),
    '/var/www/html/sitemap.xml': R('sitemap.xml'),
    '/var/www/html/.well-known/security.txt': R('.well-known/security.txt'),

    '/usr/bin/vim': F(BIN), '/usr/bin/nmap': F(BIN), '/usr/bin/curl': F(BIN), '/usr/bin/sudo': F(BIN), '/usr/bin/zsh': F(BIN),
    '/usr/bin/python3': F(BIN), '/usr/bin/hire-ansh': F(BIN), '/bin/sh': F(BIN), '/bin/bash': F(BIN)
  };

  function resolve(p) {
    var home = S.user === 'root' ? '/root' : HOME;
    if (!p || p === '~') return home;
    if (p.indexOf('~/') === 0) p = home + p.slice(1);
    var parts = (p.charAt(0) === '/' ? p : S.cwd + '/' + p).split('/');
    var stack = [];
    parts.forEach(function (s) { if (!s || s === '.') return; if (s === '..') stack.pop(); else stack.push(s); });
    return '/' + stack.join('/');
  }
  function children(dir) {
    var pre = dir === '/' ? '/' : dir + '/';
    return Object.keys(FS).filter(function (k) {
      return k.length > pre.length && k.indexOf(pre) === 0 && k.slice(pre.length).indexOf('/') === -1;
    }).map(function (k) { return k.slice(pre.length); }).sort();
  }
  function canRead(node) { return !node.perm || S.user === 'root'; }
  function content(node) {
    var c = typeof node.c === 'function' ? node.c() : node.c;
    return Array.isArray(c) ? c.slice() : [c];
  }
  function fetchText(rel) {
    var url = new URL(rel, AG.SITE);
    return fetch(url.href, { cache: 'no-store', credentials: 'same-origin' }).then(function (r) {
      if (!r.ok) throw new Error(String(r.status));
      return r.text();
    });
  }

  /* ================================================================== lexer */
  function lex(src) {
    var toks = [], cur = '', has = false, q = null, i = 0;
    var vars = { USER: S.user, HOME: S.user === 'root' ? '/root' : HOME, SHELL: '/usr/bin/zsh', PWD: S.cwd, HOSTNAME: 'gautam', TERM: 'xterm-256color' };
    function flush() { if (has) { toks.push({ w: cur }); cur = ''; has = false; } }
    while (i < src.length) {
      var c = src[i];
      if (q === "'") { if (c === "'") q = null; else cur += c; i++; continue; }
      if (c === '$' && /[A-Z_]/.test(src[i + 1] || '')) {
        var m = /^[A-Z_]+/.exec(src.slice(i + 1))[0];
        cur += vars[m] !== undefined ? vars[m] : ''; has = true; i += m.length + 1; continue;
      }
      if (q === '"') {
        if (c === '"') q = null;
        else if (c === '\\' && /["\\$`]/.test(src[i + 1] || '')) { cur += src[i + 1]; i++; }
        else cur += c;
        i++; continue;
      }
      if (c === "'" || c === '"') { q = c; has = true; i++; continue; }
      if (c === '\\' && i + 1 < src.length) { cur += src[i + 1]; has = true; i += 2; continue; }
      if (/\s/.test(c)) { flush(); i++; continue; }
      if (src.substr(i, 3) === '<<<') { flush(); toks.push({ op: '<<<' }); i += 3; continue; }
      var two = src.substr(i, 2);
      if (two === '&&' || two === '||' || two === '>>') { flush(); toks.push({ op: two }); i += 2; continue; }
      if (c === '|' || c === ';' || c === '>') { flush(); toks.push({ op: c }); i++; continue; }
      cur += c; has = true; i++;
    }
    if (q) return { error: 'zsh: unmatched ' + q };
    flush();
    return { toks: toks };
  }

  function parse(src) {
    var lx = lex(src);
    if (lx.error) return lx;
    var chains = [[]], cmd = { words: [] };
    chains[0].push(cmd);
    for (var i = 0; i < lx.toks.length; i++) {
      var t = lx.toks[i];
      if (t.w !== undefined) { cmd.words.push(t.w); continue; }
      if (t.op === '|') { cmd = { words: [] }; chains[chains.length - 1].push(cmd); continue; }
      if (t.op === ';' || t.op === '&&' || t.op === '||') { cmd = { words: [] }; chains.push([cmd]); continue; }
      if (t.op === '<<<') { var nx = lx.toks[++i]; cmd.here = nx && nx.w !== undefined ? nx.w : ''; continue; }
      if (t.op === '>' || t.op === '>>') { var f = lx.toks[++i]; cmd.redirect = f && f.w ? f.w : ''; continue; }
    }
    return { chains: chains.filter(function (c) { return c.some(function (x) { return x.words.length; }); }) };
  }

  /* ================================================================== commands */
  var C = {};
  var CMD_NAMES;

  function contactLines() {
    var e = AG.email();
    return [
      '[[r:email]]     [[a:mailto:' + e + '|' + e + ']]',
      '[[r:linkedin]]  [[a:https://www.linkedin.com/in/ansh-gautam10110/|linkedin.com/in/ansh-gautam10110]]',
      '[[r:github]]    [[a:https://github.com/Ansh-Gautam-1337|github.com/Ansh-Gautam-1337]]',
      '[[r:thm]]       [[a:https://tryhackme.com/p/AnshGautam|tryhackme.com/p/AnshGautam]]',
      '[[r:resume]]    [[a:assets/Ansh_Gautam_Resume.pdf|Ansh_Gautam_Resume.pdf]]',
      '',
      '[[d:or just type ]][[w:hire]]'
    ];
  }

  C.help = function () {
    return [
      '[[w:recon]]      whoami  id  ls  cat  cd  pwd  neofetch  history  uname  ifconfig  ps  whois',
      '[[w:offense]]    nmap  curl  ping  sudo  su  vim  ssh  linpeas',
      '[[w:pipes]]      grep  head  tail  wc  base64  rev  sort   [[d:e.g. cat notes.txt | grep cookie]]',
      '[[w:ctf]]        flags  submit <flag>  hint',
      '[[w:site]]       open <recon|enum|exploit|lab|privesc|persist|exfil|resume|linkedin|github|thm|paper>',
      '[[w:people]]     contact  hire  tldr  man ansh',
      '[[w:misc]]       clear  date  echo  exit',
      '',
      '[[d:tab completes. up/down for history. ctrl+l clears. esc closes.]]'
    ];
  };
  C.whoami = function () { return [S.user]; };
  C.id = function () {
    return [S.user === 'root' ? 'uid=0(root) gid=0(root) groups=0(root)'
      : 'uid=1000(ansh) gid=1000(ansh) groups=1000(ansh),4(adm),20(dialout),27(netdev),1337(redteam)'];
  };
  C.hostname = function () { return ['gautam']; };
  C.pwd = function () { return [S.cwd]; };
  C.uname = function (a) {
    return [a.indexOf('-a') !== -1 ? 'Linux gautam 6.11.2-amd64 #1 SMP PREEMPT_DYNAMIC Kali 6.11.2-1kali1 x86_64 GNU/Linux' : 'Linux'];
  };
  C.date = function () { return [new Date().toString()]; };
  C.uptime = function () {
    var m = Math.floor((Date.now() - loadedAt) / 60000);
    return [' ' + new Date().toTimeString().slice(0, 8) + ' up ' + m + ' min,  1 user,  load average: 0.13, 0.37, 0.13'];
  };
  C.echo = function (a) { return [raw(a.filter(function (x) { return x !== '-n' && x !== '-e'; }).join(' '))]; };
  C.history = function () { return hist.map(function (h, i) { return raw(String(i + 1).padStart(5) + '  ' + h); }); };
  C.clear = function () { outEl.textContent = ''; return null; };

  C.ls = function (a) {
    var flags = a.filter(function (x) { return x.charAt(0) === '-'; }).join('');
    var all = /a/.test(flags), long = /l/.test(flags);
    var targets = a.filter(function (x) { return x.charAt(0) !== '-'; });
    if (!targets.length) targets = ['.'];
    var res = [];
    targets.forEach(function (t) {
      var p = resolve(t), node = FS[p];
      if (!node) { res.push(raw('ls: cannot access \'' + t + '\': No such file or directory')); return; }
      if (node.t !== 'd') { res.push(raw(t)); return; }
      if (!canRead(node)) { res.push(raw('ls: cannot open directory \'' + t + '\': Permission denied')); return; }
      var names = children(p).filter(function (n) { return all || n.charAt(0) !== '.'; });
      if (targets.length > 1) res.push(raw(t + ':'));
      if (long) {
        res.push('total ' + (names.length * 4));
        if (all) { res.push('drwxr-xr-x  2 ' + owner(p) + ' 4096 ' + stamp() + ' [[b:.]]'); res.push('drwxr-xr-x  2 root root 4096 ' + stamp() + ' [[b:..]]'); }
        names.forEach(function (n) {
          var full = (p === '/' ? '' : p) + '/' + n, nd = FS[full];
          var isDir = nd.t === 'd';
          var mode = isDir ? (nd.perm ? 'drwx------' : 'drwxr-xr-x') : (nd.perm ? '-rw-r-----' : (n === '.bash_history' || n === 'id_rsa' ? '-rw-------' : '-rw-r--r--'));
          if (full.indexOf('/usr/bin/') === 0 || full.indexOf('/bin/') === 0) mode = '-rwxr-xr-x';
          var size = isDir ? 4096 : (nd.t === 'r' || typeof nd.c === 'function') ? 64 : content(nd).join('\n').length;
          res.push(mode + '  1 ' + owner(full) + ' ' + String(size).padStart(4) + ' ' + stamp() + ' ' + (isDir ? '[[b:' + n + ']]' : n));
        });
      } else {
        res.push(names.map(function (n) {
          var nd = FS[(p === '/' ? '' : p) + '/' + n];
          return nd.t === 'd' ? '[[b:' + n + ']]' : n;
        }).join('  '));
      }
    });
    return res;
  };
  function owner(p) { return p.indexOf('/home/ansh') === 0 ? 'ansh ansh' : p.indexOf('/var/www') === 0 ? 'www-data www-data' : 'root root'; }
  function stamp() {
    var d = new Date(), mo = d.toLocaleString('en-US', { month: 'short' });
    return mo + ' ' + String(d.getDate()).padStart(2) + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  C.cd = function (a) {
    var t = a[0];
    var p = resolve(t);
    var node = FS[p];
    if (!node) return [raw('cd: no such file or directory: ' + t)];
    if (node.t !== 'd') return [raw('cd: not a directory: ' + t)];
    if (!canRead(node)) return [raw('cd: permission denied: ' + t)];
    S.cwd = p;
    return null;
  };

  C.cat = async function (a, stdin) {
    var files = a.filter(function (x) { return x !== '-n' && x !== '-v'; });
    if (!files.length) return stdin || [];
    var res = [];
    for (var i = 0; i < files.length; i++) {
      var f = files[i], p = resolve(f), node = FS[p];
      if (!node) { res.push(raw('cat: ' + f + ': No such file or directory')); continue; }
      if (node.t === 'd') { res.push(raw('cat: ' + f + ': Is a directory')); continue; }
      if (!canRead(node)) { res.push(raw('cat: ' + f + ': Permission denied')); continue; }
      if (node.t === 'r') {
        try { (await fetchText(node.url)).split('\n').slice(0, 400).forEach(function (l) { res.push(raw(l)); }); }
        catch (e) { res.push(raw('cat: ' + f + ': I/O error')); }
        continue;
      }
      res = res.concat(content(node));
    }
    return res;
  };
  C.less = C.more = C.cat;

  C.head = function (a, stdin) { var n = numArg(a, 10); return (stdin || []).slice(0, n); };
  C.tail = function (a, stdin) { var n = numArg(a, 10); return (stdin || []).slice(-n); };
  function numArg(a, d) {
    for (var i = 0; i < a.length; i++) {
      if (a[i] === '-n' && a[i + 1]) return parseInt(a[i + 1], 10) || d;
      if (/^-\d+$/.test(a[i])) return parseInt(a[i].slice(1), 10);
    }
    return d;
  }
  C.grep = function (a, stdin) {
    var ci = a.indexOf('-i') !== -1, inv = a.indexOf('-v') !== -1;
    var pat = a.filter(function (x) { return x.charAt(0) !== '-'; })[0];
    if (pat === undefined) return [raw('usage: grep [-iv] pattern')];
    var re;
    try { re = new RegExp(pat, ci ? 'i' : ''); } catch (e) { re = null; }
    return (stdin || []).filter(function (l) {
      var s = plain(l), hit = re ? re.test(s) : (ci ? s.toLowerCase().indexOf(pat.toLowerCase()) !== -1 : s.indexOf(pat) !== -1);
      return inv ? !hit : hit;
    });
  };
  C.wc = function (a, stdin) {
    var lines = (stdin || []).map(plain), text = lines.join('\n') + (lines.length ? '\n' : '');
    if (a.indexOf('-l') !== -1) return [String(lines.length)];
    if (a.indexOf('-c') !== -1) return [String(text.length)];
    if (a.indexOf('-w') !== -1) return [String(text.split(/\s+/).filter(Boolean).length)];
    return [' ' + lines.length + ' ' + text.split(/\s+/).filter(Boolean).length + ' ' + text.length];
  };
  C.rev = function (a, stdin) { return (stdin || []).map(function (l) { return raw(Array.from(plain(l)).reverse().join('')); }); };
  C.sort = function (a, stdin) { var r = (stdin || []).map(plain).sort(); if (a.indexOf('-r') !== -1) r.reverse(); return r.map(raw); };
  C.uniq = function (a, stdin) { return (stdin || []).map(plain).filter(function (l, i, arr) { return i === 0 || arr[i - 1] !== l; }).map(raw); };
  C.base64 = function (a, stdin) {
    var text = (stdin || []).map(plain).join('\n');
    if (a.indexOf('-d') !== -1 || a.indexOf('--decode') !== -1) {
      try {
        var bin = atob(text.replace(/\s+/g, ''));
        var bytes = Uint8Array.from(bin, function (ch) { return ch.charCodeAt(0); });
        return new TextDecoder().decode(bytes).replace(/\n$/, '').split('\n').map(raw);
      } catch (e) { return [raw('base64: invalid input')]; }
    }
    var enc = btoa(String.fromCharCode.apply(null, new TextEncoder().encode(text + '\n')));
    return [raw(enc)];
  };

  C.whois = function () {
    return [
      'Domain Name: ANSH.GAUTAM',
      'Registrant Name: Ansh Gautam',
      'Registrant City: Mumbai',
      'Registrant Country: IN',
      'Registrant Role: Penetration Tester',
      'Name Server: NS1.TRYHACKME.COM (top 6%)',
      'Domain Status: clientTransferProhibited [[d:(open to offers)]]'
    ];
  };
  C.ifconfig = function () {
    return [
      'eth0: flags=4163<UP,BROADCAST,RUNNING,MULTICAST>  mtu 1500',
      '        inet 10.0.1.37  netmask 255.255.255.0  broadcast 10.0.1.255',
      'lo: flags=73<UP,LOOPBACK,RUNNING>  mtu 65536',
      '        inet 127.0.0.1  netmask 255.0.0.0',
      'tun0: flags=4305<UP,POINTOPOINT,RUNNING,NOARP,MULTICAST>  mtu 1500',
      '        inet 10.10.14.7  netmask 255.255.254.0  destination 10.10.14.7'
    ].map(raw);
  };
  C.ip = function (a) { return a[0] === 'a' || a[0] === 'addr' ? C.ifconfig() : [raw('Usage: ip [ OPTIONS ] OBJECT { COMMAND | help }')]; };
  C.ps = function () {
    return [
      'USER         PID %CPU %MEM COMMAND',
      'root           1  0.0  0.1 /sbin/init',
      'root         412  0.0  0.2 openvpn --config thm.ovpn',
      'ansh        1337  2.1  4.0 java -jar burpsuite_community.jar',
      'ansh        1338  0.0  0.1 python3 -m http.server 8000',
      'ansh        4444  0.0  0.1 nc -lvnp 4444',
      'ansh        9001  0.0  0.1 -zsh'
    ].map(raw);
  };

  C.neofetch = function () {
    var art = [' ███    ████ ', '█   █  █     ', '█████  █  ██ ', '█   █  █   █ ', '█   █   ████ ', '', '', '', '', '', '', '', ''];
    var m = Math.floor((Date.now() - loadedAt) / 60000);
    var info = [
      '[[r:ansh]]@[[r:gautam]]',
      '-----------',
      '[[r:OS]]: Kali GNU/Linux Rolling x86_64',
      '[[r:Host]]: Mumbai, IN (remote ok)',
      '[[r:Kernel]]: 6.11.2-amd64',
      '[[r:Uptime]]: ' + m + ' min',
      '[[r:Shell]]: zsh 5.9',
      '[[r:Role]]: Penetration Tester · VAPT',
      '[[r:Now]]: Assistant Professor, Cybersecurity & IT',
      '[[r:Cert]]: CAAPT',
      '[[r:THM]]: top 6% · 67 rooms',
      '[[r:Degree]]: M.Sc. Cybersecurity, University of Mumbai',
      '[[r:Status]]: [[g:open to work]]'
    ];
    if (window.innerWidth < 640) return info; // no room for the logo on a phone
    return info.map(function (l, i) { return '[[r:' + art[i].padEnd(15) + ']]' + l; });
  };

  C.man = function (a) {
    if (a[0] !== 'ansh') return [raw(a[0] ? 'No manual entry for ' + a[0] : 'What manual page do you want?\nFor example, try \'man ansh\'.')];
    return [
      'ANSH(1)                        User Commands                        ANSH(1)',
      '',
      '[[w:NAME]]',
      '       ansh - penetration tester, Mumbai',
      '',
      '[[w:SYNOPSIS]]',
      '       [[w:hire]] ansh [--role=pentester|vapt|red-team] [--remote]',
      '',
      '[[w:DESCRIPTION]]',
      '       Breaks into web applications, Linux and Windows hosts and Android',
      '       apps, then writes the report that gets them fixed. Teaches the same',
      '       thing to rooms of 40 to 50 people.',
      '',
      '[[w:OPTIONS]]',
      '       --web       OWASP Top 10, Burp Suite, sqlmap, ffuf',
      '       --infra     Linux/Windows privesc, Active Directory, Nmap, Metasploit',
      '       --mobile    Android application pentesting (CAAPT)',
      '       --defense   WAF research, CIS hardening, SSH and firewall configuration',
      '',
      '[[w:BUGS]]',
      '       Will read your robots.txt.',
      '',
      '[[w:SEE ALSO]]',
      '       contact(1), resume(1), tryhackme(7)',
      '',
      'Kali                             2026-12-06                         ANSH(1)'
    ];
  };

  var IN_SCOPE = /^(ansh(\.gautam)?|gautam|localhost|127\.0\.0\.1|::1)$/i;
  C.nmap = function (a) {
    var target = a.filter(function (x) { return x.charAt(0) !== '-'; }).pop() || '';
    var head = 'Starting Nmap 7.95 ( https://nmap.org ) at ' + new Date().toISOString().slice(0, 16).replace('T', ' ');
    if (!target) return [raw('Nmap 7.95 ( https://nmap.org )'), raw('Usage: nmap [Scan Type(s)] [Options] {target specification}'), '[[d:try: nmap ansh.gautam]]'];
    if (!IN_SCOPE.test(target)) {
      return [raw(head), raw('Note: Host seems down. If it is really up, but blocking our ping probes, try -Pn'),
        raw('Nmap done: 1 IP address (0 hosts up) scanned in 3.04 seconds'),
        '[[d:(scope is ansh.gautam only. scanning things you don\'t own is how you meet lawyers.)]]'];
    }
    var r = [raw(head), raw('Nmap scan report for ansh.gautam (127.0.0.1)'), raw('Host is up (0.00042s latency).'),
      raw('PORT      STATE    SERVICE'),
      '22/tcp    [[g:open]]     ssh           [[d:linux privesc, hardening]]',
      '80/tcp    [[g:open]]     http          [[d:owasp top 10]]',
      '443/tcp   [[g:open]]     https         [[d:waf research]]',
      '445/tcp   [[g:open]]     microsoft-ds  [[d:windows privesc, AD]]',
      '4444/tcp  [[g:open]]     krb524?       [[d:metasploit]]',
      '5555/tcp  [[g:open]]     adb           [[d:android pentesting]]',
      '8080/tcp  [[g:open]]     http-proxy    [[d:burp suite]]',
      '31337/tcp [[y:filtered]] Elite         [[d:social engineering, authorised only]]',
      raw(''), raw('Nmap done: 1 IP address (1 host up) scanned in 13.37 seconds')];
    r.slow = 70;
    return r;
  };
  C.ping = function (a) {
    var host = a.filter(function (x) { return x.charAt(0) !== '-'; })[0];
    if (!host) return [raw('ping: usage error: Destination address required')];
    var ip = IN_SCOPE.test(host) ? '127.0.0.1' : '10.10.14.7';
    var r = [raw('PING ' + host + ' (' + ip + ') 56(84) bytes of data.')];
    for (var i = 1; i <= 4; i++) r.push(raw('64 bytes from ' + ip + ': icmp_seq=' + i + ' ttl=64 time=0.0' + (30 + Math.floor(Math.random() * 60)) + ' ms'));
    r.push(raw(''), raw('--- ' + host + ' ping statistics ---'), raw('4 packets transmitted, 4 received, 0% packet loss, time 3004ms'));
    r.slow = 180;
    return r;
  };
  C.ssh = function () { return [raw('ansh@gautam: Permission denied (publickey).')]; };

  function siteUrl(arg) {
    if (!arg) return null;
    var a = arg.replace(/^(https?:\/\/)?(ansh\.gautam|localhost(:\d+)?|127\.0\.0\.1(:\d+)?|gautam)(?=\/|$)/i, '') || '/';
    var u;
    try {
      u = /^https?:\/\//i.test(a) ? new URL(a) : new URL(a.replace(/^\//, ''), AG.SITE);
    } catch (e) { return null; }
    return u.origin === location.origin ? u : null;
  }
  C.curl = async function (a) {
    var head = a.indexOf('-I') !== -1 || a.indexOf('--head') !== -1;
    var target = a.filter(function (x) { return x.charAt(0) !== '-'; })[0];
    if (!target) return [raw('curl: try \'curl --help\' or \'curl --manual\' for more information'), '[[d:try: curl /robots.txt  or  curl -I /]]'];
    var u = siteUrl(target);
    if (!u) return [raw('curl: (6) Could not resolve host: ' + target.replace(/^https?:\/\//, '').split('/')[0]), '[[d:(this shell only reaches this site. scope.)]]'];
    try {
      var res = await fetch(u.href, { method: head ? 'HEAD' : 'GET', cache: 'no-store', credentials: 'same-origin' });
      if (head) {
        var out = [raw('HTTP/1.1 ' + res.status + ' ' + (res.statusText || ''))];
        res.headers.forEach(function (v, k) { out.push(raw(k + ': ' + v)); });
        return out;
      }
      var txt = await res.text();
      if (!res.ok && a.indexOf('-f') !== -1) return [raw('curl: (22) The requested URL returned error: ' + res.status)];
      return txt.split('\n').slice(0, 400).map(raw);
    } catch (e) {
      return [raw('curl: (7) Failed to connect')];
    }
  };
  C.wget = function (a) {
    var t = a.filter(function (x) { return x.charAt(0) !== '-'; })[0] || '';
    var name = (t.split('/').pop() || 'index.html');
    return [raw('--' + new Date().toISOString().slice(0, 19).replace('T', ' ') + '--  ' + t), raw('Saving to: \u2018' + name + '\u2019'),
      raw(''), raw(name + '            100%[===================>]   1.33K  --.-KB/s    in 0s'), '[[d:(it\'s a browser. nothing was saved. use curl to read it.)]]'];
  };

  C.linpeas = function () {
    var r = [
      '[[y:                ▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄▄]]',
      '[[d:    linpeas (portfolio edition) · the real one is much louder]]',
      '',
      '[[b:╔══════════╣]] [[w:Checking \'sudo -l\', /etc/sudoers, and /etc/sudoers.d]]',
      'User ansh may run the following commands on gautam:',
      '    [[r:(root) NOPASSWD: /usr/bin/vim]]   [[y:← 95% PE vector]]',
      '',
      '[[b:╔══════════╣]] [[w:Interesting files in home]]',
      '/home/ansh/.bash_history',
      '/home/ansh/notes.txt',
      '',
      '[[b:╔══════════╣]] [[w:Web root]]',
      '/var/www/html/robots.txt',
      '/var/www/html/.well-known/security.txt',
      '',
      '[[b:╔══════════╣]] [[w:Cookies]]',
      'role=' + esc(decodeURIComponentSafe((document.cookie.match(/(?:^|; )role=([^;]*)/) || [])[1] || '')) + '   [[y:← base64, client-controlled]]'
    ];
    r.slow = 45;
    return r;
  };
  function decodeURIComponentSafe(s) { try { return decodeURIComponent(s); } catch (e) { return s; } }

  C.python3 = C.python = function (a) {
    var src = a.join(' ');
    if (/pty\.spawn/.test(src)) return ['[[d:already a proper TTY here. old habits, huh?]]'];
    if (!a.length) return [raw('Python 3.12.7 (main, Nov  8 2026) [GCC 14.2.0] on linux'), '[[d:(no REPL here. try the labs on the page.)]]'];
    return [raw('  File "<string>", line 1'), raw('SyntaxError: this is a portfolio, not a sandbox')];
  };
  C.stty = function () { return ['[[d:nice. now fg. (you\'re fine, it\'s already a full TTY)]]']; };
  C.export = function () { return null; };

  /* --- sudo, su, vim: the privesc path --- */
  var SHELL_RE = /^:?\s*!\s*(\/usr)?(\/bin\/)?(ba|z|da|k)?sh\b|^:?\s*(sh|shell)\s*$/;
  var PY_RE = /^:?\s*(py3?|python3?|pyx?)\b.*(os\.(system|exec\w*|spawn\w*)|pty\.spawn|subprocess)/;
  var LUA_RE = /^:?\s*lua\b.*os\.execute/;
  function isEscape(cmd) { return SHELL_RE.test(cmd) || PY_RE.test(cmd) || LUA_RE.test(cmd); }

  function becomeRoot(via) {
    S.user = 'root';
    S.mode = 'sh';
    AG.emit('root');
    return [
      '[[r:# spawned /bin/sh as root via ' + via + ']]',
      '[[d:NOPASSWD on a binary with a shell escape is root for whoever finds it first. GTFOBins has the whole list.]]',
      '[[d:there\'s something in /root.]]'
    ];
  }

  function vimScreen(sudo) {
    var r = ['~', '~', '~                     VIM - Vi IMproved', '~', '~                      version 9.1.0', '~                  by Bram Moolenaar et al.',
      '~', '~             type  :q<Enter>               to exit', '~'];
    if (sudo) r.push('~              [[d:-- running as root, via sudo --]]');
    r.push('~');
    return r.map(function (l) { return l.charAt(0) === '~' ? '[[b:~]]' + l.slice(1) : l; });
  }

  C.vim = C.vi = C.nvim = function (a, stdin, ctx) {
    var sudo = !!(ctx && ctx.sudo);
    var ci = a.indexOf('-c');
    if (ci !== -1 && a[ci + 1] !== undefined) {
      var c = a[ci + 1];
      if (isEscape(c)) return sudo ? becomeRoot('sudo vim -c') : ['[[d:(spawned a shell as ansh. you already had one of those. try it with sudo.)]]'];
    }
    S.mode = 'vim'; S.vimSudo = sudo;
    return vimScreen(sudo);
  };
  C.nano = function () { return ['[[d:nano? on a hacker\'s portfolio? try vim.]]']; };

  async function vimCmd(line) {
    var c = line.trim();
    if (!c) return;
    if (c === 'ZZ' || /^:(q|q!|wq|wq!|x|qa|qa!|wqa)$/.test(c)) {
      S.mode = 'sh'; S.vimSudo = false;
      printLine('[[d:you exited vim. most people never do.]]');
      return;
    }
    if (c.charAt(0) !== ':') { printLine('[[d:(this is vim. press : first. or don\'t, and stay here forever)]]'); return; }
    if (isEscape(c)) {
      if (S.vimSudo) { await printAll(becomeRoot('sudo vim')); }
      else { S.mode = 'sh'; printLine('[[d:(spawned a shell as ansh. you already had one. now try it with sudo.)]]'); }
      return;
    }
    if (/^:set\s+shell=/.test(c)) return;
    var bang = /^:!\s*(.+)$/.exec(c);
    if (bang) {
      var prev = S.user;
      if (S.vimSudo) S.user = 'root';
      var mode = S.mode; S.mode = 'sh';
      await execLine(bang[1], true);
      S.mode = mode; S.user = prev;
      printLine('');
      printLine('Press ENTER or type command to continue');
      return;
    }
    if (/^:(help|h)\b/.test(c)) { printLine(raw('E149: Sorry, no help for this. Try :q')); return; }
    printLine(raw('E492: Not an editor command: ' + c.slice(1)));
  }

  C.sudo = function (a, stdin, ctx) {
    if (!a.length) return [raw('usage: sudo -h | -K | -k | -V'), raw('usage: sudo -v [-ABkNnS] [-g group] [-h host] [-p prompt] [-u user]'), raw('usage: sudo -l [-ABkNnS] [-g group] [-h host] [-p prompt] [-U user] [-u user] [command [arg ...]]')];
    if (a[0] === '-l' || a[0] === '--list') {
      if (S.user === 'root') return [raw('User root may run the following commands on gautam:'), raw('    (ALL : ALL) ALL')];
      return [
        raw('Matching Defaults entries for ansh on gautam:'),
        raw('    env_reset, mail_badpass, secure_path=/usr/local/sbin\\:/usr/local/bin\\:/usr/sbin\\:/usr/bin\\:/sbin\\:/bin, use_pty'),
        raw(''),
        raw('User ansh may run the following commands on gautam:'),
        '    [[r:(root) NOPASSWD: /usr/bin/vim]]'
      ];
    }
    var args = a.slice();
    if (args[0] === '-u') { if (args[1] !== 'root' && args[1] !== '#0') return [raw('Sorry, user ansh is not allowed to execute that as ' + args[1] + ' on gautam.')]; args = args.slice(2); }
    var name = (args[0] || '').replace(/^\/usr\/bin\/|^\/bin\//, '');
    if (S.user === 'root') return exec([name].concat(args.slice(1)), stdin, { sudo: true });
    if (name === 'hire' && (args[1] || '') === 'ansh') {
      return ['[sudo] password for recruiter: [[d:(no password needed for this one)]]'].concat(C.hire());
    }
    if (name === 'vim' || name === 'vi') return C.vim(args.slice(1), stdin, { sudo: true });
    // anything else: ask for a password ansh doesn't have
    S.mode = 'pw'; S.pwTries = 0; S.pwLabel = '[sudo] password for ansh: ';
    S.pwDone = function (ok) {
      if (!ok) return ['sudo: 3 incorrect password attempts', '[[d:(you don\'t know ansh\'s password. but do you need it? sudo -l)]]'];
      return [];
    };
    return null;
  };
  C.su = function (a) {
    var who = a.filter(function (x) { return x !== '-' && x !== '-l'; })[0] || 'root';
    if (S.user === 'root' && who === 'ansh') { S.user = 'ansh'; S.cwd = HOME; return null; }
    if (S.user === 'root') return null;
    S.mode = 'pw'; S.pwTries = 2; S.pwLabel = 'Password: ';
    S.pwDone = function () { return ['su: Authentication failure']; };
    return null;
  };

  function handlePassword(line) {
    S.pwTries++;
    if (S.pwLabel.indexOf('[sudo]') === 0 && S.pwTries < 3) { printLine(raw('Sorry, try again.')); return; }
    S.mode = 'sh';
    var done = S.pwDone; S.pwDone = null;
    printAll(done ? done(false) : []);
  }

  C.rm = function (a) {
    var flags = a.filter(function (x) { return x.charAt(0) === '-'; }).join(' ');
    var targets = a.filter(function (x) { return x.charAt(0) !== '-'; });
    var recursive = /-[a-zA-Z]*r|-R|--recursive/.test(flags);
    var npr = a.indexOf('--no-preserve-root') !== -1;
    if (!targets.length) return [raw('rm: missing operand')];
    if (targets.indexOf('/') !== -1 || targets.indexOf('/*') !== -1) {
      if (targets.indexOf('/') !== -1 && !npr && recursive) return [raw('rm: it is dangerous to operate recursively on \'/\''), raw('rm: use --no-preserve-root to override this failsafe')];
      if (!recursive) return [raw('rm: cannot remove \'/\': Is a directory')];
      if (S.user !== 'root') return ['/boot', '/etc', '/root', '/usr', '/var'].map(function (d) { return raw('rm: cannot remove \'' + d + '\': Permission denied'); });
      setTimeout(meltdown, 200);
      return ['[[r:removing everything. you asked for this.]]'];
    }
    return targets.map(function (t) { return raw('rm: cannot remove \'' + t + '\': Read-only file system'); });
  };
  ['mkdir', 'touch', 'mv', 'cp', 'chmod', 'chown', 'ln'].forEach(function (n) {
    C[n] = function (a) { return [raw(n + ': cannot modify \'' + (a.filter(function (x) { return x.charAt(0) !== '-'; })[0] || '') + '\': Read-only file system')]; };
  });
  C.apt = C['apt-get'] = function () {
    return S.user === 'root' ? [raw('E: The repository is a portfolio. Nothing to upgrade, already perfect.')]
      : [raw('E: Could not open lock file /var/lib/dpkg/lock-frontend - open (13: Permission denied)'), raw('E: Unable to acquire the dpkg frontend lock (/var/lib/dpkg/lock-frontend), are you root?')];
  };
  C.git = function () { return [raw('fatal: not a git repository (or any of the parent directories): .git')]; };
  C.reboot = C.shutdown = C.poweroff = function () {
    if (S.user !== 'root') return [raw('Call to Reboot failed: Access denied')];
    setTimeout(function () { location.reload(); }, 600);
    return ['[[r:rebooting...]]'];
  };
  ['msfconsole', 'hydra', 'sqlmap', 'hashcat', 'john', 'gobuster', 'ffuf', 'nikto', 'burpsuite', 'wireshark', 'metasploit'].forEach(function (n) {
    C[n] = function () {
      return ['[[d:' + n + ' is installed, but this box is the only thing in scope and you already own the shell.]]',
        '[[d:try: ]][[w:nmap ansh.gautam]][[d:, ]][[w:curl -I /]][[d:, or ]][[w:sudo -l]]'];
    };
  });
  C.hack = function () { return ['[[r:HACK THE PLANET.]]']; };
  C.xyzzy = function () { return [raw('Nothing happens.')]; };
  C.sl = function () { return ['[[d:(you meant ls. everybody does.)]]'].concat(C.ls([])); };

  /* --- site and people --- */
  var OPEN = {
    resume: 'assets/Ansh_Gautam_Resume.pdf', 'resume.pdf': 'assets/Ansh_Gautam_Resume.pdf', cv: 'assets/Ansh_Gautam_Resume.pdf',
    linkedin: 'https://www.linkedin.com/in/ansh-gautam10110/', github: 'https://github.com/Ansh-Gautam-1337',
    thm: 'https://tryhackme.com/p/AnshGautam', tryhackme: 'https://tryhackme.com/p/AnshGautam',
    paper: 'https://www.ijamred.com/volume1/issue4/IJAMRED-V1I4P32.pdf', publication: 'https://www.ijamred.com/volume1/issue4/IJAMRED-V1I4P32.pdf'
  };
  var SECTIONS = { top: 'top', home: 'top', recon: 'recon', about: 'recon', enum: 'enum', skills: 'enum', exploit: 'exploit', projects: 'exploit',
    lab: 'lab', labs: 'lab', privesc: 'privesc', experience: 'privesc', persist: 'persist', certs: 'persist', exfil: 'exfil', contact: 'exfil' };
  C.open = C.goto = C['xdg-open'] = function (a) {
    var t = (a[0] || '').toLowerCase().replace(/^\/|\/$/g, '');
    if (OPEN[t]) { window.open(OPEN[t], '_blank', 'noopener'); return ['[[d:opening ' + esc(t) + '...]]']; }
    if (SECTIONS[t]) {
      close();
      var target = document.getElementById(SECTIONS[t]);
      if (target) setTimeout(function () { target.scrollIntoView({ behavior: AG.reduced ? 'auto' : 'smooth' }); }, 300);
      return null;
    }
    return [raw('open: ' + (a[0] || '') + ': no such target'), '[[d:targets: recon enum exploit lab privesc persist exfil resume linkedin github thm paper]]'];
  };
  C.resume = function () { return C.open(['resume']); };
  C.contact = function () { return contactLines(); };
  C.hire = function () {
    setTimeout(function () {
      location.href = AG.mailto('Penetration Tester role', 'Hi Ansh,\n\nI found you through your portfolio and would like to talk about a role.\n\nCompany:\nRole:\n');
    }, 400);
    return ['[[g:[+] hire request accepted.]] opening your mail client...', '[[d:if nothing opens: ]]' + contactLines()[0]];
  };
  C.tldr = function () { AG.emit('tldr'); return ['[[d:opening the recruiter summary...]]']; };

  /* --- the CTF --- */
  C.flags = function () {
    var found = AG.found();
    var r = ['[[w:CTF progress]]  [[r:' + found.length + '/' + AG.FLAG_TOTAL + ']]  [[d:· elapsed ' + AG.elapsed() + ']]', ''];
    AG.flags.forEach(function (f, i) {
      var got = found.indexOf(f.id) !== -1;
      r.push('  ' + (got ? '[[g:[✓]]] ' + f.name : '[[d:[ ] ' + '?'.repeat(f.name.length) + ']]'));
    });
    r.push('', '[[d:submit with ]][[w:submit ansh{...}]][[d: · stuck? ]][[w:hint]]');
    return r;
  };
  C.submit = async function (a) {
    var f = a.join(' ').trim();
    if (!f) return [raw('usage: submit ansh{...}')];
    var res = await AG.submit(f);
    if (!res.ok) return ['[[r:[-] invalid flag.]] [[d:format: ansh{...}, exactly as found]]'];
    if (res.dup) return ['[[y:[=] already captured]] · ' + res.flag.name];
    return ['[[g:[+] flag accepted]] · ' + res.flag.name + ' · [[r:' + res.count + '/' + AG.FLAG_TOTAL + ']]'];
  };
  C.hint = function () {
    var h = AG.nextHint();
    if (!h) return ['[[g:all five flags captured.]] [[d:nothing left to hint at. go and tell ansh: ]][[w:hire]]'];
    return ['[[y:hint ' + h.level + '/' + h.of + ']] ' + esc(h.text)];
  };

  C.exit = C.logout = function () {
    if (S.user === 'root') { S.user = 'ansh'; if (S.cwd.indexOf('/root') === 0) S.cwd = HOME; return ['[[d:logout. back to ansh.]]']; }
    close();
    return null;
  };

  CMD_NAMES = Object.keys(C).sort();

  /* ================================================================== exec */
  async function exec(words, stdin, ctx) {
    if (!words.length) return stdin || [];
    var name = words[0], args = words.slice(1);
    if (/^\.\/linpeas(\.sh)?$|^linpeas(\.sh)?$/.test(name)) name = 'linpeas';
    if (/^:(q|q!|wq|x)$/.test(name)) return ['[[d:you\'re not in vim. but respect the reflex.]]'];
    var fn = Object.prototype.hasOwnProperty.call(C, name) ? C[name] : null;
    if (!fn) {
      var msg = 'zsh: command not found: ' + name;
      if (/^ansh\{/.test(name)) return [raw(msg), '[[d:(looks like a flag. try: submit ' + esc(name) + ')]]'];
      return [raw(msg)];
    }
    return await fn(args, stdin, ctx || {});
  }

  async function execLine(line, nested) {
    var src = line.replace(/!!/g, function () { return hist.length > 1 ? hist[hist.length - 2] : ''; });
    var p = parse(src);
    if (p.error) { printLine(raw(p.error)); return; }
    for (var c = 0; c < p.chains.length; c++) {
      var chain = p.chains[c], data = null, slow = 0;
      for (var i = 0; i < chain.length; i++) {
        var cmd = chain[i];
        if (cmd.here !== undefined) data = [raw(cmd.here)];
        var res = await exec(cmd.words, i > 0 ? data : (cmd.here !== undefined ? data : null), {});
        if (res && res.slow) slow = res.slow;
        data = res;
        if (cmd.redirect !== undefined) { data = [raw('zsh: read-only file system: ' + cmd.redirect)]; }
      }
      await printAll(data, slow);
    }
    if (!nested) renderPrompt();
  }

  /* ================================================================== input */
  async function submitLine() {
    if (S.busy) return;
    var line = input.value;
    input.value = '';
    if (S.mode === 'pw') { echoCommand(''); handlePassword(line); renderPrompt(); return; }
    echoCommand(line);
    if (S.mode === 'vim') { S.busy = true; await vimCmd(line); S.busy = false; renderPrompt(); scroll(); return; }
    var t = line.trim();
    if (t) {
      if (hist[hist.length - 1] !== t) hist.push(t);
      if (hist.length > 200) hist = hist.slice(-200);
      AG.store.set('ag.hist', hist);
    }
    hIdx = hist.length;
    if (!t) { renderPrompt(); return; }
    S.busy = true;
    try { await execLine(t); } catch (e) { printLine(raw('zsh: ' + (e && e.message ? e.message : 'error'))); }
    S.busy = false;
    renderPrompt();
    scroll();
  }

  function complete() {
    var v = input.value;
    var parts = v.split(/\s+/);
    var lastTok = parts[parts.length - 1];
    var cands;
    if (parts.length === 1) {
      cands = CMD_NAMES.filter(function (n) { return n.indexOf(lastTok) === 0; });
      if (cands.length === 1) { input.value = cands[0] + ' '; return; }
    } else {
      var slash = lastTok.lastIndexOf('/');
      var dirPart = slash === -1 ? '' : lastTok.slice(0, slash + 1);
      var base = slash === -1 ? lastTok : lastTok.slice(slash + 1);
      var dir = resolve(dirPart || '.');
      var node = FS[dir];
      if (!node || node.t !== 'd' || !canRead(node)) return;
      cands = children(dir).filter(function (n) { return n.indexOf(base) === 0 && (base.charAt(0) === '.' || n.charAt(0) !== '.'); });
      if (parts[0] === 'open' || parts[0] === 'goto') cands = cands.concat(Object.keys(OPEN).concat(Object.keys(SECTIONS)).filter(function (n) { return n.indexOf(base) === 0; }));
      if (cands.length === 1) {
        var full = (dir === '/' ? '' : dir) + '/' + cands[0];
        parts[parts.length - 1] = dirPart + cands[0] + (FS[full] && FS[full].t === 'd' ? '/' : ' ');
        input.value = parts.join(' ');
        return;
      }
    }
    if (cands && cands.length > 1) {
      var pre = cands.reduce(function (a, b) { var i = 0; while (i < a.length && a[i] === b[i]) i++; return a.slice(0, i); });
      if (pre.length > (parts.length === 1 ? lastTok.length : lastTok.length - (lastTok.lastIndexOf('/') + 1))) {
        parts[parts.length - 1] = (parts.length === 1 ? '' : lastTok.slice(0, lastTok.lastIndexOf('/') + 1)) + pre;
        input.value = parts.join(' ');
      } else {
        echoCommand(v);
        printLine(raw(cands.join('  ')));
        renderPrompt();
      }
    }
  }

  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); submitLine(); return; }
    if (e.key === 'Tab') { e.preventDefault(); if (S.mode === 'sh') complete(); return; }
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key === 'ArrowUp' && S.mode === 'sh') { e.preventDefault(); if (hIdx > 0) { hIdx--; input.value = hist[hIdx] || ''; } return; }
    if (e.key === 'ArrowDown' && S.mode === 'sh') { e.preventDefault(); if (hIdx < hist.length) { hIdx++; input.value = hist[hIdx] || ''; } return; }
    if (e.ctrlKey && (e.key === 'l' || e.key === 'L')) { e.preventDefault(); outEl.textContent = ''; return; }
    if (e.ctrlKey && (e.key === 'c' || e.key === 'C') && !window.getSelection().toString()) {
      e.preventDefault();
      echoCommand(input.value + '^C');
      input.value = '';
      if (S.mode === 'pw') { S.mode = 'sh'; S.pwDone = null; }
      renderPrompt();
      return;
    }
    if ((e.key === '`' || e.code === 'Backquote') && !input.value && !e.ctrlKey && !e.altKey) { e.preventDefault(); close(); }
  });
  body.addEventListener('mouseup', function () { if (!window.getSelection().toString()) input.focus({ preventScroll: true }); });

  /* ================================================================== open / close */
  var lastFocus = null;
  function welcome() {
    if (S.welcomed) return;
    S.welcomed = true;
    var last = new Date(Date.now() - 1000 * 60 * 47);
    printAll([
      '[[d:Kali GNU/Linux Rolling · ansh@gautam · tty1]]',
      '[[d:Last login: ' + last.toDateString() + ' ' + last.toTimeString().slice(0, 8) + ' from 10.10.14.7]]',
      '',
      'You\'re in. Type [[w:help]] to look around, or [[w:cat about.txt]] for the short version.',
      'There are [[r:five flags]] hidden on this site. [[w:flags]] shows your progress.',
      ''
    ]);
  }
  function open() {
    if (!term.hidden && term.classList.contains('open')) { input.focus(); return; }
    lastFocus = document.activeElement;
    term.hidden = false;
    renderPrompt();
    welcome();
    requestAnimationFrame(function () { requestAnimationFrame(function () { term.classList.add('open'); }); });
    setTimeout(function () { input.focus({ preventScroll: true }); }, 60);
    AG.emit('term', true);
  }
  function close() {
    if (term.hidden) return;
    term.classList.remove('open');
    setTimeout(function () { if (!term.classList.contains('open')) term.hidden = true; }, 420);
    if (lastFocus && lastFocus.focus && document.body.contains(lastFocus)) lastFocus.focus({ preventScroll: true });
    AG.emit('term', false);
  }
  function toggle() { if (term.hidden || !term.classList.contains('open')) open(); else close(); }

  $('term-close').addEventListener('click', close);

  document.addEventListener('keydown', function (e) {
    var tag = (e.target && e.target.tagName) || '';
    var typing = /INPUT|TEXTAREA|SELECT/.test(tag) || (e.target && e.target.isContentEditable);
    if (e.target === input) return;
    if ((e.key === '`' || e.code === 'Backquote') && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault(); toggle();
    } else if (e.key === 'Escape' && !term.hidden) {
      close();
    }
  });

  /* ================================================================== meltdown */
  function meltdown() {
    close();
    if (window.Scene) window.Scene.pwnAll();
    var els = Array.prototype.slice.call(document.querySelectorAll('main > section, .nav, .foot'));
    document.body.classList.add('melting');
    els.forEach(function (el, i) {
      var rot = (Math.random() * 30 - 15).toFixed(1);
      setTimeout(function () {
        el.style.transform = 'translateY(' + (window.innerHeight * 1.4) + 'px) rotate(' + rot + 'deg)';
        el.style.opacity = '0';
      }, 120 * i);
    });
    setTimeout(function () {
      var p = document.createElement('div');
      p.className = 'panic';
      document.body.appendChild(p);
      var lines = [
        '[   13.370000] Kernel panic - not syncing: Attempted to kill init! exitcode=0x00000009',
        '[   13.370001] CPU: 0 PID: 1 Comm: rm Not tainted 6.11.2-amd64 #1 Kali 6.11.2-1kali1',
        '[   13.370002] Call Trace:',
        '[   13.370003]  <TASK>',
        '[   13.370004]  dump_stack_lvl+0x5d/0x80',
        '[   13.370005]  panic+0x118/0x2f0',
        '[   13.370006]  do_exit.cold+0x15/0x15',
        '[   13.370007]  </TASK>',
        '[   13.370008] ---[ end Kernel panic - not syncing: Attempted to kill init! ]---',
        '',
        'you deleted the portfolio. bold move.',
        'restoring from backup...'
      ];
      var i = 0;
      (function next() {
        if (i < lines.length) {
          var d = document.createElement('div');
          d.textContent = lines[i];
          if (i === 10) d.style.color = 'var(--red)';
          p.appendChild(d); i++;
          setTimeout(next, i < 10 ? 70 : 600);
        } else {
          setTimeout(function () {
            els.forEach(function (el) { el.style.transform = ''; el.style.opacity = ''; });
            document.body.classList.remove('melting');
            p.remove();
            if (window.Scene && !AG.admin) window.Scene.reset();
            window.scrollTo(0, 0);
            AG.toast('RESTORED', 'Backups matter. So does least privilege.', 'ok');
          }, 1400);
        }
      })();
    }, 120 * els.length + 1300);
  }

  /* ================================================================== API */
  AG.term = {
    open: open, close: close, toggle: toggle,
    run: function (cmd) { open(); setTimeout(function () { input.value = cmd; submitLine(); }, 450); }
  };
})();
