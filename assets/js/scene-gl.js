/* scene-gl.js: the attack graph in real 3D. Raw WebGL, hand-written shaders, no libraries.
   Drag to orbit, click to ping. Scroll drives the kill chain exactly like the 2D fallback (scene.js),
   which only runs if this file can't get a WebGL context. */
(function () {
  'use strict';

  var AG = window.AG || {};
  var old = document.getElementById('scene');
  if (!old) return;

  /* ---------- get a context on a fresh canvas; if anything fails, the 2D renderer keeps #scene ---------- */
  var canvas = document.createElement('canvas');
  var gl = null;
  try {
    gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance' }) ||
      canvas.getContext('experimental-webgl');
  } catch (e) { gl = null; }
  if (!gl) return;

  function shader(type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.warn(gl.getShaderInfoLog(s)); return null; }
    return s;
  }
  function program(vs, fs) {
    var v = shader(gl.VERTEX_SHADER, vs), f = shader(gl.FRAGMENT_SHADER, fs);
    if (!v || !f) return null;
    var p = gl.createProgram();
    gl.attachShader(p, v); gl.attachShader(p, f); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { console.warn(gl.getProgramInfoLog(p)); return null; }
    return p;
  }

  var VS_PTS = [
    'attribute vec3 aPos; attribute vec4 aCol; attribute vec2 aSz;',
    'uniform mat4 uProj; uniform mat4 uView; uniform mat4 uModel; uniform vec2 uShift;',
    'uniform float uPx; uniform float uMaxPt; uniform float uFogNear; uniform float uFogFar;',
    'varying vec4 vCol; varying float vShape; varying float vFog;',
    'void main() {',
    '  vec4 mv = uView * uModel * vec4(aPos, 1.0);',
    '  gl_Position = uProj * mv;',
    '  gl_Position.xy += uShift * gl_Position.w;',
    '  float dist = max(1.0, -mv.z);',
    '  gl_PointSize = clamp(aSz.x * uPx / dist, 1.0, uMaxPt);',
    '  vFog = clamp((uFogFar - dist) / (uFogFar - uFogNear), 0.07, 1.0);',
    '  vCol = aCol; vShape = aSz.y;',
    '}'].join('\n');
  var FS_PTS = [
    'precision mediump float;',
    'varying vec4 vCol; varying float vShape; varying float vFog;',
    'void main() {',
    '  float d = length(gl_PointCoord - 0.5) * 2.0;',
    '  if (d > 1.0) discard;',
    '  float a;',
    '  if (vShape < 0.5) { a = smoothstep(0.22, 0.0, d) + exp(-d * d * 6.0) * 0.6 * (1.0 - d); }',
    '  else if (vShape < 1.5) { a = smoothstep(0.1, 0.0, abs(d - 0.8)) * 0.95; }',
    '  else { a = 1.0 - d; a = a * a; }',
    '  a *= vCol.a * vFog;',
    '  gl_FragColor = vec4(vCol.rgb * a, a);',
    '}'].join('\n');
  var VS_LINE = [
    'attribute vec3 aPos; attribute vec4 aCol;',
    'uniform mat4 uProj; uniform mat4 uView; uniform mat4 uModel; uniform vec2 uShift;',
    'uniform float uFogNear; uniform float uFogFar; uniform vec4 uTint;',
    'varying vec4 vCol; varying float vFog; varying vec3 vW;',
    'void main() {',
    '  vec4 w = uModel * vec4(aPos, 1.0); vW = w.xyz;',
    '  vec4 mv = uView * w;',
    '  gl_Position = uProj * mv;',
    '  gl_Position.xy += uShift * gl_Position.w;',
    '  float dist = max(1.0, -mv.z);',
    '  vFog = clamp((uFogFar - dist) / (uFogFar - uFogNear), 0.05, 1.0);',
    '  vCol = aCol * uTint;',
    '}'].join('\n');
  var FS_LINE = [
    'precision mediump float;',
    'varying vec4 vCol; varying float vFog; varying vec3 vW;',
    'uniform float uSweep; uniform float uSweepOn; uniform vec3 uSweepCol;',
    'void main() {',
    '  float a = vCol.a * vFog;',
    '  vec3 c = vCol.rgb;',
    '  if (uSweepOn > 0.5) {',
    '    float s = exp(-pow((vW.z - uSweep) / 70.0, 2.0));',
    '    c = mix(c, uSweepCol, s);',
    '    a += s * vCol.a * 3.5 * vFog;',
    '  }',
    '  gl_FragColor = vec4(c * a, a);',
    '}'].join('\n');

  var P = program(VS_PTS, FS_PTS), L = program(VS_LINE, FS_LINE);
  if (!P || !L) return;

  // everything compiled: take over the #scene slot
  canvas.id = 'scene';
  canvas.setAttribute('aria-hidden', 'true');
  old.parentNode.replaceChild(canvas, old);
  var labels = document.getElementById('scene-labels');
  var lctx = labels ? labels.getContext('2d') : null;

  function locs(p, names, isAttr) {
    var o = {};
    names.forEach(function (n) { o[n] = isAttr ? gl.getAttribLocation(p, n) : gl.getUniformLocation(p, n); });
    return o;
  }
  var PA = locs(P, ['aPos', 'aCol', 'aSz'], true);
  var PU = locs(P, ['uProj', 'uView', 'uModel', 'uShift', 'uPx', 'uMaxPt', 'uFogNear', 'uFogFar']);
  var LA = locs(L, ['aPos', 'aCol'], true);
  var LU = locs(L, ['uProj', 'uView', 'uModel', 'uShift', 'uFogNear', 'uFogFar', 'uTint', 'uSweep', 'uSweepOn', 'uSweepCol']);
  var maxPt = Math.min(256, gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1] || 64);

  /* ---------- tiny matrix kit (column-major, like gl-matrix) ---------- */
  function m4() { var m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; }
  function perspective(out, fovy, aspect, near, far) {
    var f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    out.fill(0);
    out[0] = f / aspect; out[5] = f; out[10] = (far + near) * nf; out[11] = -1; out[14] = 2 * far * near * nf;
  }
  function lookAt(out, e, c, up) {
    var z0 = e[0] - c[0], z1 = e[1] - c[1], z2 = e[2] - c[2];
    var len = 1 / Math.hypot(z0, z1, z2); z0 *= len; z1 *= len; z2 *= len;
    var x0 = up[1] * z2 - up[2] * z1, x1 = up[2] * z0 - up[0] * z2, x2 = up[0] * z1 - up[1] * z0;
    len = Math.hypot(x0, x1, x2); len = len ? 1 / len : 0; x0 *= len; x1 *= len; x2 *= len;
    var y0 = z1 * x2 - z2 * x1, y1 = z2 * x0 - z0 * x2, y2 = z0 * x1 - z1 * x0;
    out[0] = x0; out[1] = y0; out[2] = z0; out[3] = 0;
    out[4] = x1; out[5] = y1; out[6] = z1; out[7] = 0;
    out[8] = x2; out[9] = y2; out[10] = z2; out[11] = 0;
    out[12] = -(x0 * e[0] + x1 * e[1] + x2 * e[2]);
    out[13] = -(y0 * e[0] + y1 * e[1] + y2 * e[2]);
    out[14] = -(z0 * e[0] + z1 * e[1] + z2 * e[2]);
    out[15] = 1;
  }
  function mul(out, a, b) {
    var r = new Float32Array(16);
    for (var c = 0; c < 4; c++) for (var rr = 0; rr < 4; rr++) {
      r[c * 4 + rr] = a[rr] * b[c * 4] + a[4 + rr] * b[c * 4 + 1] + a[8 + rr] * b[c * 4 + 2] + a[12 + rr] * b[c * 4 + 3];
    }
    out.set(r); return out;
  }
  // T * Ry(ry) * Rx(rx) * Rz(rz) * S(s)
  function model(out, tx, ty, tz, ry, rx, rz, s) {
    var cy = Math.cos(ry), sy = Math.sin(ry), cx = Math.cos(rx), sx = Math.sin(rx), cz = Math.cos(rz || 0), sz = Math.sin(rz || 0);
    var Ry = m4(); Ry[0] = cy; Ry[2] = -sy; Ry[8] = sy; Ry[10] = cy;
    var Rx = m4(); Rx[5] = cx; Rx[6] = sx; Rx[9] = -sx; Rx[10] = cx;
    var Rz = m4(); Rz[0] = cz; Rz[1] = sz; Rz[4] = -sz; Rz[5] = cz;
    var S = m4(); S[0] = S[5] = S[10] = s;
    var T = m4(); T[12] = tx; T[13] = ty; T[14] = tz;
    mul(out, T, Ry); mul(out, out, Rx); mul(out, out, Rz); mul(out, out, S);
    return out;
  }
  function xform(m, x, y, z) {
    return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
  }

  /* ---------- helpers ---------- */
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
  function lerp(a, b, t) { return a + (b - a) * t; }
  function dist(p, q) { var dx = p.x - q.x, dy = p.y - q.y, dz = p.z - q.z; return Math.sqrt(dx * dx + dy * dy + dz * dz); }

  var RED = [1.0, 0.24, 0.24], WHITE = [0.91, 0.91, 0.89], GREEN = [0.24, 0.99, 0.6], GREY = [0.5, 0.53, 0.58], STEEL = [0.42, 0.5, 0.62];

  /* ---------- network: same seed and layout as the 2D renderer ---------- */
  var nodes = [], edges = [];
  var SERVICES = ['22/ssh', '80/http', '443/https', '445/smb', '3306/mysql', '8080/http-proxy', '5555/adb', '53/dns',
    '3389/rdp', '139/netbios', '21/ftp', '25/smtp', '5432/postgres', '6379/redis', '88/kerberos', '389/ldap', '5985/winrm'];
  function addNode(x, y, z, kind, subnet) {
    var n = { x: x, y: y, z: z, kind: kind, subnet: subnet, disc: 0, own: 0, svc: SERVICES[Math.floor(rnd() * SERVICES.length)], phase: rnd() * Math.PI * 2 };
    nodes.push(n); return n;
  }
  function link(a, b, kind) { var e = { a: a, b: b, kind: kind || 'lan', path: -1 }; edges.push(e); return e; }

  var root = addNode(0, -20, 0, 'root', -1);
  var gws = [], SUBNETS = 5, s, k;
  for (s = 0; s < SUBNETS; s++) {
    var ang = (s / SUBNETS) * Math.PI * 2 + 0.35, R = 255;
    var gx = Math.cos(ang) * R, gz = Math.sin(ang) * R, gy = rr(-80, 90);
    var gw = addNode(gx, gy, gz, 'gw', s);
    gw.label = '10.0.' + (s + 1) + '.1'; gw.hosts = []; gws.push(gw);
    link(gw, root, 'core');
    var count = 9 + Math.floor(rnd() * 5);
    for (k = 0; k < count; k++) {
      var u = rnd() * Math.PI * 2, v = Math.acos(rr(-1, 1)), r = rr(48, 118);
      var h = addNode(gx + Math.sin(v) * Math.cos(u) * r + Math.cos(ang) * 46, gy + Math.cos(v) * r * 0.72,
        gz + Math.sin(v) * Math.sin(u) * r + Math.sin(ang) * 46, 'host', s);
      gw.hosts.push(h); link(h, gw);
    }
    for (k = 0; k < 3; k++) {
      var a1 = gw.hosts[Math.floor(rnd() * gw.hosts.length)], b1 = gw.hosts[Math.floor(rnd() * gw.hosts.length)];
      if (a1 !== b1) link(a1, b1, 'peer');
    }
  }
  for (s = 0; s < SUBNETS; s++) link(gws[s], gws[(s + 1) % SUBNETS], 'core');
  var atk = addNode(470, 230, 330, 'atk', -2);
  var nearest = gws.slice().sort(function (p, q) { return dist(atk, p) - dist(atk, q); })[0];
  link(atk, nearest, 'ingress');
  var targets = [0, 2, 3].map(function (i) { return gws[i].hosts[0]; });
  targets.forEach(function (t, i) {
    t.target = i;
    edges.forEach(function (e) {
      if (e.a === t && e.b === gws[t.subnet]) e.path = 0;
      if (e.a === gws[t.subnet] && e.b === root) e.path = 1;
    });
  });
  nodes.forEach(function (n) { n.y = -n.y; }); // 2D screen space had y pointing down
  var maxScan = 0;
  nodes.forEach(function (n) { n.dAtk = dist(n, atk); if (n.dAtk > maxScan) maxScan = n.dAtk; });

  /* ---------- static geometry ---------- */
  function buf(data) { var b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; }

  var narrow = window.innerWidth < 760;
  // dust / far data field
  var DUST = narrow ? 1100 : 2600, dustArr = new Float32Array(DUST * 9);
  for (var di = 0; di < DUST; di++) {
    var du = rnd() * Math.PI * 2, dv = Math.acos(rr(-1, 1)), dr = rr(620, 2500), pick = rnd();
    var col = pick < 0.04 ? RED : pick < 0.08 ? WHITE : GREY;
    dustArr.set([Math.sin(dv) * Math.cos(du) * dr, Math.cos(dv) * dr * 0.55, Math.sin(dv) * Math.sin(du) * dr,
      col[0], col[1], col[2], pick < 0.08 ? 0.9 : rr(0.25, 0.6), rr(5, 13), 2], di * 9);
  }
  var dustBuf = buf(dustArr);

  // floor grid, subdivided so it can fade out radially
  var GY = -330, GEXT = 2300, GSTEP = 115, GSEG = 46, grid = [];
  function gridV(x, z) { var rad = Math.hypot(x, z); var f = Math.pow(sat(1 - rad / GEXT), 1.6); grid.push(x, GY, z, STEEL[0], STEEL[1], STEEL[2], 0.2 * f); }
  for (var gl1 = -GEXT; gl1 <= GEXT + 1; gl1 += GSTEP) {
    for (var sg = 0; sg < GSEG; sg++) {
      var t0 = -GEXT + (2 * GEXT) * sg / GSEG, t1 = -GEXT + (2 * GEXT) * (sg + 1) / GSEG;
      gridV(gl1, t0); gridV(gl1, t1);
      gridV(t0, gl1); gridV(t1, gl1);
    }
  }
  var gridArr = new Float32Array(grid), gridBuf = buf(gridArr), gridCount = gridArr.length / 7;

  function edgesFrom(verts, maxD) {
    var out = [];
    for (var i = 0; i < verts.length; i++) for (var j = i + 1; j < verts.length; j++) {
      var d = Math.hypot(verts[i][0] - verts[j][0], verts[i][1] - verts[j][1], verts[i][2] - verts[j][2]);
      if (d < maxD) out.push(verts[i][0], verts[i][1], verts[i][2], 1, 1, 1, 1, verts[j][0], verts[j][1], verts[j][2], 1, 1, 1, 1);
    }
    return new Float32Array(out);
  }
  var PHI = (1 + Math.sqrt(5)) / 2;
  var ico = [[-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0], [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI], [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1]];
  var icoLen = Math.hypot(1, PHI);
  var icoArr = edgesFrom(ico.map(function (p) { return [p[0] / icoLen, p[1] / icoLen, p[2] / icoLen]; }), 2.05 / icoLen);
  var octArr = edgesFrom([[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], 1.5);
  var tetArr = edgesFrom([[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]].map(function (p) { return [p[0] / 1.732, p[1] / 1.732, p[2] / 1.732]; }), 2);
  var icoBuf = buf(icoArr), octBuf = buf(octArr), tetBuf = buf(tetArr);

  var sph = [];
  function sv(th, ph) { sph.push(Math.sin(ph) * Math.cos(th), Math.cos(ph), Math.sin(ph) * Math.sin(th), 1, 1, 1, 1); }
  for (var mi = 0; mi < 12; mi++) { var th = mi / 12 * Math.PI * 2; for (var si = 0; si < 24; si++) { sv(th, si / 24 * Math.PI); sv(th, (si + 1) / 24 * Math.PI); } }
  for (var pi = 1; pi < 8; pi++) { var phh = pi / 8 * Math.PI; for (var ti = 0; ti < 40; ti++) { sv(ti / 40 * Math.PI * 2, phh); sv((ti + 1) / 40 * Math.PI * 2, phh); } }
  var sphArr = new Float32Array(sph), sphBuf = buf(sphArr);

  var circ = [];
  for (var ci = 0; ci < 72; ci++) {
    var c0 = ci / 72 * Math.PI * 2, c1 = (ci + 1) / 72 * Math.PI * 2;
    circ.push(Math.cos(c0), 0, Math.sin(c0), 1, 1, 1, 1, Math.cos(c1), 0, Math.sin(c1), 1, 1, 1, 1);
  }
  var circArr = new Float32Array(circ), circBuf = buf(circArr);

  // dynamic buffers
  var ptsBuf = gl.createBuffer(), lineBuf = gl.createBuffer();
  var PTS = new Float32Array(9 * 1400), LNS = new Float32Array(7 * 2 * 1600);
  var np = 0, nl = 0;
  function pt(x, y, z, c, a, size, shape) {
    if (np >= 1400 || a <= 0.004) return;
    var o = np * 9;
    PTS[o] = x; PTS[o + 1] = y; PTS[o + 2] = z; PTS[o + 3] = c[0]; PTS[o + 4] = c[1]; PTS[o + 5] = c[2]; PTS[o + 6] = a; PTS[o + 7] = size; PTS[o + 8] = shape || 0;
    np++;
  }
  function ln(ax, ay, az, bx, by, bz, c, a1, a2) {
    if (nl >= 1600 || (a1 <= 0.004 && a2 <= 0.004)) return;
    var o = nl * 14;
    LNS[o] = ax; LNS[o + 1] = ay; LNS[o + 2] = az; LNS[o + 3] = c[0]; LNS[o + 4] = c[1]; LNS[o + 5] = c[2]; LNS[o + 6] = a1;
    LNS[o + 7] = bx; LNS[o + 8] = by; LNS[o + 9] = bz; LNS[o + 10] = c[0]; LNS[o + 11] = c[1]; LNS[o + 12] = c[2]; LNS[o + 13] = a2 === undefined ? a1 : a2;
    nl++;
  }

  /* ---------- state ---------- */
  var proj = m4(), view = m4(), ident = m4(), tmp = m4(), vp = m4();
  var W = 0, H = 0, DPR = 1, shiftX = 0, shiftY = 0, pxScale = 1;
  var phase = 0, ph = 0, mx = 0, my = 0, smx = 0, smy = 0;
  var yawBase = 0.6, scrollYaw = 0, dragYaw = 0, dragPitch = 0, velYaw = 0, velPitch = 0;
  var forceOwn = 0, forceOwnT = 0, flash = 0, pingT = -1;
  var opacity = 1, opacityT = 1, time = 0, last = performance.now(), lost = false, dragging = false;
  var reduced = !!AG.reduced;

  var packets = [];
  function spawnPacket() { packets.push({ e: edges[Math.floor(rnd() * edges.length)], t: 0, dir: rnd() < 0.5 ? 1 : -1, speed: rr(0.22, 0.6) }); }
  for (var pk = 0; pk < 26; pk++) { spawnPacket(); packets[pk].t = rnd(); }
  var exfil = [];
  for (var ex = 0; ex < 46; ex++) exfil.push({ t: ex / 46, off: rr(-1, 1), speed: rr(0.16, 0.28) });

  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, window.innerWidth < 760 ? 1.5 : 2);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    if (labels) { labels.width = Math.round(W * DPR); labels.height = Math.round(H * DPR); }
    gl.viewport(0, 0, canvas.width, canvas.height);
    narrow = W < 900;
  }
  window.addEventListener('resize', resize, { passive: true });
  resize();

  window.addEventListener('pointermove', function (e) {
    if (e.pointerType === 'touch') return;
    mx = (e.clientX / W) * 2 - 1; my = (e.clientY / H) * 2 - 1;
  }, { passive: true });
  window.addEventListener('scroll', function () { scrollYaw = window.scrollY * 0.0003; }, { passive: true });

  // orbit by dragging the hero's empty side; a click without a drag sends a ping
  var drag = document.getElementById('scene-drag');
  if (drag) {
    var down = null;
    drag.addEventListener('pointerdown', function (e) {
      down = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, moved: 0, t: performance.now() };
      drag.setPointerCapture(e.pointerId);
      drag.classList.add('dragging'); dragging = true;
    });
    drag.addEventListener('pointermove', function (e) {
      if (!down) return;
      var dx = e.clientX - down.lx, dy = e.clientY - down.ly;
      down.lx = e.clientX; down.ly = e.clientY;
      down.moved += Math.abs(dx) + Math.abs(dy);
      velYaw = dx * 0.006; velPitch = dy * 0.004;
      dragYaw += velYaw; dragPitch = clamp(dragPitch + velPitch, -0.35, 0.6);
    });
    function up() {
      if (!down) return;
      if (down.moved < 6) window.Scene.ping();
      down = null; drag.classList.remove('dragging'); dragging = false;
    }
    drag.addEventListener('pointerup', up);
    drag.addEventListener('pointercancel', up);
  }

  canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); lost = true; });

  /* ---------- draw helpers ---------- */
  function usePoints(modelM) {
    gl.useProgram(P);
    gl.uniformMatrix4fv(PU.uProj, false, proj); gl.uniformMatrix4fv(PU.uView, false, view); gl.uniformMatrix4fv(PU.uModel, false, modelM || ident);
    gl.uniform2f(PU.uShift, shiftX, shiftY); gl.uniform1f(PU.uPx, pxScale); gl.uniform1f(PU.uMaxPt, maxPt);
    gl.uniform1f(PU.uFogNear, 500); gl.uniform1f(PU.uFogFar, 2700);
  }
  function bindPoints(b) {
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.enableVertexAttribArray(PA.aPos); gl.vertexAttribPointer(PA.aPos, 3, gl.FLOAT, false, 36, 0);
    gl.enableVertexAttribArray(PA.aCol); gl.vertexAttribPointer(PA.aCol, 4, gl.FLOAT, false, 36, 12);
    gl.enableVertexAttribArray(PA.aSz); gl.vertexAttribPointer(PA.aSz, 2, gl.FLOAT, false, 36, 28);
  }
  function useLines(modelM, tint, sweep) {
    gl.useProgram(L);
    gl.uniformMatrix4fv(LU.uProj, false, proj); gl.uniformMatrix4fv(LU.uView, false, view); gl.uniformMatrix4fv(LU.uModel, false, modelM || ident);
    gl.uniform2f(LU.uShift, shiftX, shiftY); gl.uniform1f(LU.uFogNear, 500); gl.uniform1f(LU.uFogFar, 2800);
    gl.uniform4fv(LU.uTint, tint || [1, 1, 1, 1]);
    gl.uniform1f(LU.uSweepOn, sweep === undefined ? 0 : 1); gl.uniform1f(LU.uSweep, sweep || 0); gl.uniform3fv(LU.uSweepCol, RED);
  }
  function bindLines(b) {
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.enableVertexAttribArray(LA.aPos); gl.vertexAttribPointer(LA.aPos, 3, gl.FLOAT, false, 28, 0);
    gl.enableVertexAttribArray(LA.aCol); gl.vertexAttribPointer(LA.aCol, 4, gl.FLOAT, false, 28, 12);
  }
  function wire(b, count, modelM, tint) { useLines(modelM, tint); bindLines(b); gl.drawArrays(gl.LINES, 0, count); }

  function project(x, y, z) {
    var cx = vp[0] * x + vp[4] * y + vp[8] * z + vp[12];
    var cy = vp[1] * x + vp[5] * y + vp[9] * z + vp[13];
    var cw = vp[3] * x + vp[7] * y + vp[11] * z + vp[15];
    if (cw <= 1) return null;
    return { x: ((cx / cw + shiftX) + 1) / 2 * W, y: (1 - (cy / cw + shiftY)) / 2 * H, w: cw };
  }

  /* camera keyframes per kill-chain phase: hero, recon, enum, exploit, privesc, persist, exfil */
  var K_DIST = [930, 1250, 1000, 930, 700, 1020, 1180, 1180];
  var K_PITCH = [0.3, 0.46, 0.3, 0.24, 0.16, 0.36, 0.56, 0.56];
  function key(arr, p) { var i = Math.floor(clamp(p, 0, arr.length - 2)), f = smooth(0, 1, p - i); return lerp(arr[i], arr[i + 1], f); }

  /* ---------- frame ---------- */
  function frame(now) {
    requestAnimationFrame(frame);
    if (lost || document.hidden) { last = now; return; }
    var rdt = Math.min(0.6, (now - last) / 1000);   // real elapsed time, so easing keeps up on slow devices
    var dt = Math.min(0.05, rdt);                     // capped step for motion
    last = now; time += dt;
    function ease(k) { return 1 - Math.exp(-rdt * k); }

    ph += (phase - ph) * ease(reduced ? 12 : 2.6);
    smx += (mx - smx) * ease(3); smy += (my - smy) * ease(3);
    forceOwn += (forceOwnT - forceOwn) * ease(1.6);
    flash = Math.max(0, flash - rdt * 1.3);
    opacity += (opacityT - opacity) * ease(3.5);
    canvas.style.opacity = opacity.toFixed(3);
    if (labels) labels.style.opacity = opacity.toFixed(3);
    if (!reduced) yawBase += dt * 0.05;
    velYaw *= 0.92; velPitch *= 0.92;
    if (!dragging) { dragYaw += velYaw; dragPitch *= 0.995; }
    if (pingT >= 0) { pingT += dt; if (pingT > 2.2) pingT = -1; }

    var heroK = 1 - smooth(0, 0.9, ph);
    var yaw = yawBase + scrollYaw + smx * 0.35 + dragYaw;
    var pitch = clamp(key(K_PITCH, ph) + smy * 0.1 + dragPitch, -0.2, 1.25);
    var D = key(K_DIST, ph) * (narrow ? 1.25 : 1);
    var eye = [Math.cos(pitch) * Math.sin(yaw) * D, Math.sin(pitch) * D, Math.cos(pitch) * Math.cos(yaw) * D];
    lookAt(view, eye, [0, -10, 0], [0, 1, 0]);
    perspective(proj, 50 * Math.PI / 180, W / H, 10, 6000);
    mul(vp, proj, view);
    shiftX = narrow ? 0 : lerp(0.4, 0.3, heroK);
    shiftY = narrow ? lerp(0.0, W < 600 ? 0.5 : 0.3, heroK) : 0; // phones: the core floats in the empty space above the text
    pxScale = (H * DPR) * proj[5] / 2;

    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);

    /* phase-derived values (same thresholds as the 2D renderer) */
    var scanR = smooth(0.25, 1.35, ph) * (maxScan + 60);
    var portA = bell(ph, 1.45, 1.9, 2.75, 3.2);
    var beamA = bell(ph, 2.35, 2.7, 3.55, 3.9);
    var escal = smooth(3.4, 4.35, ph);
    var persistA = smooth(4.5, 4.9, ph);
    var exfilA = smooth(5.4, 5.85, ph);
    var pingR = pingT >= 0 ? (pingT / 1.4) * (maxScan + 80) : -1;

    var i, n, e;
    for (i = 0; i < nodes.length; i++) {
      n = nodes[i];
      if (n.kind === 'atk') { n.disc = 1; continue; }
      n.disc = sat((scanR - n.dAtk) / 90);
      if (pingR > 0) n.ping = sat(1 - Math.abs(pingR - n.dAtk) / 70); else n.ping = 0;
      var own = 0;
      if (n.target !== undefined) own = smooth(2.5 + n.target * 0.16, 2.85 + n.target * 0.16, ph);
      if (n.kind === 'gw' && targets.some(function (t) { return t.subnet === n.subnet; })) own = smooth(3.7, 3.95, ph);
      if (n.kind === 'root') own = smooth(4.15, 4.4, ph);
      n.own = Math.max(own, forceOwn);
    }

    /* 1. data field */
    var dustM = model(tmp, 0, 0, 0, time * 0.012, 0, 0, 1);
    usePoints(dustM); bindPoints(dustBuf); gl.drawArrays(gl.POINTS, 0, DUST);

    /* 2. floor grid with a radar sweep */
    var sweep = ((time * 260) % (GEXT * 2.4)) - GEXT * 1.2;
    useLines(ident, [1, 1, 1, narrow ? 0.7 : 1], sweep); bindLines(gridBuf); gl.drawArrays(gl.LINES, 0, gridCount);

    np = 0; nl = 0;

    /* 3. edges */
    for (i = 0; i < edges.length; i++) {
      e = edges[i];
      var A = e.a, B = e.b;
      var known = Math.min(A.disc, B.disc), ownBoth = Math.min(A.own, B.own);
      var base = 0.09 + known * 0.22;
      if (e.kind === 'core') base *= 1.4;
      if (e.kind === 'ingress') base = 0.4;
      var pingHit = Math.max(A.ping || 0, B.ping || 0) * 0.35;
      ln(A.x, A.y, A.z, B.x, B.y, B.z, ownBoth > 0.5 ? RED : (e.kind === 'ingress' ? GREEN : WHITE), (ownBoth > 0.5 ? base * 2 : base) + pingHit);
      if (e.path >= 0 && escal > 0 && forceOwn < 0.5) {
        var prog = sat(escal * 2 - e.path);
        if (prog > 0) {
          var mxp = A.x + (B.x - A.x) * prog, myp = A.y + (B.y - A.y) * prog, mzp = A.z + (B.z - A.z) * prog;
          for (var th2 = 0; th2 < 3; th2++) ln(A.x, A.y + th2 * 0.8, A.z, mxp, myp + th2 * 0.8, mzp, RED, 0.85);
          if (prog < 1) pt(mxp, myp, mzp, RED, 1, 46, 0);
        }
      }
    }

    /* 4. exploit beams: dashed, animated */
    if (beamA > 0.01) {
      targets.forEach(function (t, ti) {
        var a2 = beamA * sat((ph - 2.4 - ti * 0.16) / 0.25);
        if (a2 <= 0.01) return;
        var segs = 26, off = (time * 1.6) % 1;
        for (var sgi = 0; sgi < segs; sgi++) {
          var f0 = (sgi + off) / segs, f1 = (sgi + off + 0.45) / segs;
          if (f1 > 1) continue;
          ln(atk.x + (t.x - atk.x) * f0, atk.y + (t.y - atk.y) * f0, atk.z + (t.z - atk.z) * f0,
            atk.x + (t.x - atk.x) * f1, atk.y + (t.y - atk.y) * f1, atk.z + (t.z - atk.z) * f1, RED, 0.7 * a2);
        }
        for (var q = 0; q < 3; q++) {
          var tt = (time * 0.7 + q / 3 + ti * 0.21) % 1;
          pt(atk.x + (t.x - atk.x) * tt, atk.y + (t.y - atk.y) * tt, atk.z + (t.z - atk.z) * tt, RED, a2, 30, 0);
        }
      });
    }

    /* 5. exfil: an arc from the DC back to you */
    if (exfilA > 0.01) {
      var mid = { x: (root.x + atk.x) / 2, y: Math.max(root.y, atk.y) + 300, z: (root.z + atk.z) / 2 };
      function bez(t) { var it = 1 - t; return [it * it * root.x + 2 * it * t * mid.x + t * t * atk.x, it * it * root.y + 2 * it * t * mid.y + t * t * atk.y, it * it * root.z + 2 * it * t * mid.z + t * t * atk.z]; }
      var prev = bez(0);
      for (var bi = 1; bi <= 40; bi++) { var cur = bez(bi / 40); ln(prev[0], prev[1], prev[2], cur[0], cur[1], cur[2], RED, 0.3 * exfilA); prev = cur; }
      exfil.forEach(function (x) {
        x.t = (x.t + dt * x.speed * (reduced ? 0.3 : 1)) % 1;
        var p3 = bez(x.t);
        pt(p3[0] + x.off * 6, p3[1], p3[2], x.t > 0.85 ? GREEN : RED, exfilA * Math.sin(x.t * Math.PI), 22, 0);
      });
    }

    /* 6. nodes */
    for (i = 0; i < nodes.length; i++) {
      n = nodes[i];
      var pulse = 0.85 + 0.15 * Math.sin(time * 2.2 + n.phase);
      var glow = 1 + flash * 1.3 + (n.ping || 0) * 1.2;
      if (n.kind === 'atk') { pt(n.x, n.y, n.z, GREEN, 0.95, 60 * pulse, 0); continue; }
      if (n.kind === 'root') {
        pt(n.x, n.y, n.z, n.own > 0.5 ? RED : WHITE, 0.8, (90 + heroK * 40) * pulse * glow, 0);
        pt(n.x, n.y, n.z, RED, 0.25 + 0.15 * Math.sin(time * 3), 160 + heroK * 60, 0);
        continue;
      }
      var size = n.kind === 'gw' ? 34 : 18;
      var c = n.own > 0.5 ? RED : WHITE;
      var alpha = n.own > 0.5 ? 1 : 0.35 + n.disc * 0.6 + (n.ping || 0) * 0.5;
      if (n.own < 0.5 && n.disc < 0.5 && !(n.ping > 0.1)) c = GREY;
      pt(n.x, n.y, n.z, c, alpha, size * glow * (n.own > 0.5 ? 1.5 * pulse : 1), 0);
    }

    /* 7. ambient traffic with short trails */
    for (i = 0; i < packets.length; i++) {
      var p = packets[i];
      p.t += dt * p.speed * (reduced ? 0.3 : 1);
      if (p.t >= 1) { packets.splice(i, 1); i--; spawnPacket(); continue; }
      var from = p.dir > 0 ? p.e.a : p.e.b, to = p.dir > 0 ? p.e.b : p.e.a;
      var hot = Math.min(from.own, to.own) > 0.5;
      var pa = 0.45 + Math.min(from.disc, to.disc) * 0.5;
      for (var tr = 0; tr < 4; tr++) {
        var ft = p.t - tr * 0.025;
        if (ft < 0) break;
        pt(from.x + (to.x - from.x) * ft, from.y + (to.y - from.y) * ft, from.z + (to.z - from.z) * ft, hot ? RED : WHITE, pa * (1 - tr * 0.24), 16 - tr * 2.5, 0);
      }
    }

    /* 8. persistence beacons */
    if (persistA > 0.01) {
      nodes.forEach(function (nn) {
        if (nn.own < 0.5 || nn.kind === 'atk') return;
        var cyc = ((time * 0.6 + nn.phase) % 1.6) / 1.6;
        pt(nn.x, nn.y, nn.z, RED, persistA * (1 - cyc) * 0.8, 30 + cyc * 110, 1);
      });
    }

    /* 9. orbit particles around the DC */
    var orbitM = [];
    for (var oi = 0; oi < 3; oi++) {
      var om = model(new Float32Array(16), root.x, root.y, root.z, time * (0.35 + oi * 0.17) + oi * 1.3, 0.9 + oi * 0.55, oi * 0.4, 70 + oi * 26 + heroK * 18);
      orbitM.push(om);
      for (var op = 0; op < 2; op++) {
        var th3 = time * (1.1 - oi * 0.2) + op * Math.PI;
        var o3 = xform(om, Math.cos(th3), 0, Math.sin(th3));
        pt(o3[0], o3[1], o3[2], root.own > 0.5 ? RED : WHITE, 0.9, 20, 0);
      }
    }

    /* flush dynamic lines + points */
    if (nl) { useLines(ident); bindLines(lineBuf); gl.bufferData(gl.ARRAY_BUFFER, LNS.subarray(0, nl * 14), gl.DYNAMIC_DRAW); gl.drawArrays(gl.LINES, 0, nl * 2); }

    /* 10. wireframe solids */
    var coreCol = root.own > 0.5 ? RED : WHITE;
    var cs = (30 + heroK * 16) * (1 + flash * 0.25);
    wire(icoBuf, icoArr.length / 7, model(tmp, root.x, root.y, root.z, time * 0.4, time * 0.23, 0, cs), [coreCol[0], coreCol[1], coreCol[2], 0.85]);
    wire(icoBuf, icoArr.length / 7, model(tmp, root.x, root.y, root.z, -time * 0.7, time * 0.31, 0.5, cs * 0.55), [RED[0], RED[1], RED[2], 0.6]);
    wire(octBuf, octArr.length / 7, model(tmp, root.x, root.y, root.z, time * 0.9, 0.3, 0, cs * 1.5), [coreCol[0], coreCol[1], coreCol[2], 0.18]);
    orbitM.forEach(function (om) { wire(circBuf, circArr.length / 7, om, [coreCol[0], coreCol[1], coreCol[2], 0.22]); });
    gws.forEach(function (g, gi) {
      var gc = g.own > 0.5 ? RED : WHITE;
      wire(octBuf, octArr.length / 7, model(tmp, g.x, g.y, g.z, time * 0.8 + gi, time * 0.5, 0, 13), [gc[0], gc[1], gc[2], 0.25 + g.disc * 0.55]);
    });
    wire(tetBuf, tetArr.length / 7, model(tmp, atk.x, atk.y, atk.z, time * 1.2, time * 0.7, 0, 20), [GREEN[0], GREEN[1], GREEN[2], 0.9]);

    /* 11. scan sphere and ping */
    var scanA = bell(ph, 0.2, 0.4, 1.15, 1.45);
    if (scanA > 0.01 && scanR > 4) {
      wire(sphBuf, sphArr.length / 7, model(tmp, atk.x, atk.y, atk.z, time * 0.2, 0, 0, scanR), [GREEN[0], GREEN[1], GREEN[2], scanA * 0.16 * (1 - scanR / (maxScan + 60) * 0.7)]);
    }
    if (pingR > 0) {
      wire(sphBuf, sphArr.length / 7, model(tmp, atk.x, atk.y, atk.z, 0, 0, 0, pingR), [GREEN[0], GREEN[1], GREEN[2], 0.35 * sat(1 - pingT / 1.6)]);
    }

    if (np) {
      usePoints(ident); bindPoints(ptsBuf);
      gl.bufferData(gl.ARRAY_BUFFER, PTS.subarray(0, np * 9), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.POINTS, 0, np);
    }

    /* 12. labels on a 2D overlay */
    if (lctx) {
      lctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      lctx.clearRect(0, 0, W, H);
      lctx.font = '10.5px ui-monospace, "Cascadia Code", Consolas, Menlo, monospace';
      lctx.textBaseline = 'middle';
      for (i = 0; i < nodes.length; i++) {
        n = nodes[i];
        var sp = project(n.x, n.y, n.z);
        if (!sp || sp.x < -50 || sp.x > W + 50 || sp.y < -20 || sp.y > H + 20) continue;
        var fade = clamp(1.6 - sp.w / 1100, 0.15, 1);
        if (n.kind === 'atk') { lctx.globalAlpha = 0.9 * fade; lctx.fillStyle = '#3dfc9a'; lctx.fillText('you · 10.10.14.7', sp.x + 16, sp.y); }
        else if (n.kind === 'root') {
          lctx.globalAlpha = (0.5 + 0.5 * n.disc) * fade; lctx.fillStyle = n.own > 0.5 ? '#ff3d3d' : '#e7e8e3';
          lctx.fillText(n.own > 0.5 ? 'DC01 · domain admin' : 'DC01 · 10.0.0.1', sp.x + 34, sp.y - 26);
        } else if (n.kind === 'gw' && n.disc > 0.5) {
          lctx.globalAlpha = 0.6 * n.disc * fade; lctx.fillStyle = n.own > 0.5 ? '#ff3d3d' : '#e7e8e3';
          lctx.fillText(n.label, sp.x + 14, sp.y);
        } else if (n.kind === 'host' && portA > 0.02 && n.disc > 0.5 && fade > 0.5 && (i % 3 === 0 || n.target !== undefined)) {
          lctx.globalAlpha = portA * 0.8 * fade; lctx.fillStyle = n.own > 0.5 ? '#ff3d3d' : '#e7e8e3';
          lctx.fillText(n.svc, sp.x + 8, sp.y);
        }
        if (n.target !== undefined && n.own > 0.5 && ph < 4.6 && ph > 2.6) {
          lctx.globalAlpha = n.own * fade; lctx.fillStyle = '#ff3d3d';
          lctx.fillText('shell', sp.x + 8, sp.y + 13);
        }
      }
      lctx.globalAlpha = 1;
    }
  }
  requestAnimationFrame(frame);

  window.Scene = {
    gl: true,
    setPhase: function (p) { phase = p; },
    setOpacity: function (o) { opacityT = o; },
    pwnAll: function () { forceOwnT = 1; },
    reset: function () { forceOwnT = 0; },
    flash: function () { flash = 1; },
    ping: function () { pingT = 0; flash = Math.max(flash, 0.4); }
  };
})();
