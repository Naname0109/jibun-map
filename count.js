/* 回数だけを数える。送るのは { page, event, from } の 3 つだけ。
   道・場所・GPX・題名・端末の番号・Cookie は送らない。COUNT_URL が空なら何も送らない（set_site.py が入れる） */
'use strict';
var COUNT_URL = 'https://appfactory-counter.yarunavi-proxy.workers.dev/count';
var counted = new Set();                             // 1 回開くごとに、同じ出来事は 1 回だけ。端末には残さない

/* 来た所を 4 つに丸める。元の URL はここから外に出さない */
function cameFrom(ref) {
  let h; try { h = new URL(ref).hostname; } catch (e) { return 'none'; }
  const at = (...ds) => ds.some(d => h === d || h.endsWith('.' + d));
  if (at('t.co', 'x.com', 'twitter.com')) return 'x';
  if (/^(www\.)?google\.[a-z.]+$/.test(h) || /^search\.yahoo\./.test(h) || at('bing.com', 'duckduckgo.com', 'ecosia.org', 'search.brave.com')) return 'search';
  return 'other';
}

/* event は open・road・gpx・save。失敗しても、返事が来なくても、ページの動きは変えない */
function tally(event) {
  if (!COUNT_URL || counted.has(event)) return;
  counted.add(event);
  try {
    // mode は cors のまま（no-cors だと Origin が null になり、受け側がどのページからかを確認できない）
    fetch(COUNT_URL, { method: 'POST', mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', keepalive: true, body: JSON.stringify({ page: 'jibun-map', event, from: cameFrom(document.referrer) }) }).catch(() => { });
  } catch (e) { /* 数えられなくてもよい */ }
}
addEventListener('load', () => setTimeout(() => tally('open'), 0));
