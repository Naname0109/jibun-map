/* じぶんマップ: 地図の読み込み・道のつなぎ・画像を描く所。
   座標の単位 U は、ズーム 14 のタイルを 4096 に割った 1 目盛り（日本で約 0.5 m）。
   コースと GPX はどこにも送らない。ここから外に出るのは地図のタイルの番号（z/x/y）だけ（回数を数えるのは count.js）。 */
'use strict';
var NAME = 'じぶんマップ';                            // 画像の右下に入る名前。変えたら web/ の画像を全部撮り直す（shots/）
var TILE = 'https://cyberjapandata.gsi.go.jp/xyz/experimental_bvmap/';
var CREDIT = '国土地理院ベクトルタイル提供実験を加工して作成';
var MAX_TILES = 30;                                  // 1 枚の絵で読み込むタイルの上限
var WORLD = 4096 * 16384;

var lonX = lon => (lon + 180) / 360 * WORLD;
var latY = la => (1 - Math.asinh(Math.tan(la * Math.PI / 180)) / Math.PI) / 2 * WORLD;
var yLat = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / WORLD))) * 180 / Math.PI;
var mPerU = y => 40075016.686 * Math.cos(yLat(y) * Math.PI / 180) / WORLD;
var hyp = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/* ---------- ベクトルタイルを読む ---------- */
function readTile(u8, z) {
  const td = new TextDecoder(), dv = new DataView(u8.buffer, u8.byteOffset); let p = 0;
  const vi = () => { let r = 0, s = 1, b; do { b = u8[p++]; r += (b & 127) * s; s *= 128; } while (b & 128); return r; };
  const each = (end, fn) => { while (p < end) { const t = vi(), w = t & 7, n = t >> 3; if (w === 2) { const l = vi(), e = p + l; fn(n, e); p = e; } else if (w === 0) fn(n, vi()); else if (w === 1) { fn(n, dv.getFloat64(p, true)); p += 8; } else { fn(n, dv.getFloat32(p, true)); p += 4; } } };
  const T = { water: new Path2D(), shore: new Path2D(), coast: new Path2D(), border: new Path2D(), river: new Path2D(), c1: new Path2D(), c5: new Path2D(), bld: new Path2D(), cliff: new Path2D(), rail: new Path2D(), rd: [0, 1, 2, 3].map(() => new Path2D()), sym: [], lab: [], lines: [] };
  each(u8.length, (n, e) => {
    if (n !== 3) return;
    const keys = [], vals = [], fs = []; let name = '', ext = 4096;
    each(e, (n, e) => {
      if (n === 1) name = td.decode(u8.subarray(p, e)); else if (n === 3) keys.push(td.decode(u8.subarray(p, e))); else if (n === 5) ext = e;
      else if (n === 4) { let v; each(e, (n, x) => { v = n === 1 ? td.decode(u8.subarray(p, x)) : n === 6 ? (x % 2 ? -(x + 1) / 2 : x / 2) : x; }); vals.push(v); }
      else if (n === 2) { const f = { t: 0, a: 0, b: 0, g: 0, h: 0 }; each(e, (n, x) => { if (n === 3) f.t = x; else if (n === 2) { f.a = p; f.b = x; } else if (n === 4) { f.g = p; f.h = x; } }); fs.push(f); }
    });
    if (!/^(waterarea|river|contour|building|landforml|coastline|boundary|railway|road|symbol|label)$/.test(name)) return;
    const q = 4096 / ext;
    for (const f of fs) {
      const A = {}; p = f.a; while (p < f.b) { const k = keys[vi()]; A[k] = vals[vi()]; }
      const L = []; let x = 0, y = 0, cur = null; p = f.g;
      while (p < f.h) { const c = vi(), id = c & 7, m = c >> 3; if (id === 7) { if (cur && cur.length) cur.push(cur[0]); continue; } for (let i = 0; i < m; i++) { const a = vi(), b = vi(); x += a % 2 ? -(a + 1) / 2 : a / 2; y += b % 2 ? -(b + 1) / 2 : b / 2; if (id === 1) L.push(cur = []); cur.push([x * q, y * q]); } }
      const put = P => L.forEach(l => l.forEach((v, i) => i ? P.lineTo(v[0], v[1]) : P.moveTo(v[0], v[1])));
      const code = +A.ftCode;
      if (name === 'waterarea') put(T.water);
      else if (name === 'river') put(code === 5301 ? T.river : T.shore);
      else if (name === 'contour') put(+A.alti % 50 ? T.c1 : T.c5);
      else if (name === 'building') put(T.bld);
      else if (name === 'landforml') put(T.cliff);
      else if (name === 'coastline') put(T.coast);
      else if (name === 'boundary') put(T.border);
      else if (name === 'railway') put(T.rail);
      else if (name === 'road') { if (code < 2700 || code > 2799) continue; const w = Math.min(3, +A.rnkWidth || 0); put(T.rd[w]); if (z === 14) L.forEach(l => T.lines.push({ l, fast: +A.motorway === 1 })); }
      else if (name === 'symbol' && L[0]) T.sym.push({ c: code, x: L[0][0][0], y: L[0][0][1] });
      else if (name === 'label' && L[0] && A.knj) T.lab.push({ s: String(A.knj).replace(/[(（][^)）]*$/, ''), g: +A.annoCtg || 0, x: L[0][0][0], y: L[0][0][1] });
    }
  });
  return T;
}

/* ---------- タイルを取りに行く（同時 4 本まで・同じ物は 1 回だけ） ---------- */
var JP = new Set(['28/11', '29/11', '27/12', '28/12', '26/13', '27/13', '28/13', '29/13', '26/14', '27/14', '28/14', '29/14']);   // ズーム 5 で日本が入るタイル
var tiles = new Map(), waiting = [], flying = 0;
function tile(z, x, y) {
  const k = z + '/' + x + '/' + y; let t = tiles.get(k);
  if (t) { tiles.delete(k); tiles.set(k, t); return t; }
  const size = 4096 * 2 ** (14 - z);
  t = { z, x, y, size, x0: x * size, y0: y * size, d: null, st: 'wait' };
  t.p = new Promise(ok => { t.ok = ok; });
  tiles.set(k, t);
  if (z >= 5 && !JP.has((x >> z - 5) + '/' + (y >> z - 5))) { t.st = 'none'; t.ok(t); return t; }   // 地図が無い所は聞きに行かない
  waiting.push(t); pump();
  if (tiles.size > 140) for (const [q, o] of tiles) { if (tiles.size <= 110) break; if (o.st !== 'wait' && !o.keep) tiles.delete(q); }
  return t;
}
var want = q => { const t = tile(...q); t.look = 0; return t.p; };   // 道をつなぐ・絵を描くのに要るタイル（途中で取りやめない）
function pump() {
  while (flying < 4 && waiting.length) {
    const t = waiting.shift(); flying++;
    fetch(`${TILE}${t.z}/${t.x}/${t.y}.pbf`, { credentials: 'omit', referrerPolicy: 'no-referrer' }).then(async r => {
      if (r.status === 404) { t.st = 'none'; return; }       // 海の上や日本の外
      if (!r.ok) throw new Error(r.status);
      const b = new Uint8Array(await r.arrayBuffer());
      if (b.length) { t.d = readTile(b, t.z); t.st = 'ok'; } else t.st = 'none';
    }).catch(() => { t.st = 'bad'; tiles.delete(t.z + '/' + t.x + '/' + t.y); }).finally(() => { flying--; t.ok(t); pump(); });
  }
}
function boxTiles(x0, y0, x1, y1, z) {
  const s = 4096 * 2 ** (14 - z), n = 2 ** z, o = [];
  for (let y = Math.max(0, Math.floor(y0 / s)); y <= Math.min(n - 1, Math.floor(y1 / s)); y++) for (let x = Math.max(0, Math.floor(x0 / s)); x <= Math.min(n - 1, Math.floor(x1 / s)); x++) o.push([z, x, y]);
  return o;
}

/* ---------- 道に沿ってつなぐ（端末の中だけで計算する） ---------- */
var G = { x: [], y: [], adj: [], grid: new Map(), seg: new Map(), done: new Set() };
var CELL = 256;
function node(x, y) {
  const gx = Math.round(x / 3), gy = Math.round(y / 3);
  for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) { const n = G.grid.get((gx + i) * 67108864 + gy + j); if (n !== undefined && Math.hypot(G.x[n] - x, G.y[n] - y) < 3) return n; }
  const n = G.x.push(x) - 1; G.y.push(y); G.adj.push([]); G.grid.set(gx * 67108864 + gy, n); return n;
}
function learn(t) {                                   // タイルの道を、つながりの表に足す
  const k = t.x + '/' + t.y; if (G.done.has(k) || !t.d) return; G.done.add(k);
  for (const { l, fast } of t.d.lines) for (let i = 1; i < l.length; i++) {
    let a = l[i - 1], b = l[i], s = 0, e = 1;          // タイルの縁で切る（となりのタイルと縁の点でつながる）
    for (const d of [0, 1]) { const u = a[d], v = b[d] - a[d]; if (v === 0) { if (u < 0 || u > 4096) e = -1; } else { const p = -u / v, q = (4096 - u) / v; s = Math.max(s, Math.min(p, q)); e = Math.min(e, Math.max(p, q)); } }
    if (e <= s) continue;
    const at = r => node(t.x0 + a[0] + (b[0] - a[0]) * r, t.y0 + a[1] + (b[1] - a[1]) * r), m = at(s), n = at(e); if (m === n) continue;
    const len = Math.hypot(G.x[m] - G.x[n], G.y[m] - G.y[n]);
    G.adj[m].push([n, len, fast]); G.adj[n].push([m, len, fast]);
    const S = [m, n, fast], ax = G.x[m], ay = G.y[m], bx = G.x[n], by = G.y[n], c = Math.ceil(len / CELL * 2) + 1, seen = new Set();
    for (let j = 0; j <= c; j++) { const q = Math.floor((ax + (bx - ax) * j / c) / CELL) * 1048576 + Math.floor((ay + (by - ay) * j / c) / CELL); if (seen.has(q)) continue; seen.add(q); const g = G.seg.get(q); g ? g.push(S) : G.seg.set(q, [S]); }
  }
  /* 線の端が別の道の途中に当たる所と、12 m 以内で切れている所をつなぐ（地図の線は交差点で点を共有していない事がある） */
  for (const { l } of t.d.lines) for (const [p, q] of [[l[0], l[1]], [l[l.length - 1], l[l.length - 2]]]) {
    if (!q || p[0] < 0 || p[1] < 0 || p[0] > 4096 || p[1] > 4096) continue;
    const n = node(t.x0 + p[0], t.y0 + p[1]); if (G.adj[n].length > 1) continue;
    const own = new Set([n]), st = [[n, 0]]; while (st.length) { const [a, far] = st.pop(); for (const [b, len] of G.adj[a]) if (!own.has(b) && far + len < 80) { own.add(b); st.push([b, far + len]); } }   // 自分の続きの道にはつながない
    const at = [G.x[n], G.y[n]], s = nearRoad(at, 24, own); if (!s) continue;
    const m = node(s.p[0], s.p[1]), d = hyp(at, s.p), tie = (a, b, w, v) => { if (a !== b) { G.adj[a].push([b, w * v, false]); G.adj[b].push([a, w * v, false]); } };
    tie(n, m, d, d > 6 ? 3 : 1); tie(m, s.a, hyp(s.p, [G.x[s.a], G.y[s.a]]), 1); tie(m, s.b, hyp(s.p, [G.x[s.b], G.y[s.b]]), 1);
  }
}
function nearRoad(p, max, skip) {                     // いちばん近い道の上の点
  const r = Math.ceil(max / CELL), cx = Math.floor(p[0] / CELL), cy = Math.floor(p[1] / CELL); let best = null, bd = max;
  for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) for (const s of G.seg.get((cx + i) * 1048576 + cy + j) || []) {
    if (skip && (s[2] || skip.has(s[0]) || skip.has(s[1]))) continue; const ax = G.x[s[0]], ay = G.y[s[0]], dx = G.x[s[1]] - ax, dy = G.y[s[1]] - ay, k = Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / (dx * dx + dy * dy))), q = [ax + dx * k, ay + dy * k], d = hyp(p, q) * (s[2] ? 2 : 1);
    if (d < bd) { bd = d; best = { a: s[0], b: s[1], p: q }; }
  }
  return best;
}
function nearRoads(p, max, k) {                       // 近い順に、24 U より離れた別々の道を k 本まで
  const r = Math.ceil(max / CELL), cx = Math.floor(p[0] / CELL), cy = Math.floor(p[1] / CELL), all = [], seen = new Set(), o = [];
  for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) for (const s of G.seg.get((cx + i) * 1048576 + cy + j) || []) { if (seen.has(s)) continue; seen.add(s); const a = [G.x[s[0]], G.y[s[0]]], dx = G.x[s[1]] - a[0], dy = G.y[s[1]] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy))), q = [a[0] + dx * t, a[1] + dy * t], d = hyp(p, q) * (s[2] ? 2 : 1); if (d < max) all.push([d, q]); }
  all.sort((a, b) => a[0] - b[0]); for (const [, q] of all) { if (o.length >= k) break; if (o.every(v => hyp(v, q) > 24)) o.push(q.map(Math.round)); } return o;
}
/* 押した所どうしをつなぐ。大きな遠回りか、道なしの時は、近くの別の道も試して短くつながる方を選ぶ。max は動かしてよい距離、free は始まりも動かしてよい時 */
async function join(a, b, max, free) {
  const first = await connect(a, b), far = o => o.l ? metres([o.l]) : Infinity, d = hyp(a, b) * mPerU(a[1]);
  if (!first.l || first.why !== 'none' && far(first) < d * 2 + 60) return first;
  let best = first, cost = first.why === 'none' ? Infinity : far(first);
  for (const p of [a, ...free ? nearRoads(a, max, 5) : []]) for (const q of [b, ...nearRoads(b, max, 5)]) { const o = await connect(p, q); if (!o.l || o.why === 'none') continue; const c = far(o) + (hyp(p, a) + hyp(q, b)) * mPerU(a[1]) * 2; if (c < cost * .7) { cost = c; best = o; } }
  return best;
}
function follow(A, B) {                              // A* 。つながらない時は null
  const xy = n => [G.x[n], G.y[n]];
  if ((A.a === B.a && A.b === B.b) || (A.a === B.b && A.b === B.a)) return [A.p, B.p];
  const dist = new Map(), from = new Map(), heap = [], end = new Map([[B.a, hyp(B.p, xy(B.a))], [B.b, hyp(B.p, xy(B.b))]]);
  const push = (f, n) => { let i = heap.push([f, n]) - 1; while (i) { const j = (i - 1) >> 1; if (heap[j][0] <= heap[i][0]) break; [heap[i], heap[j]] = [heap[j], heap[i]]; i = j; } };
  const pop = () => { const t = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let i = 0; for (;;) { let j = 2 * i + 1; if (j >= heap.length) break; if (j + 1 < heap.length && heap[j + 1][0] < heap[j][0]) j++; if (heap[i][0] <= heap[j][0]) break; [heap[i], heap[j]] = [heap[j], heap[i]]; i = j; } } return t; };
  const h = n => Math.hypot(G.x[n] - B.p[0], G.y[n] - B.p[1]);
  for (const n of [A.a, A.b]) { const d = hyp(A.p, xy(n)); if (!(dist.get(n) <= d)) { dist.set(n, d); push(d + h(n), n); } }
  let best = Infinity, last = -1; const shut = new Set();
  while (heap.length) {
    const [f, n] = pop(); if (f >= best) break; if (shut.has(n)) continue; shut.add(n); const d = dist.get(n);
    if (end.has(n) && d + end.get(n) < best) { best = d + end.get(n); last = n; }
    for (const [m, l, fast] of G.adj[n]) { const e = d + l * (fast ? 8 : 1); if (!(dist.get(m) <= e)) { dist.set(m, e); from.set(m, n); push(e + h(m), m); } }
  }
  if (last < 0) return null;
  const o = [B.p]; for (let n = last; n !== undefined; n = from.get(n)) o.push(xy(n)); o.push(A.p); return o.reverse();
}
/* 2 点の間をつなぐ。戻り値 { l: 点の列, why: '' | 'far' | 'none' | 'net' } */
async function connect(a, b) {
  const pad = Math.max(700, hyp(a, b) * .18), need = boxTiles(Math.min(a[0], b[0]) - pad, Math.min(a[1], b[1]) - pad, Math.max(a[0], b[0]) + pad, Math.max(a[1], b[1]) + pad, 14);
  if (need.length > 20) return { l: null, why: 'far' };
  const ts = await Promise.all(need.map(want)); ts.forEach(learn);
  if (ts.some(t => t.st === 'bad')) return { l: null, why: 'net' };
  const A = nearRoad(a, 400), B = nearRoad(b, 400), l = A && B && follow(A, B);
  return l && l.length > 1 ? { l: l.map(p => [Math.round(p[0]), Math.round(p[1])]), why: metres([l]) > hyp(a, b) * mPerU(a[1]) * 3.5 + 300 ? 'long' : '' } : { l: [a, b], why: 'none' };
}

/* ---------- 道（routes） ----------
   押して足した道 { k:'tap', a:[点], l:[点の列] }   読み込んだ道 { k:'gpx', n:名前, s:[点の列] } */
function linesOf(r) { if (r.k === 'gpx') return r.s; if (!r.l.length) return []; const o = [r.l[0][0]]; r.l.forEach(l => { for (let i = 1; i < l.length; i++) o.push(l[i]); }); return [o]; }
function metres(ls) { let m = 0; ls.forEach(l => { for (let i = 1; i < l.length; i++) m += hyp(l[i - 1], l[i]) * mPerU(l[i][1]); }); return m; }
function thin(l, tol) {                               // 形を変えずに点を減らす
  const a = [l[0]]; for (let i = 1; i < l.length; i++) if (hyp(a[a.length - 1], l[i]) >= tol || i === l.length - 1) a.push(l[i]);
  if (a.length < 3) return a; const keep = new Uint8Array(a.length); keep[0] = keep[a.length - 1] = 1; const st = [[0, a.length - 1]];
  while (st.length) { const [s, e] = st.pop(); let k = -1, m = tol; const dx = a[e][0] - a[s][0], dy = a[e][1] - a[s][1], q = dx * dx + dy * dy; for (let i = s + 1; i < e; i++) { const t = q ? Math.max(0, Math.min(1, ((a[i][0] - a[s][0]) * dx + (a[i][1] - a[s][1]) * dy) / q)) : 0, d = Math.hypot(a[i][0] - a[s][0] - dx * t, a[i][1] - a[s][1] - dy * t); if (d > m) { m = d; k = i; } } if (k > 0) { keep[k] = 1; st.push([s, k], [k, e]); } }
  return a.filter((_, i) => keep[i]);
}
function readGpx(text) {                              // 読めない時は []
  const x = new DOMParser().parseFromString(text, 'application/xml'); if (x.getElementsByTagName('parsererror').length) return [];
  const by = (e, n) => [...e.getElementsByTagNameNS('*', n)], o = [];
  const line = ps => { const l = []; for (const q of ps) { const la = parseFloat(q.getAttribute('lat')), lo = parseFloat(q.getAttribute('lon')); if (Math.abs(la) <= 85 && Math.abs(lo) <= 180) l.push([Math.round(lonX(lo)), Math.round(latY(la))]); } return l.length > 1 ? thin(l, 5) : l; };
  const add = (e, s) => { s = s.filter(l => l.length > 1); if (s.length && metres(s) > 1) { const n = [...e.children].find(c => c.localName === 'name'); o.push({ k: 'gpx', n: n ? n.textContent.trim().slice(0, 40) : '', s }); } };
  by(x, 'trk').forEach(t => add(t, by(t, 'trkseg').map(s => line(by(s, 'trkpt'))))); by(x, 'rte').forEach(r => add(r, [line(by(r, 'rtept'))]));
  return o;
}

/* ---------- 出発地と到着地のまわりを隠す ---------- */
var HIDE_M = 300, zoneMemo = [];                      // zoneMemo: { o: 実際の端, c: ずらした中心 }（端末の中だけ）。近い端は同じ円を使い、円のふちまで 100 m より近い端には新しい円を作る
function zonesOf(routes) {
  const use = new Set();
  for (const r of routes) { const ls = linesOf(r); if (!ls.length) continue; const z = ls[ls.length - 1]; for (const p of [ls[0][0], z[z.length - 1]]) { const m = mPerU(p[1]); let q = zoneMemo.find(q => hyp(q.o, p) * m < 150 && hyp(q.c, p) * m < 200); if (!q) { const rnd = crypto.getRandomValues(new Uint32Array(2)), a = rnd[0] / 4294967296 * 2 * Math.PI, d = (.25 + rnd[1] / 4294967296 * .3) * HIDE_M / m; q = { o: p, c: [p[0] + Math.cos(a) * d, p[1] + Math.sin(a) * d], r: HIDE_M / m }; zoneMemo.push(q); } use.add(q); } }
  return [...use];
}
function cut(ls, zones, inside) {                     // 隠す範囲の外（inside なら中）だけを返す
  const o = []; for (const l of ls) { let c = []; const put = p => { const h = zones.some(z => hyp(z.c, p) < z.r); if (h === !!inside) c.push(p); else { if (c.length > 1) o.push(c); c = []; } };
    put(l[0]); for (let i = 1; i < l.length; i++) { const a = l[i - 1], b = l[i], near = zones.some(z => { const d = hyp(a, b); return hyp(z.c, a) < z.r + d; }), n = near ? Math.min(4000, Math.max(1, Math.ceil(hyp(a, b) / 20))) : 1; for (let j = 1; j <= n; j++) put([a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n]); }
    if (c.length > 1) o.push(c); }
  return o;
}

/* ---------- 描く ---------- */
var C = { paper: '#ffffff', ink: '#17212b', sub: '#4d5a66', blue: '#0b5cab', red: '#d7321c', land: '#e1eccf', wood: '#c2daa5', water: '#a6d1e4', shore: '#6fb0cd', cont: '#c09a70', bld: '#ecb18a', edge: '#9aa69c', road: '#ffffff', rail: '#46524f', sym: '#6f9a5c' };
var GO = '"Hiragino Sans","Noto Sans JP","Yu Gothic",sans-serif';   // ページと画像で同じゴシック 1 種だけを使う
function trace(c, ls, V) { c.beginPath(); for (const l of ls) l.forEach((p, i) => { const x = (p[0] - V.x) * V.s + V.w / 2, y = (p[1] - V.y) * V.s + V.h / 2; i ? c.lineTo(x, y) : c.moveTo(x, y); }); }
/* V = { x, y: 中心, s: 1U の px, w, h }。u = 線の太さの倍率 */
function topo(c, ts, V, u, faint) {
  const sea = ts.filter(t => t.st === 'none'); ts = ts.filter(t => t.d); if (!ts.length) return;
  const wet = () => { for (const t of sea) c.fillRect((t.x0 - V.x) * V.s + V.w / 2 - .5, (t.y0 - V.y) * V.s + V.h / 2 - .5, t.size * V.s + 1, t.size * V.s + 1); };   // 地図が無いタイルは海
  const on =fn => { for (const t of ts) { const k = V.s * t.size / 4096; c.setTransform(k, 0, 0, k, (t.x0 - V.x) * V.s + V.w / 2, (t.y0 - V.y) * V.s + V.h / 2); fn(t.d, u / k, t); } c.setTransform(1, 0, 0, 1, 0, 0); };
  const st = (key, col, w) => { c.strokeStyle = col; on((d, q) => { c.lineWidth = w * q; c.stroke(d[key]); }); };
  c.lineCap = c.lineJoin = 'round'; const z = ts.length ? ts[0].z : 14, big = Math.min(1.6, Math.max(.55, V.s / u / .16));
  if (faint) {                                        // まだ通っていない所: 白地に薄い線だけ
    if (z < 9) { st('border', '#d3d9de', .8); st('coast', '#7d95a5', 1.1); st('shore', '#7d95a5', .9); } c.fillStyle = '#dfebf2'; if (z > 8) wet(); on(d => c.fill(d.water, 'evenodd')); st('river', '#cfe0ea', 1);
    [.8, 1, 1.6, 2.4].forEach((w, i) => { c.strokeStyle = i > 1 ? '#c1c9d0' : '#d1d8dd'; on((d, q) => { c.lineWidth = w * (z < 14 ? .8 : big) * q; c.stroke(d.rd[i]); }); }); st('rail', '#a8b2ba', 1.2); return;
  }
  c.fillStyle = C.land; c.fillRect(0, 0, V.w, V.h); c.fillStyle = C.water; wet();
  c.fillStyle = C.wood; on((d, q, t) => { if (t.z < 14) return; c.beginPath(); for (const s of d.sym) if (s.c > 6320 && s.c < 6326) { const r = 270 + (s.x * 7 + s.y * 3) % 130; c.moveTo(s.x + r, s.y); c.arc(s.x, s.y, r, 0, 7); } c.fill(); });
  const lo = z < 12 ? .5 : 1; st('c1', C.cont, .5 * lo); st('c5', C.cont, 1 * lo * lo);      // 長い道は線を細くする
  c.fillStyle = C.bld; on(d => c.fill(d.bld));
  st('river', C.water, 1.6); c.fillStyle = C.water; on(d => c.fill(d.water, 'evenodd')); st('shore', C.shore, .7);
  const W = [1.1, 2, 3.2, 4.6].map(w => w * (z < 14 ? .8 * lo : big));
  for (const i of [0, 1, 2, 3]) { c.strokeStyle = C.edge; on((d, q) => { c.lineWidth = (W[i] + lo * lo) * q; c.stroke(d.rd[i]); }); }
  for (const i of [0, 1, 2, 3]) { c.strokeStyle = i > 2 ? '#f6dfae' : C.road; on((d, q) => { c.lineWidth = W[i] * q; c.stroke(d.rd[i]); }); }
  if (z < 12) { st('rail', C.rail, .7); return; }
  st('rail', C.rail, 2.6); c.lineCap = 'butt'; c.strokeStyle = '#fff'; on((d, q) => { c.lineWidth = 1.4 * q; c.setLineDash([6 * q, 6 * q]); c.stroke(d.rail); c.setLineDash([]); }); c.lineCap = 'round';
}
/* 地図記号と地名。重なる物は置かない。ok(x, y) が false の所にも置かない */
function marks(c, ts, V, u, ok, few) {
  const used = [], free = (x, y, w, h) => { for (const r of used) if (Math.abs(r[0] - x) < (r[2] + w) / 2 && Math.abs(r[1] - y) < (r[3] + h) / 2) return false; used.push([x, y, w, h]); return true; };
  const at = (t, p) => [(t.x0 + p.x * t.size / 4096 - V.x) * V.s + V.w / 2, (t.y0 + p.y * t.size / 4096 - V.y) * V.s + V.h / 2], inT = p => p.x >= 0 && p.y >= 0 && p.x < 4096 && p.y < 4096;
  ts = ts.filter(t => t.d); c.lineCap = c.lineJoin = 'round'; c.textAlign = 'center'; c.textBaseline = 'middle';
  const said = new Set(); let n = 0;
  for (const t of ts) for (const l of t.d.lab) { if (!inT(l) || said.has(l.s) || l.s.length < 2 || l.s.length > 9 || l.s === '境内' || (few && n >= few)) continue; const f = 11 * u, w = l.s.length * f + 10 * u, o = at(t, l); let x, y;
    const hit = [[0, 0], [0, -1.5], [0, 1.5], [0, -2.6], [0, 2.6], [-.6, 0], [.6, 0]].some(q => { x = o[0] + (Math.abs(q[0]) ? q[0] * w : 0); y = o[1] + q[1] * f; if (!few && (q[0] || q[1])) return false; return x > w / 2 + 8 * u && y > f + 8 * u && x < V.w - w / 2 - 8 * u && y < V.h - f - 8 * u && [-.5, -.4, -.3, -.2, -.1, 0, .1, .2, .3, .4, .5].every(i => ok(x + w * i, y - f * .6) && ok(x + w * i, y) && ok(x + w * i, y + f * .6)) && free(x, y, w * (few ? 1.25 : 1.7), f * (few ? 2.6 : 4.4)); });
    if (!hit) continue; said.add(l.s); n++; c.font = `600 ${f}px ${GO}`; c.strokeStyle = few ? 'rgba(236,243,224,.92)' : 'rgba(255,255,255,.9)'; c.lineWidth = 3.4 * u; c.strokeText(l.s, x, y); c.fillStyle = few ? C.ink : C.sub; c.fillText(l.s, x, y); }
  if (!few) return;
  for (const pass of [0, 1]) for (const t of ts) { if (t.z < 14) continue; for (const s of t.d.sym) { if (!inT(s)) continue; const hall = s.c === 3231 || s.c === 3232, tree = s.c === 6321 || s.c === 6322, farm = s.c === 6311 || s.c === 6312; if (pass ? !(tree || farm) : !hall) continue; const [x, y] = at(t, s), g = (hall ? 10 : 6) * u; if (![-.8, .8].every(i => ok(x + g * i, y) && ok(x, y + g * i)) ||!free(x, y, g * 2.1, g * 2.1)) continue; const r = g / 2, P = new Path2D();
      if (s.c === 3231) { P.moveTo(x - r, y - r); P.lineTo(x + r, y - r); P.moveTo(x - r * .75, y - r * .35); P.lineTo(x + r * .75, y - r * .35); P.moveTo(x - r * .5, y - r); P.lineTo(x - r * .5, y + r); P.moveTo(x + r * .5, y - r); P.lineTo(x + r * .5, y + r); }
      else if (s.c === 3232) { const e = r * .95; P.moveTo(x, y - e); P.lineTo(x, y + e); P.moveTo(x - e, y); P.lineTo(x + e, y); P.moveTo(x, y - e); P.lineTo(x - e, y - e); P.moveTo(x + e, y); P.lineTo(x + e, y - e); P.moveTo(x, y + e); P.lineTo(x + e, y + e); P.moveTo(x - e, y); P.lineTo(x - e, y + e); }
      else if (s.c === 6321) { P.arc(x, y - r * .2, r * .7, 0, 7); P.moveTo(x - r * .5, y + r); P.lineTo(x + r * .5, y + r); }
      else if (s.c === 6322) { P.moveTo(x - r * .6, y + r * .4); P.lineTo(x, y - r); P.lineTo(x + r * .6, y + r * .4); P.moveTo(x - r * .5, y + r); P.lineTo(x + r * .5, y + r); }
      else if (s.c === 6311) { P.moveTo(x - r * .35, y - r * .6); P.lineTo(x - r * .35, y + r * .6); P.moveTo(x + r * .35, y - r * .6); P.lineTo(x + r * .35, y + r * .6); }
      else { P.moveTo(x - r * .6, y - r * .5); P.lineTo(x, y + r * .6); P.lineTo(x + r * .6, y - r * .5); }
      if (hall) { c.strokeStyle = C.land; c.lineWidth = 4 * u; c.stroke(P); } c.strokeStyle = hall ? C.ink : C.sym; c.lineWidth = (hall ? 1.2 : .8) * u; c.stroke(P); } }
}
var spare = {};
function sheet(k, w, h) { const v = spare[k] || (spare[k] = document.createElement('canvas')); if (v.width !== w || v.height !== h) { v.width = w; v.height = h; } const c = v.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, w, h); return c; }
/* 通った道のまわりだけに地形図を刷る。R = 片側の幅（U） */
function print(c, ts, ls, V, u, R, few) {
  if (!ls.length) return; const a = sheet('ink', V.w, V.h), m = sheet('mask', V.w, V.h);
  topo(a, ts, V, u); m.lineCap = m.lineJoin = 'round'; m.strokeStyle = '#000';
  trace(m, ls, V); m.globalAlpha = .4; m.lineWidth = R * 2.5 * V.s; m.stroke(); m.globalAlpha = 1; m.lineWidth = R * 2 * V.s; m.stroke();
  if (few) {                                          // 記号と地名は、刷る範囲の中で、赤い線に重ならない所だけ
    const n = sheet('near', V.w, V.h); n.drawImage(m.canvas, 0, 0); n.globalCompositeOperation = 'destination-out'; n.lineCap = n.lineJoin = 'round'; trace(n, ls, V); n.lineWidth = 9 * u; n.stroke();
    const px = n.getImageData(0, 0, V.w, V.h).data; marks(a, ts, V, u, (x, y) => px[((y | 0) * V.w + (x | 0)) * 4 + 3] > 250, few);
  }
  a.globalCompositeOperation = 'destination-in'; a.drawImage(m.canvas, 0, 0); c.drawImage(a.canvas, 0, 0);
}
function routeLine(c, ls, V, w, halo) { c.lineCap = c.lineJoin = 'round'; trace(c, ls, V); c.strokeStyle = '#fff'; c.lineWidth = w + halo; c.stroke(); c.strokeStyle = C.red; c.lineWidth = w; c.stroke(); }
function bounds(ls) { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const l of ls) for (const [x, y] of l) { if (x < a) a = x; if (x > c) c = x; if (y < b) b = y; if (y > d) d = y; } return [a, b, c, d]; }
function bandOf(ls) { const b = bounds(ls), m = mPerU((b[1] + b[3]) / 2), e = Math.max(b[2] - b[0], (b[3] - b[1]) * .85) * m; return Math.max(170, Math.min(e * .062, 40000)) / m; }
function alongTiles(ls, R, z) { const s = 4096 * 2 ** (14 - z), o = new Map(), q = R * 1.25; for (const l of ls) for (let i = 0; i < l.length; i++) { const a = l[Math.max(0, i - 1)], b = l[i], n = Math.max(1, Math.ceil(hyp(a, b) / (s / 2))); for (let j = 1; j <= n; j++) { const x = a[0] + (b[0] - a[0]) * j / n, y = a[1] + (b[1] - a[1]) * j / n; for (const t of boxTiles(x - q, y - q, x + q, y + q, z)) o.set(t.join('/'), t); } if (o.size > 400) return [...o.values()]; } return [...o.values()]; }

/* ---------- 1 枚の画像（1080 × 1440） ---------- */
var PW = 1080, PH = 1440, MAP = { x: 30, y: 30, w: 1020, h: 1190 };
function planPicture(ls) {
  if (!ls.length) return null; const b = bounds(ls), R = bandOf(ls), g = R * 1.35, s = Math.min(MAP.w / (b[2] - b[0] + g * 2), MAP.h / (b[3] - b[1] + g * 2));
  let z = 14, need; for (; z >= 5; z--) { need = alongTiles(ls, R, z); if (need.length <= MAX_TILES && s * 4096 * 2 ** (14 - z) > 150) break; }   // 細かすぎて線が詰まるズームも使わない
  return { ls, R, need, V: { x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2, s, w: MAP.w, h: MAP.h } };
}
function kmText(m) { return m < 99950 ? (m / 1000).toFixed(1) : String(Math.round(m / 1000)); }
function drawPicture(c, P, ts, title, m) {
  const u = 2.2, L = 48, B = PW - 48; c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.fillStyle = C.paper; c.fillRect(0, 0, PW, PH);
  if (P) { c.save(); c.beginPath(); c.rect(MAP.x, MAP.y, MAP.w, MAP.h); c.clip(); const l = sheet('map', MAP.w, MAP.h); print(l, ts, P.ls, P.V, u, P.R, 14); routeLine(l, P.ls, P.V, 8, 5); c.drawImage(l.canvas, MAP.x, MAP.y); c.restore(); }
  c.textBaseline = 'alphabetic'; c.fillStyle = C.ink; c.textAlign = 'right'; c.font = `600 34px ${GO}`; c.fillText('km', B, 1322);
  const km = kmText(m); c.font = `700 76px ${GO}`; c.fillText(km, B - 62, 1322); const kw = c.measureText(km).width;
  c.textAlign = 'left'; let f = 64; do c.font = `700 ${f}px ${GO}`; while (c.measureText(title).width > B - L - 100 - kw && (f -= 2) > 26); c.fillText(title, L, 1322);
  if (P) { const mpp = mPerU(P.V.y) / P.V.s, want = 230 * mpp, e = 10 ** Math.floor(Math.log10(want)), d = [5, 2, 1].map(q => q * e).find(q => q <= want), w = d / mpp, y = 1392; c.strokeStyle = C.ink; c.lineWidth = 3; c.lineCap = 'butt'; c.lineJoin = 'miter'; c.beginPath(); c.moveTo(L + 1.5, y - 12); c.lineTo(L + 1.5, y); c.lineTo(L + w - 1.5, y); c.lineTo(L + w - 1.5, y - 12); c.stroke(); c.font = `500 21px ${GO}`; c.fillText(d >= 1000 ? d / 1000 + ' km' : d + ' m', L + w + 14, y + 2); }
  c.textAlign = 'right'; c.fillStyle = C.ink; c.font = `700 22px ${GO}`; c.fillText(NAME, B, 1368); c.fillStyle = C.sub; c.font = `500 18px ${GO}`; c.fillText('地図: ' + CREDIT, B, 1396);
}
async function makePicture(canvas, ls, title, m, step) {  // 戻り値: 読めなかったタイルの数など
  const P = planPicture(ls), c = canvas.getContext('2d'); if (!P) { drawPicture(c, null, [], title, m); return { bad: 0, empty: 0, n: 0, P }; }
  let n = 0; const ts = await Promise.all(P.need.map(q => { const p = want(q); p.then(() => step && step(++n, P.need.length)); return p; }));
  if (step && step(n, P.need.length) === false) return null; drawPicture(c, P, ts, title, m);
  return { bad: ts.filter(t => t.st === 'bad').length, empty: ts.filter(t => t.st === 'none').length, n: ts.length, P, ts };
}
