/* scene.js: the attack graph behind the page.
   A small 3D renderer on a 2D canvas: no WebGL, no libraries.
   Scroll position drives the kill chain: scan, enumerate, exploit, escalate, persist, exfiltrate. */
(function () {
  'use strict';

  if (window.Scene) return; // the WebGL renderer (scene-gl.js) took over
  var canvas = document.getElementById('scene');
  if (!canvas || !canvas.getContext) return;
  var ctx = canvas.getContext('2d');
  var AG = window.AG || {};
  var reduced = !!AG.reduced;

  var W = 0, H = 0, DPR = 1;

  /* ---------- seeded RNG so the network is the same on every visit ---------- */
  var seed = 0x1337;
  function rnd() {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function rr(a, b) { return a + (b - a) * rnd(); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function sat(v) { return clamp(v, 0, 1); }
  function smooth(e0, e1, x) { var t = sat((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); }
  function bell(x, a, b, c, d) { return smooth(a, b, x) * (1 - smooth(c, d, x)); }

  /* ---------- build the network ---------- */
  var nodes = [], edges = [];
  var SERVICES = ['22/ssh', '80/http', '443/https', '445/smb', '3306/mysql', '8080/http-proxy', '5555/adb', '53/dns',
    '3389/rdp', '139/netbios', '21/ftp', '25/smtp', '5432/postgres', '6379/redis', '88/kerberos', '389/ldap', '5985/winrm'];

  function addNode(x, y, z, kind, subnet) {
    var n = { x: x, y: y, z: z, kind: kind, subnet: subnet, disc: 0, own: 0, svc: SERVICES[Math.floor(rnd() * SERVICES.length)],
      px: 0, py: 0, pz: 0, ps: 0, phase: rnd() * Math.PI * 2 };
    nodes.push(n);
    return n;
  }
  function link(a, b, kind) { var e = { a: a, b: b, kind: kind || 'lan', path: -1 }; edges.push(e); return e; }

  var root = addNode(0, -20, 0, 'root', -1);
  root.label = 'DC01';
  var gws = [];
  var SUBNETS = 5;
  for (var s = 0; s < SUBNETS; s++) {
    var ang = (s / SUBNETS) * Math.PI * 2 + 0.35;
    var R = 255;
    var gx = Math.cos(ang) * R, gz = Math.sin(ang) * R, gy = rr(-80, 90);
    var gw = addNode(gx, gy, gz, 'gw', s);
    gw.label = '10.0.' + (s + 1) + '.1';
    gw.hosts = [];
    gws.push(gw);
    link(gw, root, 'core');
    var count = 9 + Math.floor(rnd() * 5);
    for (var k = 0; k < count; k++) {
      var u = rnd() * Math.PI * 2, v = Math.acos(rr(-1, 1)), r = rr(48, 118);
      var h = addNode(
        gx + Math.sin(v) * Math.cos(u) * r + Math.cos(ang) * 46,
        gy + Math.cos(v) * r * 0.72,
        gz + Math.sin(v) * Math.sin(u) * r + Math.sin(ang) * 46,
        'host', s
      );
      gw.hosts.push(h);
      link(h, gw);
    }
    for (k = 0; k < 3; k++) {
      var a = gw.hosts[Math.floor(rnd() * gw.hosts.length)], b = gw.hosts[Math.floor(rnd() * gw.hosts.length)];
      if (a !== b) link(a, b, 'peer');
    }
  }
  for (s = 0; s < SUBNETS; s++) link(gws[s], gws[(s + 1) % SUBNETS], 'core');

  // you, the attacker, sitting outside the perimeter
  var atk = addNode(470, 230, 330, 'atk', -2);
  atk.label = 'you';
  var nearest = gws.slice().sort(function (p, q) { return dist(atk, p) - dist(atk, q); })[0];
  link(atk, nearest, 'ingress');

  // three footholds, and the escalation path from each to the domain controller
  var targets = [0, 2, 3].map(function (i) { return gws[i].hosts[0]; });
  targets.forEach(function (t, i) {
    t.target = i;
    edges.forEach(function (e) {
      if (e.a === t && e.b === gws[t.subnet]) { e.path = 0; e.pathOf = i; }
      if (e.a === gws[t.subnet] && e.b === root) { e.path = 1; e.pathOf = i; }
    });
  });

  function dist(p, q) { var dx = p.x - q.x, dy = p.y - q.y, dz = p.z - q.z; return Math.sqrt(dx * dx + dy * dy + dz * dz); }
  var maxScan = 0;
  nodes.forEach(function (n) { n.dAtk = dist(n, atk); if (n.dAtk > maxScan) maxScan = n.dAtk; });

  // dust: depth cues
  var dust = [];
  for (var d = 0; d < 240; d++) {
    var du = rnd() * Math.PI * 2, dv = Math.acos(rr(-1, 1)), dr = rr(520, 1500);
    dust.push({ x: Math.sin(dv) * Math.cos(du) * dr, y: Math.cos(dv) * dr * 0.6, z: Math.sin(dv) * Math.sin(du) * dr, px: 0, py: 0, pz: 0, ps: 0 });
  }

  // ambient traffic
  var packets = [];
  function spawnPacket() {
    var e = edges[Math.floor(rnd() * edges.length)];
    packets.push({ e: e, t: 0, dir: rnd() < 0.5 ? 1 : -1, speed: rr(0.25, 0.7) });
  }
  for (var p = 0; p < 16; p++) { spawnPacket(); packets[p].t = rnd(); }

  // exfil stream
  var exfil = [];
  for (var x = 0; x < 34; x++) exfil.push({ t: x / 34, off: rr(-1, 1), speed: rr(0.18, 0.3) });

  /* ---------- glow sprites ---------- */
  function sprite(rgb) {
    var c = document.createElement('canvas'); c.width = c.height = 64;
    var g = c.getContext('2d');
    var gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(' + rgb + ',1)');
    gr.addColorStop(0.18, 'rgba(' + rgb + ',.6)');
    gr.addColorStop(0.45, 'rgba(' + rgb + ',.13)');
    gr.addColorStop(1, 'rgba(' + rgb + ',0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    return c;
  }
  var RED = '255,61,61', WHITE = '231,232,227', GREEN = '61,252,154', GREY = '120,128,138';
  var SPR = { red: sprite(RED), white: sprite(WHITE), green: sprite(GREEN), grey: sprite(GREY) };

  /* ---------- state ---------- */
  var phase = 0, ph = 0;           // target and smoothed kill-chain phase (0..6)
  var mx = 0, my = 0, smx = 0, smy = 0;
  var yawBase = 0.6, scrollYaw = 0;
  var forceOwn = 0, forceOwnT = 0, flash = 0;
  var opacity = 1, opacityT = 1;
  var last = performance.now(), time = 0;

  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 1.75);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }
  window.addEventListener('resize', resize, { passive: true });
  resize();

  window.addEventListener('pointermove', function (e) {
    if (e.pointerType === 'touch') return;
    mx = (e.clientX / W) * 2 - 1; my = (e.clientY / H) * 2 - 1;
  }, { passive: true });
  window.addEventListener('scroll', function () { scrollYaw = window.scrollY * 0.00035; }, { passive: true });

  /* ---------- projection ---------- */
  var camD = 1000, FOV = 860;
  var cy_, sy_, cp_, sp_, cx0, cyy0, sc;
  function project(n) {
    var x = n.x * cy_ - n.z * sy_;
    var z = n.x * sy_ + n.z * cy_;
    var y2 = n.y * cp_ - z * sp_;
    var z2 = n.y * sp_ + z * cp_;
    var zz = z2 + camD;
    var k = (FOV / zz) * sc;
    n.px = cx0 + x * k; n.py = cyy0 + y2 * k; n.pz = zz; n.ps = k;
  }
  function depthAlpha(zz) { return clamp(1.25 - (zz - (camD - 420)) / 900, 0.12, 1); }

  function drawSprite(img, x, y, size, alpha) {
    if (alpha <= 0.01) return;
    ctx.globalAlpha = alpha;
    ctx.drawImage(img, x - size / 2, y - size / 2, size, size);
  }

  function ring3D(cx, cy, cz, radius, plane, alpha, rgb) {
    ctx.beginPath();
    var seg = 56;
    for (var i = 0; i <= seg; i++) {
      var a = (i / seg) * Math.PI * 2;
      var pt = plane === 0
        ? { x: cx + Math.cos(a) * radius, y: cy, z: cz + Math.sin(a) * radius }
        : plane === 1
          ? { x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius, z: cz }
          : { x: cx, y: cy + Math.cos(a) * radius, z: cz + Math.sin(a) * radius };
      project(pt);
      if (i === 0) ctx.moveTo(pt.px, pt.py); else ctx.lineTo(pt.px, pt.py);
    }
    ctx.strokeStyle = 'rgba(' + rgb + ',' + alpha + ')';
    ctx.stroke();
  }

  /* ---------- frame ---------- */
  function frame(now) {
    var rdt = Math.min(0.6, (now - last) / 1000);
    var dt = Math.min(0.05, rdt);
    last = now; time += dt;

    ph += (phase - ph) * (1 - Math.exp(-rdt * (reduced ? 12 : 2.6)));
    smx += (mx - smx) * Math.min(1, dt * 2.5);
    smy += (my - smy) * Math.min(1, dt * 2.5);
    forceOwn += (forceOwnT - forceOwn) * Math.min(1, dt * 1.5);
    flash = Math.max(0, flash - dt * 1.2);
    opacity += (opacityT - opacity) * Math.min(1, dt * 3);
    canvas.style.opacity = opacity.toFixed(3);

    if (!reduced) yawBase += dt * 0.045;
    var yaw = yawBase + scrollYaw + smx * 0.32;
    var pitch = -0.34 + smy * 0.16;
    cy_ = Math.cos(yaw); sy_ = Math.sin(yaw); cp_ = Math.cos(pitch); sp_ = Math.sin(pitch);

    var narrow = W < 900;
    var heroK = 1 - smooth(0, 0.9, ph);
    cx0 = narrow ? W * 0.5 : W * (0.71 - 0.03 * heroK);
    cyy0 = narrow ? H * 0.36 : H * 0.53;
    sc = narrow ? Math.min(W, H) / 520 : Math.min(W, H) / 690;
    camD = 1000 - 120 * bell(ph, 3.3, 4.2, 4.8, 5.6);

    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';

    var i, n, e;

    /* phase-derived values */
    var scanR = smooth(0.25, 1.35, ph) * (maxScan + 60);
    var portA = bell(ph, 1.45, 1.9, 2.75, 3.2);
    var beamA = bell(ph, 2.35, 2.7, 3.55, 3.9);
    var escal = smooth(3.4, 4.35, ph);
    var persistA = smooth(4.5, 4.9, ph);
    var exfilA = smooth(5.4, 5.85, ph);

    for (i = 0; i < nodes.length; i++) {
      n = nodes[i];
      project(n);
      if (n.kind === 'atk') { n.disc = 1; continue; }
      n.disc = sat((scanR - n.dAtk) / 90);
      var own = 0;
      if (n.target !== undefined) own = smooth(2.5 + n.target * 0.16, 2.85 + n.target * 0.16, ph);
      if (n.kind === 'gw' && targets.some(function (t) { return t.subnet === n.subnet; })) own = smooth(3.7, 3.95, ph);
      if (n.kind === 'root') own = smooth(4.15, 4.4, ph);
      n.own = Math.max(own, forceOwn);
    }

    /* dust */
    for (i = 0; i < dust.length; i++) {
      var dd = dust[i]; project(dd);
      if (dd.pz < 60) continue;
      ctx.globalAlpha = depthAlpha(dd.pz) * 0.5;
      ctx.fillStyle = 'rgb(' + GREY + ')';
      var ds = Math.max(0.6, dd.ps * 1.1);
      ctx.fillRect(dd.px, dd.py, ds, ds);
    }
    ctx.globalAlpha = 1;

    /* edges */
    ctx.lineWidth = 1;
    for (i = 0; i < edges.length; i++) {
      e = edges[i];
      var A = e.a, B = e.b;
      var da = (depthAlpha(A.pz) + depthAlpha(B.pz)) / 2;
      var known = Math.min(A.disc, B.disc);
      var ownBoth = Math.min(A.own, B.own);
      var base = (0.085 + known * 0.2) * da;
      if (e.kind === 'core') base *= 1.35;
      if (e.kind === 'ingress') base = 0.25 * da;
      ctx.strokeStyle = ownBoth > 0.5 ? 'rgba(' + RED + ',' + (base * 2.2) + ')' : 'rgba(' + WHITE + ',' + base + ')';
      ctx.beginPath(); ctx.moveTo(A.px, A.py); ctx.lineTo(B.px, B.py); ctx.stroke();

      // privilege escalation path draws itself in
      if (e.path >= 0 && escal > 0 && forceOwn < 0.5) {
        var prog = sat(escal * 2 - e.path);
        if (prog > 0) {
          ctx.strokeStyle = 'rgba(' + RED + ',' + (0.85 * da) + ')';
          ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.moveTo(A.px, A.py);
          ctx.lineTo(A.px + (B.px - A.px) * prog, A.py + (B.py - A.py) * prog); ctx.stroke();
          ctx.lineWidth = 1;
          if (prog < 1) drawSprite(SPR.red, A.px + (B.px - A.px) * prog, A.py + (B.py - A.py) * prog, 22, da);
        }
      }
    }

    /* scan sphere from the attacker */
    var scanA = bell(ph, 0.2, 0.4, 1.15, 1.45);
    if (scanA > 0.01 && scanR > 4) {
      ctx.lineWidth = 1;
      var ra = scanA * 0.35 * (1 - (scanR / (maxScan + 60)) * 0.5);
      ring3D(atk.x, atk.y, atk.z, scanR, 0, ra, GREEN);
      ring3D(atk.x, atk.y, atk.z, scanR, 1, ra * 0.6, GREEN);
      ring3D(atk.x, atk.y, atk.z, scanR, 2, ra * 0.6, GREEN);
    }

    /* ambient packets */
    for (i = 0; i < packets.length; i++) {
      var pk = packets[i];
      pk.t += dt * pk.speed * (reduced ? 0.3 : 1);
      if (pk.t >= 1) { packets.splice(i, 1); i--; spawnPacket(); continue; }
      var from = pk.dir > 0 ? pk.e.a : pk.e.b, to = pk.dir > 0 ? pk.e.b : pk.e.a;
      var qx = from.px + (to.px - from.px) * pk.t, qy = from.py + (to.py - from.py) * pk.t;
      var hot = Math.min(from.own, to.own) > 0.5;
      var pa = (0.35 + Math.min(from.disc, to.disc) * 0.5) * depthAlpha((from.pz + to.pz) / 2);
      drawSprite(hot ? SPR.red : SPR.white, qx, qy, 12 * Math.max(0.6, from.ps), pa);
    }

    /* exploit beams: attacker to each foothold */
    if (beamA > 0.01) {
      targets.forEach(function (t, ti) {
        var a2 = beamA * sat((ph - 2.4 - ti * 0.16) / 0.25);
        if (a2 <= 0.01) return;
        ctx.strokeStyle = 'rgba(' + RED + ',' + (0.5 * a2) + ')';
        ctx.setLineDash([3, 5]);
        ctx.lineDashOffset = -time * 30;
        ctx.beginPath(); ctx.moveTo(atk.px, atk.py); ctx.lineTo(t.px, t.py); ctx.stroke();
        ctx.setLineDash([]);
        for (var q = 0; q < 3; q++) {
          var tt = (time * 0.7 + q / 3 + ti * 0.21) % 1;
          drawSprite(SPR.red, atk.px + (t.px - atk.px) * tt, atk.py + (t.py - atk.py) * tt, 16, a2);
        }
      });
    }

    /* nodes, far to near */
    var order = nodes.slice().sort(function (p, q) { return q.pz - p.pz; });
    for (i = 0; i < order.length; i++) {
      n = order[i];
      if (n.pz < 60) continue;
      var da2 = depthAlpha(n.pz);
      var k = n.ps;
      var size = n.kind === 'root' ? 9 : n.kind === 'gw' ? 6 : n.kind === 'atk' ? 7 : 3.4;
      size *= k;
      var pulse = 0.85 + 0.15 * Math.sin(time * 2 + n.phase);
      var glow = 1 + flash * 1.4;
      if (n.kind === 'atk') {
        drawSprite(SPR.green, n.px, n.py, size * 9 * pulse, 0.9 * da2);
        ctx.globalAlpha = da2; ctx.fillStyle = 'rgb(' + GREEN + ')';
        ctx.fillRect(n.px - size / 2, n.py - size / 2, size, size);
        continue;
      }
      if (n.own > 0.02) {
        drawSprite(SPR.red, n.px, n.py, size * (8 + n.own * 4) * pulse * glow, n.own * da2);
      }
      if (n.kind === 'root' && n.own < 0.5) {
        drawSprite(SPR.red, n.px, n.py, size * 6 * pulse, (0.25 + 0.15 * Math.sin(time * 3)) * da2);
      }
      var unk = 1 - n.disc;
      if (n.disc > 0.02 && n.own < 0.98) drawSprite(SPR.white, n.px, n.py, size * 5 * glow, n.disc * (1 - n.own) * 0.55 * da2);
      if (unk > 0.02) drawSprite(SPR.grey, n.px, n.py, size * 4.5, unk * 0.75 * da2);
      ctx.globalAlpha = da2 * (0.55 + n.disc * 0.45);
      ctx.fillStyle = n.own > 0.5 ? 'rgb(' + RED + ')' : n.disc > 0.5 ? '#fff' : 'rgb(' + GREY + ')';
      if (n.kind === 'host') {
        ctx.beginPath(); ctx.arc(n.px, n.py, Math.max(0.8, size * 0.5), 0, Math.PI * 2); ctx.fill();
      } else {
        // gateways and the DC are diamonds
        ctx.save(); ctx.translate(n.px, n.py); ctx.rotate(Math.PI / 4);
        ctx.fillRect(-size / 2, -size / 2, size, size); ctx.restore();
      }
    }

    /* persistence: beacons calling home */
    if (persistA > 0.01) {
      nodes.forEach(function (nn) {
        if (nn.own < 0.5 || nn.pz < 60) return;
        var cyc = ((time * 0.6 + nn.phase) % 1.6) / 1.6;
        ctx.globalAlpha = persistA * (1 - cyc) * 0.6 * depthAlpha(nn.pz);
        ctx.strokeStyle = 'rgb(' + RED + ')';
        ctx.beginPath(); ctx.arc(nn.px, nn.py, 4 + cyc * 26 * nn.ps, 0, Math.PI * 2); ctx.stroke();
      });
    }

    /* exfiltration: the DC streams back to you along an arc */
    if (exfilA > 0.01) {
      var mid = { x: (root.x + atk.x) / 2, y: Math.min(root.y, atk.y) - 260, z: (root.z + atk.z) / 2 };
      project(mid);
      ctx.globalAlpha = exfilA * 0.25;
      ctx.strokeStyle = 'rgb(' + RED + ')';
      ctx.beginPath(); ctx.moveTo(root.px, root.py); ctx.quadraticCurveTo(mid.px, mid.py, atk.px, atk.py); ctx.stroke();
      exfil.forEach(function (ex) {
        ex.t = (ex.t + dt * ex.speed * (reduced ? 0.3 : 1)) % 1;
        var t = ex.t, it = 1 - t;
        var bx = it * it * root.px + 2 * it * t * mid.px + t * t * atk.px;
        var by = it * it * root.py + 2 * it * t * mid.py + t * t * atk.py + ex.off * 6;
        drawSprite(t > 0.85 ? SPR.green : SPR.red, bx, by, 14, exfilA * Math.sin(t * Math.PI));
      });
    }

    /* labels */
    ctx.globalCompositeOperation = 'source-over';
    ctx.font = '10px ui-monospace, "Cascadia Code", Consolas, Menlo, monospace';
    ctx.textBaseline = 'middle';
    for (i = 0; i < nodes.length; i++) {
      n = nodes[i];
      if (n.pz < 60) continue;
      var la = depthAlpha(n.pz);
      if (n.kind === 'atk') {
        ctx.globalAlpha = 0.8 * la; ctx.fillStyle = 'rgb(' + GREEN + ')';
        ctx.fillText('you', n.px + 10, n.py);
      } else if (n.kind === 'root') {
        ctx.globalAlpha = (0.35 + 0.6 * n.disc) * la;
        ctx.fillStyle = n.own > 0.5 ? 'rgb(' + RED + ')' : 'rgba(' + WHITE + ',1)';
        ctx.fillText(n.own > 0.5 ? 'DC01 · domain admin' : 'DC01', n.px + 12, n.py);
      } else if (n.kind === 'gw' && n.disc > 0.5) {
        ctx.globalAlpha = 0.5 * n.disc * la; ctx.fillStyle = 'rgba(' + WHITE + ',1)';
        ctx.fillText(n.label, n.px + 9, n.py);
      } else if (n.kind === 'host' && portA > 0.02 && n.disc > 0.5 && la > 0.55 && (i % 3 === 0 || n.target !== undefined)) {
        ctx.globalAlpha = portA * 0.75 * la;
        ctx.fillStyle = n.own > 0.5 ? 'rgb(' + RED + ')' : 'rgba(' + WHITE + ',1)';
        ctx.fillText(n.svc, n.px + 6, n.py);
      }
      if (n.target !== undefined && n.own > 0.5 && ph < 4.6 && ph > 2.6) {
        ctx.globalAlpha = n.own * la; ctx.fillStyle = 'rgb(' + RED + ')';
        ctx.fillText('shell', n.px + 6, n.py + 12);
      }
    }
    ctx.globalAlpha = 1;

    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  window.Scene = {
    setPhase: function (p) { phase = p; },
    setOpacity: function (o) { opacityT = o; },
    pwnAll: function () { forceOwnT = 1; },
    reset: function () { forceOwnT = 0; },
    flash: function () { flash = 1; }
  };
})();
