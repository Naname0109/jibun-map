/* 画面の操作。地図の計算と画像は core.js、最初の画面の動きは front.js */
'use strict';
var $ = id => document.getElementById(id);
var TAP = matchMedia('(pointer:coarse)').matches ? 'タップ' : 'クリック';
document.querySelectorAll('.tap').forEach(e => { e.textContent = TAP; });
var KEEP = 'michi-v1', TIP = 'michi-tip', routes = [], past = [], live = -1, busy = 0, title = '';   // live = 今つなげているコースの番号（-1 は次に押すと新しいコース）
var view = { x: lonX(137.5), y: latY(37.2), s: 0 }, W = 0, H = 0, DPR = 1, pinned = null;

/* ---------- 端末の中に残す ---------- */
function save() { try { localStorage.setItem(KEEP, JSON.stringify({ routes, title, hide: $('hide').checked, zones: zoneMemo.slice(-60), view: W ? view : null })); } catch (e) { /* いっぱいの時は残さない */ } }
function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEEP)); if (!d) return;
    const pts = l => Array.isArray(l) && l.length > 0 && l.every(p => isFinite(p[0]) && isFinite(p[1]));
    if (!Array.isArray(d.routes) || !d.routes.every(r => r.k === 'gpx' ? r.s.every(pts) : r.k === 'tap' && pts(r.a) && r.l.length === r.a.length - 1 && r.l.every(pts))) throw 0;
    routes = d.routes; title = String(d.title || ''); $('hide').checked = d.hide !== false; zoneMemo = d.zones || []; if (d.view && d.view.s > 0) view = d.view;
  } catch (e) { try { localStorage.removeItem(KEEP); } catch (_) { } routes = []; }
}
var all = () => routes.flatMap(linesOf);

/* ---------- 最初の画面と、できた画像 ---------- */
var job = 0, NOTE = $('newNote').textContent;
async function showPicture() {
  const ls = all(), mine = ls.length > 0, me = ++job;
  $('front').hidden = mine; $('mine').hidden = !mine; if (!mine) return;
  $('newNote').textContent = NOTE; $('newNote').classList.remove('warn');
  $('title').value = title; const hide = $('hide').checked, seen = hide ? cut(ls, zonesOf(routes)) : ls;
  $('hideNote').textContent = hide ? '両端をおよそ100〜500 m、線から消します。おおまかな地区は分かります。' : '自宅から出発したコースだと、自宅の場所が分かります。';
  $('bSave').disabled = true; $('bRetry').hidden = $('mineNote').hidden = true;
  let r; try { r = await makePicture($('pic'), seen, title || '歩いた道', metres(ls), (n, m) => { if (me !== job) return false; $('cap').textContent = n < m ? `地図を読み込んでいます（${n}/${m}）` : '画像を作っています'; }); } catch (e) { console.error(e); r = { bad: 1, n: 1 }; }
  if (me !== job || !r) return;
  $('cap').textContent = routes.length > 1 ? `コース${routes.length}本（合計 ${kmText(metres(ls))} km）` : `コースの長さ ${kmText(metres(ls))} km`;
  const say = !seen.length ? 'コースが短いため、全部隠れてしまいました。コースを延ばすか、「スタートとゴールの周辺を隠す」をオフにしてください。' : r.bad ? `地図の一部を読み込めませんでした（${r.n}枚中${r.bad}枚）。` : r.empty === r.n ? 'この場所の地図データがないため、線だけの画像になります。' : '';
  $('mineNote').textContent = say; $('mineNote').hidden = !say; $('bRetry').hidden = !r.bad; $('bSave').disabled = !seen.length;
}
function redrawTitle() { clearTimeout(redrawTitle.t); redrawTitle.t = setTimeout(() => { save(); showPicture(); }, 250); }
$('title').oninput = () => { title = $('title').value.trim(); redrawTitle(); };
$('title').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) $('title').blur(); };
$('hide').onchange = () => { save(); showPicture(); };
$('bRetry').onclick = () => showPicture();
$('bSave').onclick = () => $('pic').toBlob(async b => {
  const f = new File([b], (title || '歩いた道').replace(/[\\/:*?"<>|]/g, ' ') + '.png', { type: 'image/png' });
  if (matchMedia('(pointer:coarse)').matches && navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f] }); tally('save'); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 9000); tally('save');
  $('bSave').textContent = '保存しました'; setTimeout(() => { $('bSave').textContent = '画像を保存'; }, 1800);
}, 'image/png');
$('bForget').onclick = () => { routes = []; past = []; live = -1; title = ''; zoneMemo = []; try { localStorage.removeItem(KEEP); } catch (e) { } $('bForget').textContent = '削除しました'; setTimeout(() => { $('bForget').textContent = '保存中のコースを削除'; }, 1800); showPicture(); };

/* ---------- GPX ---------- */
var fileFrom = 'page';
function pickFile(from) { fileFrom = from; $('file').value = ''; $('file').click(); }
$('bGpx').onclick = () => pickFile('page'); $('tGpx').onclick = () => pickFile('ed');
$('file').onchange = async () => {
  const fs = [...$('file').files]; if (!fs.length) return; const tell = fileFrom === 'ed' ? say : s => { $('newNote').textContent = s; $('newNote').classList.add('warn'); };
  const got = [], ng = []; tell('GPXファイルを読み込んでいます'); await new Promise(r => setTimeout(r, 30));
  for (const f of fs) { let r = []; try { if (f.size <= 60e6) r = readGpx(await f.text()); } catch (e) { r = []; } r.length ? got.push(...r) : ng.push(f.size > 60e6 ? `${f.name}（60 MBを超えています）` : f.name); }
  if (got.length) { remember(); routes = [...routes, ...got]; live = -1; if (!title && got[0].n) title = got[0].n.slice(0, 24); save(); tally('gpx'); }
  const bad = ng.length ? `${ng.slice(0, 3).join('、')}${ng.length > 3 ? `など${ng.length}件` : ''}を読み込めませんでした。` : '';
  if (!got.length) { tell(bad + 'GPXファイルを選んでください。'); return; }
  if (fileFrom === 'ed') { fitAll(); refresh(); say(`コースを${got.length}本追加しました。${bad}`); }
  else { await showPicture(); if (bad) { $('mineNote').textContent = bad + $('mineNote').textContent; $('mineNote').hidden = false; } }
};

/* ---------- 地図でコースを作る画面 ---------- */
var base = $('base'), over = $('over');
function say(t) { $('say').textContent = t; }
function hint() { const r = routes[live]; say(zoomOf() < 12.8 ? '都道府県を選ぶか地図を拡大して、歩いた場所を表示してください。' : !r ? `スタート地点を${TAP}してください。` : r.a.length < 2 ? `次に通った場所を${TAP}してください。道に沿って線がつながります。` : `続けて${TAP}すると線が延びます。点はドラッグで動かせます。`); }
function tip(on) { $('tip').hidden = !on; if (!on) try { localStorage.setItem(TIP, '1'); } catch (e) { } }   // 使い方の案内は最初の 1 回だけ
$('tipOk').onclick = () => { tip(false); over.focus({ preventScroll: true }); };
var zoomOf = () => 14 + Math.log2(view.s * 8);
var sOf = z => 2 ** (z - 14) / 8;
function remember() { past.push({ routes, live }); if (past.length > 60) past.shift(); }
function openEd() { $('ed').hidden = false; document.body.classList.add('lock'); $('page').inert = true; let seen = null; try { seen = localStorage.getItem(TIP); } catch (e) { } $('tip').hidden = !!seen; size(); if (routes.length) fitAll(); else if (!view.s) { view.s = Math.min(W / (lonX(146) - lonX(129)), H / (latY(31) - latY(45.6))); } refresh(); hint(); over.focus({ preventScroll: true }); if (location.hash !== '#map') history.pushState(null, '', '#map'); }
function closeEd() { $('ed').hidden = true; document.body.classList.remove('lock'); $('page').inert = false; pinned = null; save(); showPicture(); scrollTo(0, 0); }
$('bStart').onclick = openEd; $('bFix').onclick = openEd;
$('bDone').onclick = () => { if (location.hash === '#map') history.back(); else closeEd(); };
$('bBack').onclick = () => $('bDone').onclick();
addEventListener('popstate', () => { if (location.hash !== '#map' && !$('ed').hidden) closeEd(); else if (location.hash === '#map' && $('ed').hidden) openEd(); });
function size() { const r = $('stage').getBoundingClientRect(); W = Math.round(r.width); H = Math.round(r.height); DPR = Math.min(2, devicePixelRatio || 1); for (const c of [base, over]) { c.width = W * DPR; c.height = H * DPR; c.style.width = W + 'px'; c.style.height = H + 'px'; } }
new ResizeObserver(() => { if (!$('ed').hidden) { size(); paint(); } }).observe($('stage'));
function fitAll() { const ls = all(); if (!ls.length) return; const b = bounds(ls); view.x = (b[0] + b[2]) / 2; view.y = (b[1] + b[3]) / 2; view.s = Math.min(sOf(16), (W - 70) / (b[2] - b[0] + 1), (H - 130) / (b[3] - b[1] + 1)); }
function refresh() {
  $('km').textContent = kmText(metres(all())); const n = routes.length; $('tUndo').disabled = !past.length || busy > 0; $('tClear').disabled = !n; $('bDone').disabled = !all().length || busy > 0;
  $('tNew').disabled = live < 0; $('pin').hidden = !pinned; if (pinned) { const r = routes[pinned.r], tap = r.k === 'tap'; $('pDel').hidden = !tap; $('pLoop').hidden = !(tap && live === pinned.r && r.a.length > 2 && pinned.i < r.a.length - 1); }
  paint();
}

/* 下の地図は止まってから描き直し、動かしている間は前の絵をずらして見せる */
var drawn = null, later = 0, raf = 0;
function paint() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (drawn) { const k = view.s / drawn.s; base.style.transform = `translate(${W / 2 - drawn.w / 2 * k + (drawn.x - view.x) * view.s}px,${H / 2 - drawn.h / 2 * k + (drawn.y - view.y) * view.s}px) scale(${k})`; } overlay(); }); clearTimeout(later); later = setTimeout(baseMap, 70); }
function wanted() { const z = Math.max(5, Math.min(14, Math.floor(zoomOf() + .45))), w = W / 2 / view.s, h = H / 2 / view.s; return boxTiles(view.x - w, view.y - h, view.x + w, view.y + h, z); }
function baseMap() {
  if ($('ed').hidden || !W) return; const now = new Set(), need = wanted(), V = { x: view.x, y: view.y, s: view.s * DPR, w: base.width, h: base.height }, c = base.getContext('2d');
  for (let i = waiting.length - 1; i >= 0; i--) if (waiting[i].look && !need.some(q => q.join('/') === `${waiting[i].z}/${waiting[i].x}/${waiting[i].y}`)) { const t = waiting.splice(i, 1)[0]; tiles.delete(`${t.z}/${t.x}/${t.y}`); t.st = 'bad'; t.ok(t); }   // もう見ていない所は取りに行かない
  const ts = need.map(q => { const had = tiles.has(q.join('/')), t = tile(...q); if (!had) t.look = 1; now.add(t); if (t.st === 'wait' && !t.eye) { t.eye = 1; t.p.then(() => { t.eye = 0; if (t.st !== 'bad') { clearTimeout(later); later = setTimeout(baseMap, 40); } else if (t.look && !waiting.length) netNote(); }); } return t; });
  c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#fff'; c.fillRect(0, 0, V.w, V.h); topo(c, ts, V, DPR, true);
  const ls = all(); if (ls.length) print(c, ts, ls, V, DPR, bandOf(ls)); const near = new Set(), g = 8 * DPR; ls.forEach(l => { for (let i = 1; i < l.length; i++) { const a = toS(l[i - 1]), b = toS(l[i]); if (Math.max(a[0], b[0]) < 0 || Math.min(a[0], b[0]) > W || Math.max(a[1], b[1]) < 0 || Math.min(a[1], b[1]) > H) continue; const n = Math.min(3000, Math.ceil(hyp(a, b) / 4) + 1); for (let j = 0; j <= n; j++) near.add(Math.floor((a[0] + (b[0] - a[0]) * j / n) / 8) * 9999 + Math.floor((a[1] + (b[1] - a[1]) * j / n) / 8)); } });
  marks(c, ts, V, DPR * 1.1, (x, y) => !near.has(Math.floor(x / g) * 9999 + Math.floor(y / g)), 0);   // 地名はコースの線に重ねない
  drawn = { x: view.x, y: view.y, s: view.s, w: W, h: H }; base.style.transform = 'none'; overlay();
}
function netNote() { if (wanted().some(q => !tiles.has(q.join('/')))) say('地図を読み込めませんでした。通信状況を確認してから、地図を少し動かしてください。'); }
var toS = p => [(p[0] - view.x) * view.s + W / 2, (p[1] - view.y) * view.s + H / 2], toU = p => [(p[0] - W / 2) / view.s + view.x, (p[1] - H / 2) / view.s + view.y];
function overlay() {
  const c = over.getContext('2d'), V = { x: view.x, y: view.y, s: view.s, w: W, h: H }; c.setTransform(DPR, 0, 0, DPR, 0, 0); c.clearRect(0, 0, W, H); const ls = all();
  if (ls.length) { routeLine(c, ls, V, 4.5, 3); if ($('hide').checked) { trace(c, cut(ls, zonesOf(routes), true), V); c.strokeStyle = '#fff'; c.lineWidth = 2.2; c.lineCap = 'butt'; c.setLineDash([3, 5]); c.stroke(); c.setLineDash([]); } }
  routes.forEach((r, n) => pinsOf(r).forEach((p, i, a) => { const q = toS(p), end = n === live && i === a.length - 1, on = pinned && pinned.r === n && pinned.i === i; c.beginPath(); c.arc(q[0], q[1], end || on ? 8 : 5, 0, 7); c.fillStyle = on ? C.ink : end ? C.blue : '#fff'; c.fill(); c.lineWidth = 2; c.strokeStyle = end && !on ? '#fff' : C.ink; c.stroke(); }));
  if (ghost) { const q = toS(ghost); c.beginPath(); c.arc(q[0], q[1], 13, 0, 7); c.lineWidth = 2; c.strokeStyle = C.blue; c.stroke(); }
}
function pinsOf(r) { if (r.k === 'tap') return r.a; const z = r.s[r.s.length - 1]; return [r.s[0][0], z[z.length - 1]]; }

/* 押した所を足す。計算は 1 つずつ順に行う */
var line = Promise.resolve(), ghost = null;
function queue(fn) { busy++; refresh(); line = line.then(fn).catch(e => { console.error(e); say(`線をつなげませんでした。もう一度${TAP}してください。`); }).finally(() => { busy--; ghost = null; refresh(); }); return line; }
var WHY = { long: `遠回りになりました。違う場合は「元に戻す」を選んで、間隔を短くして${TAP}してください。`, far: `前の点から離れすぎています。途中の場所を先に${TAP}してください。`, net: `地図を読み込めませんでした。通信状況を確認して、もう一度${TAP}してください。`, none: '地図に道が見つからないため、直線でつなぎました。' };
async function snap(p) { const ts = await Promise.all(boxTiles(p[0] - 300, p[1] - 300, p[0] + 300, p[1] + 300, 14).map(want)); ts.forEach(learn); if (ts.some(t => t.st === 'bad')) return null; const n = nearRoad(p, Math.min(400, 34 / view.s)); return (n ? n.p : p).map(Math.round); }
function addPoint(p) {
  if (!$('tip').hidden) tip(false);
  if (zoomOf() < 12.8) { glide({ x: p[0], y: p[1], s: sOf(14.6) }); say(`地図を拡大しました。スタート地点を${TAP}してください。`); return; }
  ghost = p; say('線をつないでいます');
  return queue(async () => {
    const q = await snap(p); if (!q) { say(WHY.net); return; } const r = routes[live];
    if (!r) { remember(); routes = [...routes, { k: 'tap', a: [q], l: [] }]; live = routes.length - 1; save(); hint(); return; }
    const o = await join(r.a[r.a.length - 1], q, Math.min(250, 34 / view.s), r.a.length === 1); if (!o.l) { say(WHY[o.why]); return; }
    remember(); routes = routes.map(v => v === r ? { k: 'tap', a: [...r.a.slice(0, -1), o.l[0], o.l[o.l.length - 1]], l: [...r.l, o.l] } : v); save(); tally('road'); o.why ? say(WHY[o.why]) : hint();
  });
}
function movePoint(n, i, p) {                         // 点を引いて動かす・p が null なら消す
  return queue(async () => {
    const r = routes[n]; if (!r) return; say('線をつなぎ直しています'); const a = r.a.slice(), l = r.l.slice(); let why = '';
    if (p) { const q = await snap(p); if (!q) { say(WHY.net); return; } a[i] = q; for (const j of [i - 1, i]) if (j >= 0 && j < a.length - 1) { const o = await connect(a[j], a[j + 1]); if (!o.l) { say(WHY[o.why]); return; } l[j] = o.l; why = why || o.why; } }
    else if (a.length === 1) { remember(); routes = routes.filter(v => v !== r); live = -1; save(); hint(); return; }
    else if (i === 0) { a.shift(); l.shift(); } else if (i === a.length - 1) { a.pop(); l.pop(); }
    else { const o = await connect(a[i - 1], a[i + 1]); if (!o.l) { say(WHY[o.why]); return; } a.splice(i, 1); l.splice(i - 1, 2, o.l); why = o.why; }
    remember(); routes = routes.map(v => v === r ? { k: 'tap', a, l } : v); save(); why ? say(WHY[why]) : hint();
  });
}
$('tUndo').onclick = () => { const b = past.pop(); if (!b) return; routes = b.routes; live = b.live; pinned = null; save(); refresh(); hint(); };
$('tNew').onclick = () => { live = -1; pinned = null; refresh(); say(`次のコースのスタート地点を${TAP}してください。`); };
$('tClear').onclick = () => { if (!routes.length) return; remember(); routes = []; live = -1; pinned = null; save(); refresh(); say('すべて消しました。「元に戻す」で戻せます。'); };
$('pX').onclick = () => { pinned = null; refresh(); };
$('pDel').onclick = () => { const p = pinned; pinned = null; movePoint(p.r, p.i, null); };
$('pRoute').onclick = () => { const p = pinned; pinned = null; remember(); routes = routes.filter((_, i) => i !== p.r); live = live === p.r ? -1 : live > p.r ? live - 1 : live; save(); refresh(); hint(); };
$('pLoop').onclick = () => { const p = routes[pinned.r].a[pinned.i]; pinned = null; addPoint(p); };

/* 指・マウス・キー */
function glide(to) { const a = { ...view }, t0 = performance.now(), ms = matchMedia('(prefers-reduced-motion:reduce)').matches ? 1 : 420, lz = Math.log(to.s / a.s); clearTimeout(glide.t); cancelAnimationFrame(glide.f); const f = () => { const k = Math.min(1, (performance.now() - t0) / ms), e = 1 - (1 - k) ** 3; view.s = a.s * Math.exp(lz * e); const m = Math.abs(lz) < .01 ? e : (1 / a.s - 1 / view.s) / (1 / a.s - 1 / to.s); view.x = a.x + (to.x - a.x) * m; view.y = a.y + (to.y - a.y) * m; paint(); if (k < 1) glide.f = requestAnimationFrame(f); }; glide.f = requestAnimationFrame(f); }
function limit() { view.s = Math.max(sOf(4.6), Math.min(sOf(17.4), view.s)); view.x = Math.max(0, Math.min(WORLD, view.x)); view.y = Math.max(0, Math.min(WORLD, view.y)); }
function zoomAt(m, k) { cancelAnimationFrame(glide.f); const u = toU(m), was = zoomOf() < 12.8; view.s *= k; limit(); view.x = u[0] - (m[0] - W / 2) / view.s; view.y = u[1] - (m[1] - H / 2) / view.s; limit(); paint(); if (was !== zoomOf() < 12.8 && !busy) hint(); }
var touch = new Map(), moved = 0, held = null;
var loc = e => { const r = over.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
function pinAt(p, max) { let b = null, d = max; routes.forEach((r, n) => pinsOf(r).forEach((q, i) => { const e = hyp(toS(q), p); if (e <= d) { d = e; b = { r: n, i }; } })); return b; }
over.onpointerdown = e => { if (e.button) return; try { over.setPointerCapture(e.pointerId); } catch (_) { } cancelAnimationFrame(glide.f); const p = loc(e); touch.set(e.pointerId, p); if (touch.size === 1) { moved = 0; held = busy || zoomOf() < 12.8 ? null : pinAt(p, 22); if (held && routes[held.r].k !== 'tap') held = { ...held, fixed: 1 }; } else { moved = 99; held = null; ghost = null; } };
over.onpointermove = e => {
  const o = touch.get(e.pointerId); if (!o) return; const p = loc(e);
  if (touch.size === 2) { const a = [...touch.values()], d0 = hyp(a[0], a[1]), m0 = [(a[0][0] + a[1][0]) / 2, (a[0][1] + a[1][1]) / 2]; touch.set(e.pointerId, p); const b = [...touch.values()], m = [(b[0][0] + b[1][0]) / 2, (b[0][1] + b[1][1]) / 2]; view.x -= (m[0] - m0[0]) / view.s; view.y -= (m[1] - m0[1]) / view.s; zoomAt(m, hyp(b[0], b[1]) / (d0 || 1)); return; }
  moved += hyp(o, p); touch.set(e.pointerId, p); if (moved < 8) return;
  if (held && !held.fixed) { ghost = toU(p); overlay(); } else { view.x -= (p[0] - o[0]) / view.s; view.y -= (p[1] - o[1]) / view.s; limit(); paint(); }
};
over.onpointerup = over.onpointercancel = e => {
  const p = touch.get(e.pointerId); if (!p) return; touch.delete(e.pointerId); if (touch.size) return; const h = held; held = null; if (e.type === 'pointercancel') { ghost = null; overlay(); return; }
  if (moved < 8) { if (h) { pinned = h; refresh(); } else if (pinned) { pinned = null; refresh(); } else addPoint(toU(p)); } else if (h && !h.fixed && ghost) { pinned = null; movePoint(h.r, h.i, ghost); }
};
over.addEventListener('wheel', e => { e.preventDefault(); zoomAt(loc(e), Math.exp(-Math.max(-120, Math.min(120, e.deltaY)) * .003)); }, { passive: false });
$('zIn').onclick = () => glide({ x: view.x, y: view.y, s: Math.min(sOf(17.4), view.s * 2) }); $('zOut').onclick = () => glide({ x: view.x, y: view.y, s: Math.max(sOf(4.6), view.s / 2) });
over.onkeydown = e => { const d = { ArrowLeft: [-60, 0], ArrowRight: [60, 0], ArrowUp: [0, -60], ArrowDown: [0, 60] }[e.key]; if (d) { view.x += d[0] / view.s; view.y += d[1] / view.s; limit(); paint(); } else if (e.key === '+' || e.key === ';') zoomAt([W / 2, H / 2], 1.5); else if (e.key === '-') zoomAt([W / 2, H / 2], 1 / 1.5); else if (e.key === 'Enter') addPoint([view.x, view.y]); else return; e.preventDefault(); };
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('ed').hidden) { if (!$('tip').hidden) tip(false); else if (pinned) { pinned = null; refresh(); } else $('bBack').click(); } });

/* 都道府県を選ぶ（県庁のあたりへ。検索の言葉を外に送らない） */
var PREF = '北海道43.06,141.35 青森40.82,140.74 岩手39.70,141.15 宮城38.27,140.87 秋田39.72,140.10 山形38.24,140.36 福島37.75,140.47 茨城36.34,140.45 栃木36.57,139.88 群馬36.39,139.06 埼玉35.86,139.65 千葉35.60,140.12 東京35.69,139.70 神奈川35.45,139.64 新潟37.90,139.02 富山36.70,137.21 石川36.59,136.63 福井36.07,136.22 山梨35.66,138.57 長野36.65,138.18 岐阜35.42,136.76 静岡34.98,138.38 愛知35.18,136.91 三重34.73,136.51 滋賀35.00,135.87 京都35.02,135.76 大阪34.69,135.51 兵庫34.69,135.18 奈良34.69,135.83 和歌山34.23,135.17 鳥取35.50,134.24 島根35.47,133.05 岡山34.66,133.93 広島34.40,132.46 山口34.19,131.47 徳島34.07,134.56 香川34.34,134.04 愛媛33.84,132.77 高知33.56,133.53 福岡33.59,130.40 佐賀33.25,130.30 長崎32.75,129.87 熊本32.80,130.71 大分33.24,131.61 宮崎31.91,131.42 鹿児島31.59,130.55 沖縄26.21,127.68'.split(' ').map(t => { const m = t.match(/^(\D+)([\d.]+),([\d.]+)$/); return [m[1], +m[2], +m[3]]; });
PREF.forEach((p, i) => { const o = document.createElement('option'); o.value = i; o.textContent = p[0]; $('pref').append(o); });
$('pref').onchange = () => { const p = PREF[$('pref').value]; $('pref').value = ''; if (!p) return; view = { x: lonX(p[2]), y: latY(p[1]), s: sOf(13.3) }; drawn = null; refresh(); say(`${p[0]}の県庁や都庁の周辺です。歩いた場所まで地図を動かしてください。`.replace('県庁や都庁', { 東京: '都庁', 北海道: '道庁', 京都: '府庁', 大阪: '府庁' }[p[0]] || '県庁')); };
$('bHere').onclick = () => { if (!navigator.geolocation) { say('この端末では現在地を使えません。'); return; } say('現在地を取得しています'); navigator.geolocation.getCurrentPosition(g => { view = { x: lonX(g.coords.longitude), y: latY(g.coords.latitude), s: sOf(15) }; drawn = null; refresh(); say(`現在地を表示しました。スタート地点を${TAP}してください。`); }, () => say('現在地を取得できませんでした。都道府県を選んでください。'), { timeout: 10000, maximumAge: 60000 }); };

load(); if (location.hash === '#map') history.replaceState(null, '', location.pathname + location.search); showPicture();
