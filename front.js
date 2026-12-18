/* 最初の画面の動き。サンプルのコースの点と、同梱した画像だけで描く（地図の通信はしない） */
'use strict';
(() => {
  const AB = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  /* [始まり x, y（8 U 単位）, 1 点 2 文字の差]。shots/draw.js の pack() で書き出した。距離は間引く前の計算値 */
  const COURSE = {
    kamakura: [8689, 7446060, 3313612, 'WiiZjf0gijnhoJzqvDuEvDuDkbjipTldjWBPVzUyOgOfMmPceOXMOHWqXkVtahfWecghecehH6OYcaOYfXbXYaQgYlZogpkopkjqmqQ_j9e2dxcxJZJZIfIfZ-a_Z-Z-bkRmckVxatZoaegSjgpDX9dgf0ezj0i0lzo-jfijmpfqn1_Sybng-p5m4k4j4k4j657565jc7ggWbYgSeeoOQSpFqGpFqGpFaXlVbejaXLKauGGImPlOgUme'],
    oyama: [4047, 7438956, 3310529, 'TSQeaWgXYfdZXbVQXeXYeaSPROMXcZTaYMQegYoXeRkTuorgvanUfXpepQlgtulesmmgvZxpxothHRPaOabaUaRTKVTkWnlRobQfjbZZkYbUWXWgjZeZdfheVSTfhcXXRUUcaZNbHsNdSrdekcbgfbOd'],
    sumida: [9403, 7451536, 3302868, 'gCrItItIsHtIvGvGjgdgjZ6F7F6E6FyCzByCdfkCjBgiwjwjwJvIyMyLuMuMhKgJhKrghGrNqMmClDmC1j1imBlBmhpLX1afc5b5c4b5cwbwwqVtkkdm1tZvknxywjppciTyTxajJ7J7J7J7dfZ2i7chUyUyKmKlbdQ4XybtjjayY1X2Y1e6Jea0a0V4V5U4V4Q4ZyYyYdV9Xdc6EcEbDcEbfo'],
  };
  const open64 = ([, x, y, s]) => { const l = [[x * 8, y * 8]]; for (let i = 0; i < s.length; i += 2) { x += AB.indexOf(s[i]) - 32; y += AB.indexOf(s[i + 1]) - 32; l.push([x * 8, y * 8]); } return l; };
  const part = (l, k) => {                            // 始まりから k（0〜1）の割合まで
    if (k >= 1) return l; let n = 0; for (let i = 1; i < l.length; i++) n += hyp(l[i - 1], l[i]); n *= k; const o = [l[0]];
    for (let i = 1; i < l.length; i++) { const d = hyp(l[i - 1], l[i]); if (d >= n) { const r = d ? n / d : 0; o.push([l[i - 1][0] + (l[i][0] - l[i - 1][0]) * r, l[i - 1][1] + (l[i][1] - l[i - 1][1]) * r]); break; } n -= d; o.push(l[i]); } return o;
  };
  const still = matchMedia('(prefers-reduced-motion:reduce)').matches, get = src => new Promise((r, ng) => { const i = new Image(); i.onload = () => r(i); i.onerror = ng; i.src = src; });
  /* 1 回だけ動かす。表示していない間は進めない */
  function play(ms, draw, done) { let t = 0, was = performance.now(); const f = now => { t += Math.min(60, Math.max(0, now - was)); was = now; const k = Math.min(1, t / ms); draw(k < .5 ? 2 * k * k : 1 - 2 * (1 - k) ** 2); k < 1 ? requestAnimationFrame(f) : done && done(); }; requestAnimationFrame(f); }

  const map = document.getElementById('map');
  if (map) (async () => {                             // 案 A: 地図が画面いっぱい
    const l = open64(COURSE.kamakura), ls = [l], R = bandOf(ls), b = bounds(ls), g = R * 2.7, box = map.parentElement, out = document.getElementById('run'), pics = {}, mask = document.createElement('canvas');
    let k = still ? 1 : 0;
    const draw = async () => {
      const r = box.getBoundingClientRect(); if (!r.width || !r.height) return; const kind = r.width / r.height < .9 ? 'tall' : 'wide';
      if (!pics[kind]) pics[kind] = await Promise.all([get(`map-${kind}-0.jpg`), get(`map-${kind}.jpg`)]);
      const [thinMap, full] = pics[kind], D = Math.min(2, devicePixelRatio || 1), w = Math.round(r.width * D), h = Math.round(r.height * D); if (map.width !== w || map.height !== h) { map.width = mask.width = w; map.height = mask.height = h; }
      const iw = full.naturalWidth, ih = full.naturalHeight, q = Math.max(w / iw, h / ih), at = [(w - iw * q) / 2, (h - ih * q) / 2, iw * q, ih * q];
      const s = (kind === 'tall' ? Math.min(iw / (b[2] - b[0] + g), ih * .8 / (b[3] - b[1] + g)) : ih * .86 / (b[3] - b[1] + g)) * q, V = { x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2, s, w, h };
      const p = [part(l, k)], c = map.getContext('2d'), m = mask.getContext('2d'); c.drawImage(thinMap, ...at);
      m.globalCompositeOperation = 'source-over'; m.clearRect(0, 0, w, h); m.lineCap = m.lineJoin = 'round'; trace(m, p, V); m.lineWidth = R * 2.6 * s; m.stroke(); m.globalCompositeOperation = 'source-in'; m.drawImage(full, ...at); c.drawImage(mask, 0, 0);
      routeLine(c, p, V, 4.5 * D, 3 * D); if (k < 1) { const e = p[0][p[0].length - 1], x = (e[0] - V.x) * s + w / 2, y = (e[1] - V.y) * s + h / 2; c.beginPath(); c.arc(x, y, 8 * D, 0, 7); c.fillStyle = C.blue; c.fill(); c.lineWidth = 3 * D; c.strokeStyle = '#fff'; c.stroke(); }
      out.textContent = kmText(COURSE.kamakura[0] * k); map.dataset.k = k;
    };
    await draw(); new ResizeObserver(() => draw()).observe(box); if (!still) setTimeout(() => play(7000, v => { k = v; draw(); }), 500);
  })().catch(e => console.error(e));

  document.querySelectorAll('.shelf figure').forEach((f, i) => {   // 案 B: 保存される画像 3 枚。白い幕をコースに沿って消していく
    if (still) return; const cv = document.createElement('canvas'), P = planPicture([open64(COURSE[f.dataset.p])]), c = cv.getContext('2d'); cv.width = MAP.w / 2; cv.height = MAP.h / 2; cv.setAttribute('aria-hidden', 'true'); c.fillStyle = '#fff'; c.fillRect(0, 0, cv.width, cv.height); f.append(cv);
    const V = { ...P.V, s: P.V.s / 2, w: cv.width, h: cv.height }; c.globalCompositeOperation = 'destination-out'; c.lineJoin = 'round'; c.lineCap = 'round'; c.lineWidth = P.R * 2.7 * V.s;
    const io = new IntersectionObserver(es => { if (!es.some(e => e.isIntersecting)) return; io.disconnect(); setTimeout(() => play(4200, k => { trace(c, [part(P.ls[0], k)], V); c.stroke(); }, () => cv.remove()), 300 + (innerWidth > 799 ? i * 500 : 0)); }, { threshold: .45 }); io.observe(f);
  });
})();
