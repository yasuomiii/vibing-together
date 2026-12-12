/* Vibing Together – Erklär-Animation ("Tutorial ansehen")
   Reines JavaScript und CSS, kein Framework, keine Video-Datei. Diese Datei wird erst geladen, wenn jemand auf
   "Tutorial ansehen" tippt (VD.Tutorial.open()). Die Bilder (tutorial/<name>-<sprache>.webp) werden ebenfalls erst dann
   geladen, und zwar nur in der Sprache der Seite. Alle Texte laufen über VD.t('Deutscher Text').
   Bedienung: Abspielen/Pause, Fortschrittsbalken (Tippen oder Ziehen), Leertaste, Pfeiltasten (+/- 5 s), Esc schließt.
   Bei eingestellter "Bewegung reduzieren" zeigt es Standbilder mit Text zum Durchblättern. */
(function () {
  'use strict';
  const VD = (window.VD = window.VD || {});
  if (VD.Tutorial) return;
  const T = (k, p) => (VD.t ? VD.t(k, p) : k);
  let BASE = 'tutorial/';
  try { BASE = new URL('../tutorial/', document.currentScript.src).href; } catch (e) { /* relativ */ }

  /* Positionen der Hervorhebungen in den Bildern (Anteile 0..1: x, y, Breite, Höhe), pro Sprache gemessen */
  const CO = {"de":{"start":[[0.202,0.715,0.129,0.069],[0.724,0.018,0.136,0.054],[0.343,0.734,0.099,0.031]],"code":[[0.114,0.95,0.389,0.066],[0.527,0.95,0.359,0.066]],"join":[[0.106,0.378,0.789,0.075],[0.24,0.518,0.114,0.053],[0.106,0.661,0.789,0.066]],"ready":[[0.045,0.395,0.4,0.052],[0.045,0.27,0.91,0.069]],"host":[[0.221,0.249,0.178,0.083],[0.086,0.214,0.119,0.212]],"packs":[[0.544,0.413,0.37,0.139],[0.807,0.878,0.116,0.069]],"rec":[[0.045,0.665,0.133,0.066],[0.201,0.665,0.366,0.066],[0.589,0.665,0.366,0.066],[0.045,0.741,0.522,0.069],[0.589,0.741,0.366,0.069]],"result":[[0.283,0.629,0.144,0.069],[0.401,0.72,0.124,0.057]]},"en":{"start":[[0.202,0.7,0.115,0.069],[0.729,0.018,0.131,0.054],[0.329,0.719,0.084,0.031]],"code":[[0.114,0.885,0.497,0.066],[0.635,0.885,0.251,0.066]],"join":[[0.106,0.378,0.789,0.075],[0.24,0.518,0.114,0.053],[0.106,0.661,0.789,0.066]],"ready":[[0.045,0.395,0.382,0.052],[0.045,0.27,0.91,0.069]],"host":[[0.221,0.249,0.178,0.083],[0.086,0.214,0.119,0.212]],"packs":[[0.544,0.533,0.37,0.085],[0.816,0.878,0.107,0.069]],"rec":[[0.045,0.665,0.133,0.066],[0.201,0.665,0.366,0.066],[0.589,0.665,0.366,0.066],[0.045,0.741,0.522,0.069],[0.589,0.741,0.366,0.069]],"result":[[0.317,0.629,0.114,0.069],[0.407,0.72,0.096,0.057]]},"es":{"start":[[0.202,0.736,0.103,0.069],[0.713,0.018,0.149,0.054],[0.317,0.755,0.135,0.031]],"code":[[0.114,0.95,0.448,0.066],[0.587,0.95,0.299,0.066]],"join":[[0.106,0.378,0.789,0.075],[0.24,0.518,0.114,0.053],[0.106,0.661,0.789,0.066]],"ready":[[0.045,0.395,0.4,0.052],[0.045,0.27,0.91,0.069]],"host":[[0.221,0.249,0.178,0.083],[0.086,0.214,0.119,0.212]],"packs":[[0.544,0.439,0.37,0.085],[0.784,0.878,0.139,0.069]],"rec":[[0.045,0.665,0.133,0.066],[0.201,0.665,0.366,0.066],[0.589,0.665,0.366,0.066],[0.045,0.741,0.522,0.069],[0.589,0.741,0.366,0.069]],"result":[[0.328,0.629,0.114,0.069],[0.392,0.72,0.128,0.057]]},"fr":{"start":[[0.202,0.694,0.126,0.069],[0.689,0.018,0.172,0.054],[0.202,0.773,0.173,0.031]],"code":[[0.114,0.923,0.39,0.066],[0.528,0.923,0.358,0.066]],"join":[[0.106,0.378,0.789,0.075],[0.24,0.518,0.114,0.053],[0.106,0.661,0.789,0.066]],"ready":[[0.045,0.395,0.451,0.052],[0.045,0.27,0.91,0.069]],"host":[[0.221,0.249,0.178,0.083],[0.086,0.214,0.119,0.212]],"packs":[[0.544,0.439,0.37,0.085],[0.789,0.878,0.135,0.069]],"rec":[[0.045,0.665,0.133,0.066],[0.201,0.665,0.366,0.066],[0.589,0.665,0.366,0.066],[0.045,0.741,0.522,0.069],[0.589,0.741,0.366,0.069]],"result":[[0.275,0.629,0.157,0.069],[0.392,0.72,0.129,0.057]]},"pt":{"start":[[0.202,0.7,0.099,0.069],[0.703,0.018,0.158,0.054],[0.202,0.779,0.166,0.031]],"code":[[0.114,0.95,0.448,0.066],[0.587,0.95,0.299,0.066]],"join":[[0.106,0.378,0.789,0.075],[0.24,0.518,0.114,0.053],[0.106,0.661,0.789,0.066]],"ready":[[0.045,0.395,0.384,0.052],[0.045,0.27,0.91,0.069]],"host":[[0.221,0.249,0.178,0.083],[0.086,0.214,0.119,0.212]],"packs":[[0.544,0.413,0.37,0.139],[0.817,0.878,0.106,0.069]],"rec":[[0.045,0.665,0.133,0.066],[0.201,0.665,0.366,0.066],[0.589,0.665,0.366,0.066],[0.045,0.741,0.522,0.069],[0.589,0.741,0.366,0.069]],"result":[[0.29,0.629,0.134,0.069],[0.401,0.72,0.119,0.057]]},"ru":{"start":[[0.202,0.722,0.145,0.069],[0.706,0.018,0.153,0.054],[0.202,0.801,0.119,0.031]],"code":[[0.114,0.95,0.451,0.066],[0.589,0.95,0.297,0.066]],"join":[[0.106,0.378,0.789,0.075],[0.231,0.514,0.134,0.062],[0.106,0.661,0.789,0.066]],"ready":[[0.045,0.395,0.46,0.052],[0.045,0.27,0.91,0.069]],"host":[[0.221,0.249,0.178,0.083],[0.086,0.214,0.119,0.212]],"packs":[[0.544,0.413,0.37,0.139],[0.806,0.878,0.117,0.069]],"rec":[[0.045,0.665,0.133,0.066],[0.201,0.665,0.366,0.066],[0.589,0.665,0.366,0.066],[0.045,0.741,0.522,0.069],[0.589,0.741,0.366,0.069]],"result":[[0.282,0.629,0.151,0.069],[0.382,0.72,0.138,0.057]]},"hi":{"start":[[0.202,0.7,0.093,0.069],[0.772,0.018,0.092,0.054],[0.307,0.719,0.047,0.031]],"code":[[0.114,0.856,0.524,0.066],[0.662,0.856,0.224,0.066]],"join":[[0.106,0.378,0.789,0.075],[0.24,0.518,0.114,0.053],[0.106,0.661,0.789,0.066]],"ready":[[0.045,0.364,0.384,0.052],[0.045,0.239,0.91,0.069]],"host":[[0.221,0.249,0.178,0.083],[0.086,0.214,0.119,0.212]],"packs":[[0.544,0.533,0.37,0.085],[0.823,0.878,0.1,0.069]],"rec":[[0.045,0.665,0.133,0.066],[0.201,0.665,0.366,0.066],[0.589,0.665,0.366,0.066],[0.045,0.741,0.522,0.069],[0.589,0.741,0.366,0.069]],"result":[[0.35,0.629,0.092,0.069],[0.403,0.72,0.112,0.057]]}};
  const co = () => CO[VD.lang] || CO.en || CO.de;

  /* ---------- Hilfen ---------- */
  const el = (tag, cls, parent, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; if (parent) parent.appendChild(e); return e; };
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const seg = (t, a, b) => clamp((t - a) / (b - a));
  const out = (x) => 1 - Math.pow(1 - x, 3);
  const inOut = (x) => (x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const back = (x) => { const c = 2.70158; return 1 + c * Math.pow(x - 1, 3) + 1.70158 * Math.pow(x - 1, 2); };
  const lerp = (a, b, k) => a + (b - a) * k;
  const U = (n) => 'calc(var(--u) * ' + n + ')';
  const place = (e, x, y, w, h) => { const s = e.style; s.left = U(x); s.top = U(y); if (w != null) s.width = U(w); if (h != null) s.height = U(h); };
  const path = (t, pts) => {
    if (t <= pts[0][0]) return [pts[0][1], pts[0][2]];
    for (let i = 1; i < pts.length; i++) if (t <= pts[i][0]) { const k = inOut(seg(t, pts[i - 1][0], pts[i][0])); return [lerp(pts[i - 1][1], pts[i][1], k), lerp(pts[i - 1][2], pts[i][2], k)]; }
    const l = pts[pts.length - 1]; return [l[1], l[2]];
  };
  const mid = (b) => [b[0] + b[2] / 2, b[1] + b[3] / 2];
  const fmt = (s) => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const setO = (e, v) => { e.style.opacity = v; e.style.visibility = v > .001 ? 'visible' : 'hidden'; };
  const pop = (e, k, extra) => { setO(e, clamp(k * 3)); e.style.transform = (extra || '') + ' scale(' + Math.max(k, 0) + ')'; };

  /* ---------- Stil ---------- */
  const CSS = `
dialog.tt{border:0;padding:0;background:var(--surface,#221e4b);color:var(--tx,#f4f1ff);border-radius:22px;width:min(96vw,1040px);max-width:none;max-height:96vh;overflow:auto;box-shadow:0 30px 80px rgba(5,3,25,.6);font-family:inherit}
dialog.tt::backdrop{background:rgba(8,5,30,.74)}
.tt-in{display:flex;flex-direction:column}
.tt-head{display:flex;align-items:center;gap:10px;padding:10px 12px 10px 18px}
.tt-head h2{margin:0;flex:1;font-size:1.15rem}
.tt-stage{--u:10px;position:relative;width:min(100%,max(320px,calc((100vh - 280px) * 1.7778)));margin:0 auto;aspect-ratio:16/9;overflow:hidden;background:radial-gradient(60% 90% at 8% 0,#4a34c8 0,transparent 62%),radial-gradient(55% 80% at 100% 100%,#1b6fd0 0,transparent 58%),radial-gradient(40% 60% at 70% 100%,#1fc9b4 0,transparent 60%),#15122e;color:#f4f1ff;font-size:calc(var(--u) * 2.4);user-select:none}
.tt-stage:before{content:"";position:absolute;inset:0;background-image:radial-gradient(rgba(190,175,255,.14) 1px,transparent 1.4px);background-size:calc(var(--u) * 2.4) calc(var(--u) * 2.4)}
.tt-sc{position:absolute;inset:0;display:none}.tt-sc.on{display:block}
.tt-chip{position:absolute;left:calc(var(--u) * 3);top:calc(var(--u) * 2.6);padding:.35em 1em;border-radius:99px;background:#7b57f2;color:#fff;font-weight:700;font-size:calc(var(--u) * 2.5);box-shadow:0 calc(var(--u) * .4) 0 #5b3fd2;transform-origin:left center;z-index:5;white-space:nowrap}
.tt-a{position:absolute}
.tt-pc,.tt-ph{position:absolute;background:#0d0b22;border:calc(var(--u) * .35) solid #4b4390;box-shadow:0 calc(var(--u) * 1.4) calc(var(--u) * 3) rgba(5,3,25,.55);overflow:hidden}
.tt-pc{aspect-ratio:16/9;border-radius:calc(var(--u) * 1.3)}
.tt-ph{aspect-ratio:390/844;border-radius:calc(var(--u) * 2.6)}
.tt-pc img,.tt-ph img{position:absolute;inset:0;width:100%;height:100%;display:block;object-fit:cover}
.tt-ov{position:absolute;inset:0}
.tt-ring{position:absolute;border-radius:calc(var(--u) * 1);outline:calc(var(--u) * .5) solid #4fdcc9;outline-offset:calc(var(--u) * .3);box-shadow:0 0 calc(var(--u) * 2) #4fdcc9;pointer-events:none}
.tt-cur{position:absolute;width:calc(var(--u) * 3.6);height:calc(var(--u) * 3.6);margin:0;transform-origin:0 0;filter:drop-shadow(0 calc(var(--u) * .2) calc(var(--u) * .3) rgba(0,0,0,.5));pointer-events:none}
.tt-rip{position:absolute;border-radius:50%;border:calc(var(--u) * .5) solid #fff;pointer-events:none}
.tt-tv{position:absolute;border-radius:calc(var(--u) * 1.6);border:calc(var(--u) * .4) solid #4b4390;overflow:hidden;box-shadow:0 calc(var(--u) * 1.4) calc(var(--u) * 3) rgba(5,3,25,.55);background:linear-gradient(90deg,#fff 0 14.28%,#ffe14d 0 28.56%,#18d8e0 0 42.84%,#35e05a 0 57.12%,#e63fd0 0 71.4%,#e5393b 0 85.68%,#2b49d8 0)}
.tt-tv:after{content:"";position:absolute;left:0;right:0;bottom:0;height:22%;background:linear-gradient(90deg,#16124a,#fff,#3a2bb0,#111)}
.tt-big{position:absolute;display:grid;place-items:center;font-size:calc(var(--u) * 6);border-radius:50%;width:calc(var(--u) * 10);height:calc(var(--u) * 10);background:rgba(21,18,46,.82);border:calc(var(--u) * .4) solid #ff6f8a;z-index:3}
.tt-av{position:absolute;width:calc(var(--u) * 9);height:calc(var(--u) * 9);border-radius:50%;display:grid;place-items:center;font-size:calc(var(--u) * 5);background:#2b2660;border:calc(var(--u) * .45) solid #7b57f2}
.tt-bub{position:absolute;display:flex;align-items:center;justify-content:center;gap:calc(var(--u) * .5);width:calc(var(--u) * 12);height:calc(var(--u) * 6);border-radius:calc(var(--u) * 3);background:#fff}
.tt-bub i{display:block;width:calc(var(--u) * .9);border-radius:99px;background:#7b57f2}
.tt-bub:after{content:"";position:absolute;left:50%;bottom:calc(var(--u) * -1.1);margin-left:calc(var(--u) * -1);border:calc(var(--u) * 1) solid transparent;border-top-color:#fff;border-bottom:0}
.tt-pill{position:absolute;display:flex;align-items:center;gap:.5em;padding:.35em .9em;border-radius:99px;background:#363070;border:calc(var(--u) * .2) solid #413a85;color:#fff;font-weight:700;font-size:calc(var(--u) * 2.4);white-space:nowrap;transform-origin:left center}
.tt-pill.on{background:#7b57f2;border-color:#9b7dff;box-shadow:0 calc(var(--u) * .35) 0 #5b3fd2}
.tt-pill b{font-size:1.25em}
.tt-leg{position:absolute;display:flex;flex-direction:column;align-items:flex-start;gap:calc(var(--u) * 1)}
.tt-leg .tt-pill{font-size:calc(var(--u) * 2.5)}
.tt-row{position:absolute;display:flex;flex-wrap:wrap;gap:calc(var(--u) * 1.4);justify-content:center}
.tt-row .tt-pill,.tt-leg .tt-pill{position:relative}
.tt-mark{position:absolute;width:calc(var(--u) * 12);height:calc(var(--u) * 14)}
.tt-conf{position:absolute;inset:0;pointer-events:none;overflow:hidden}
.tt-conf i{position:absolute;width:calc(var(--u) * 1);height:calc(var(--u) * 1.6);border-radius:calc(var(--u) * .3)}
.tt-capw{padding:12px 18px 4px;min-height:5.2em;display:grid;place-items:center;text-align:center}
.tt-cap{font-size:clamp(1.1rem,1rem + 1.4vw,1.6rem);font-weight:700;line-height:1.35;max-width:36em;margin:0;animation:ttin .35s ease both}
.tt-list{list-style:none;margin:0;padding:0;display:grid;gap:.35em;font-size:clamp(1.05rem,1rem + 1vw,1.35rem);font-weight:600;line-height:1.35;max-width:36em}
.tt-ctl{display:flex;align-items:center;gap:12px;padding:6px 16px 16px}
.tt-ctl .btn{flex:none;min-width:3.2em}
.tt-bar{position:relative;flex:1;height:34px;display:flex;align-items:center}
.tt-seek{width:100%;margin:0;accent-color:var(--accent-btn,#7b57f2);height:34px;cursor:pointer}
.tt-tick{position:absolute;top:50%;width:3px;height:14px;margin:-7px 0 0 -1px;border-radius:2px;background:var(--line,#413a85);pointer-events:none;opacity:.9}
.tt-time{flex:none;font-variant-numeric:tabular-nums;font-size:.95rem;color:var(--tx-2,#c3bde8);min-width:5.6em;text-align:right}
.tt-dots{display:flex;gap:8px;justify-content:center;flex:1}
.tt-dots i{width:10px;height:10px;border-radius:50%;background:var(--line,#413a85)}.tt-dots i.on{background:var(--teal,#4fdcc9)}
@keyframes ttin{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.tt-cap{animation:none}}
@media (max-width:560px){.tt-capw{min-height:7.6em}.tt-head{padding-left:14px}.tt-ctl{gap:8px;padding:4px 10px 12px}.tt-time{min-width:4.6em;font-size:.85rem}}
`;

  /* ---------- Bausteine ---------- */
  const IMGS = {};
  const getImg = (name) => IMGS[name] || (IMGS[name] = BASE + name + '-' + VD.lang + '.webp');
  function frame(parent, kind, name, x, y, size) {
    const b = el('div', kind === 'pc' ? 'tt-pc' : 'tt-ph', parent);
    if (kind === 'pc') place(b, x, y, size); else { b.style.left = U(x); b.style.top = U(y); b.style.height = U(size); }
    const im = el('img', '', b); im.alt = ''; im.decoding = 'async'; im.src = getImg(name);
    const ov = el('div', 'tt-ov', b);
    return { b, im, ov, swap(name2) { const i2 = el('img', '', b); i2.alt = ''; i2.src = getImg(name2); b.insertBefore(i2, ov); i2.style.opacity = 0; return i2; } };
  }
  const ring = (ov, box) => { const r = el('div', 'tt-ring', ov); r.style.left = box[0] * 100 + '%'; r.style.top = box[1] * 100 + '%'; r.style.width = box[2] * 100 + '%'; r.style.height = box[3] * 100 + '%'; setO(r, 0); return r; };
  const cursor = (ov) => {
    const c = el('div', 'tt-cur', ov);
    c.innerHTML = '<svg viewBox="0 0 26 38" width="100%" height="100%"><path d="M1.5,1.5 L1.5,30 L8.5,23.5 L14,36 L19.5,33.5 L14,21.5 L24,21.5 Z" fill="#fff" stroke="#15122e" stroke-width="2.6" stroke-linejoin="round"/></svg>';
    const rp = el('div', 'tt-rip', ov); setO(rp, 0);
    return { move(x, y, press) { c.style.left = x * 100 + '%'; c.style.top = y * 100 + '%'; c.style.transform = 'scale(' + (press ? .82 : 1) + ')'; },
      show(v) { setO(c, v); },
      ripple(x, y, k) { const on = k > 0 && k < 1; setO(rp, on ? 1 - k : 0); if (on) { const s = 2 + 7 * out(k); rp.style.left = x * 100 + '%'; rp.style.top = y * 100 + '%'; rp.style.width = rp.style.height = U(s); rp.style.marginLeft = rp.style.marginTop = U(-s / 2); } } };
  };
  const pulse = (t) => 1 + .035 * Math.sin(t * 9);
  const ringAt = (r, t, a, b) => { const v = seg(t, a, a + .25) * (1 - seg(t, b - .2, b)); setO(r, v); r.style.transform = 'scale(' + pulse(t) + ')'; };
  const pill = (parent, txt, icon) => { const p = el('div', 'tt-pill', parent); if (icon) el('b', '', p, icon); el('span', '', p, txt); return p; };
  const MARK = '<svg viewBox="-64 -56 128 140" width="100%" height="100%"><path d="M-34,-52 H34 A26,26 0 0 1 60,-26 V26 A26,26 0 0 1 34,52 H18 L0,72 L-18,52 H-34 A26,26 0 0 1 -60,26 V-26 A26,26 0 0 1 -34,-52 Z" fill="#3a1ea0" transform="translate(0 8)"/><path d="M-34,-52 H34 A26,26 0 0 1 60,-26 V26 A26,26 0 0 1 34,52 H18 L0,72 L-18,52 H-34 A26,26 0 0 1 -60,26 V-26 A26,26 0 0 1 -34,-52 Z" fill="#8b6bff"/><rect x="-33" y="-16" width="10" height="26" rx="5" fill="#fff"/><rect x="-15" y="-28" width="10" height="50" rx="5" fill="#fff"/><rect x="3" y="-21" width="10" height="34" rx="5" fill="#fff"/><rect x="21" y="-13" width="10" height="18" rx="5" fill="#fff"/></svg>';

  /* ---------- Szenen: jede liefert eine Funktion u(t) mit t = Sekunden seit Szenenbeginn ---------- */
  function s1(sc) {
    const tv = el('div', 'tt-tv', sc); place(tv, 28, 8, 44, 24.75);
    const mute = el('div', 'tt-big', sc, '🔇'); place(mute, 45, 15.4);
    const spk = el('div', 'tt-big', sc, '🔊'); place(spk, 45, 15.4); spk.style.borderColor = '#4fdcc9';
    const cols = ['#ff9f1c', '#ff6f8a', '#4fdcc9'];
    const av = ['🦊', '🐙', '🤖'].map((e, i) => { const a = el('div', 'tt-av', sc, e); place(a, 25 + i * 20.5, 43); a.style.borderColor = cols[i]; return a; });
    const bub = av.map((a, i) => { const b = el('div', 'tt-bub', sc); place(b, 23.5 + i * 20.5, 33.8); b.style.transformOrigin = '50% 100%'; const bars = [0, 1, 2, 3, 4].map(() => { const x = el('i', '', b); x.style.background = cols[i]; return x; }); return { b, bars }; });
    return (t) => {
      const k = back(seg(t, 0, .6)); tv.style.transform = 'scale(' + Math.max(k, 0) + ')'; setO(tv, clamp(k * 3));
      const un = seg(t, 6.6, 7.2);
      tv.style.filter = 'grayscale(' + (1 - un) + ') brightness(' + (.5 + .5 * un) + ')';
      setO(mute, seg(t, .6, 1) * (1 - seg(t, 6.4, 6.8))); mute.style.transform = 'scale(' + (1 + .06 * Math.sin(t * 6)) + ')';
      setO(spk, seg(t, 6.8, 7.2)); spk.style.transform = 'scale(' + (1 + .08 * Math.sin(t * 9)) + ')';
      av.forEach((a, i) => { const k2 = back(seg(t, 3 + i * .15, 3.5 + i * .15)); const hop = t > 7 ? Math.abs(Math.sin(t * 6 + i)) * -.9 : 0; a.style.transform = 'translateY(' + U(hop) + ') scale(' + Math.max(k2, 0) + ')'; setO(a, clamp(k2 * 3)); });
      bub.forEach((o, i) => { const t0 = 3.4 + i * 1.2; const act = (t >= t0 && t < t0 + 1.2) || t >= 7; const k2 = act ? back(seg(t, t >= 7 ? 7 : t0, (t >= 7 ? 7 : t0) + .3)) : 0; setO(o.b, act ? 1 : 0); o.b.style.transform = 'scale(' + Math.max(k2, 0) + ')'; o.bars.forEach((x, j) => { x.style.height = U(1 + 3.2 * Math.abs(Math.sin(t * (9 + j) + j * 1.7 + i))); }); });
    };
  }

  function s2(sc) {
    const C = co(), f = frame(sc, 'pc', 'start', 12, 9, 76), host = f.swap('host');
    const b0 = C.start[0], c = mid(b0), r1 = ring(f.ov, b0), cur = cursor(f.ov);
    const codeR = ring(f.ov, C.host[0]), qrR = ring(f.ov, C.host[1] || C.host[0]);
    return (t) => {
      const a = out(seg(t, 0, .6)); f.b.style.opacity = a;
      const z = 1 + .3 * inOut(seg(t, .4, 2.6)) - .22 * inOut(seg(t, 5.2, 6.2));
      f.b.style.transformOrigin = (c[0] * 100) + '% ' + (c[1] * 100) + '%'; f.b.style.transform = 'scale(' + z + ')';
      if (t > 5.4) f.b.style.transformOrigin = '50% 50%';
      ringAt(r1, t, 1.8, 4.7);
      const [x, y] = path(t, [[0, .95, .98], [3.4, c[0] + .02, c[1] + .03]]);
      cur.move(x, y, t > 4.2 && t < 4.5); cur.show(seg(t, .3, .6) * (1 - seg(t, 4.8, 5.1))); cur.ripple(c[0], c[1], (t - 4.3) / .7);
      host.style.opacity = inOut(seg(t, 4.7, 5.5));
      ringAt(codeR, t, 6.2, 99); ringAt(qrR, t, 6.9, 99);
    };
  }

  function s3(sc) {
    const C = co(), f = frame(sc, 'pc', 'start', 12, 9, 76), packs = f.swap('packs');
    const mk = C.start[2], mc = mid(mk), rm = ring(f.ov, mk), rmk = ring(f.ov, C.start[1]);
    const pk = C.packs[0], pc = mid(pk), rp = ring(f.ov, pk), cur = cursor(f.ov);
    return (t) => {
      f.b.style.opacity = out(seg(t, 0, .6));
      const zA = 1 + .28 * inOut(seg(t, .3, 2.2)) - .28 * inOut(seg(t, 3.8, 4.6));
      f.b.style.transformOrigin = (mk[0] * 100 + mk[2] * 50) + '% ' + (mk[1] * 100) + '%'; f.b.style.transform = 'scale(' + zA + ')';
      ringAt(rm, t, 1.4, 4.2); ringAt(rmk, t, 4.6, 6.6);
      packs.style.opacity = inOut(seg(t, 6.4, 7.2));
      ringAt(rp, t, 7.6, 99);
      const [x, y] = path(t, [[7.2, .92, .98], [9.0, pc[0] + .05, pc[1] + .02]]);
      cur.move(x, y, t > 9.3 && t < 9.6); cur.show(seg(t, 7.2, 7.5)); cur.ripple(pc[0] + .05, pc[1] + .02, (t - 9.4) / .7);
    };
  }

  function s4(sc) {
    const C = co(), pc = frame(sc, 'pc', 'host', 4, 17, 52), ph = frame(sc, 'ph', 'code', 66, 6, 44.5), join = ph.swap('join');
    const qrR = ring(pc.ov, C.host[1] || C.host[0]), codeR = ring(pc.ov, C.host[0]);
    const inR = ring(ph.ov, C.code[0]), goR = ring(ph.ov, C.code[1]);
    const nmR = ring(ph.ov, C.join[0]), avR = ring(ph.ov, C.join[1]), jbR = ring(ph.ov, C.join[2]);
    const cur = cursor(ph.ov), mic = el('div', 'tt-big', sc, '🎤'); place(mic, 44, 22);
    const jc = mid(C.join[2]), gc = mid(C.code[1]);
    return (t) => {
      const a = out(seg(t, 0, .6)); pc.b.style.opacity = a; pc.b.style.transform = 'translateY(' + U((1 - a) * 4) + ')';
      
      const b = out(seg(t, 2.2, 3)); ph.b.style.opacity = b; ph.b.style.transform = 'translateY(' + U((1 - b) * 12) + ')';
      ringAt(inR, t, 3.6, 6.6); ringAt(goR, t, 5.6, 7);
      cur.show(seg(t, 5.2, 5.5) * (1 - seg(t, 12.4, 12.8)));
      const [x, y] = path(t, [[5.2, .6, .98], [6.1, gc[0], gc[1]], [9.6, avc(C)[0], avc(C)[1]], [11.4, jc[0], jc[1]]]);
      cur.move(x, y, (t > 6.2 && t < 6.5) || (t > 11.6 && t < 11.9));
      cur.ripple(gc[0], gc[1], (t - 6.3) / .7);
      join.style.opacity = inOut(seg(t, 7, 7.6));
      ringAt(nmR, t, 7.6, 9.4); ringAt(avR, t, 8.8, 10.6); ringAt(jbR, t, 10.4, 99);
      const m = back(seg(t, 12.2, 12.8)); pop(mic, m);
    };
    function avc(C) { return mid(C.join[1]); }
  }

  function s5(sc) {
    const C = co(), ph = frame(sc, 'ph', 'ready', 22, 5.5, 46), pk = frame(sc, 'pc', 'packs', 52, 13, 44);
    const roleR = ring(ph.ov, C.ready[0]), okR = ring(ph.ov, C.ready[1]), goR = ring(pk.ov, C.packs[1] || [.78, .9, .17, .07]);
    const cur = cursor(ph.ov), cur2 = cursor(pk.ov);
    const rc = mid(C.ready[0]), oc = mid(C.ready[1]), gc = mid(C.packs[1] || [.78, .9, .17, .07]);
    return (t) => {
      const a = out(seg(t, 0, .6)); ph.b.style.opacity = a; ph.b.style.transform = 'translateY(' + U((1 - a) * 8) + ')';
      ringAt(roleR, t, 1, 3.4); ringAt(okR, t, 3.4, 6);
      const [x, y] = path(t, [[0.6, .9, .98], [1.8, rc[0], rc[1]], [4.2, oc[0], oc[1]]]);
      cur.move(x, y, (t > 2 && t < 2.3) || (t > 4.4 && t < 4.7)); cur.show(seg(t, .6, .9) * (1 - seg(t, 5.6, 6)));
      cur.ripple(rc[0], rc[1], (t - 2.1) / .7);
      const b = out(seg(t, 5.6, 6.4)); pk.b.style.opacity = b; pk.b.style.transform = 'translateX(' + U((1 - b) * 10) + ')';
      ringAt(goR, t, 6.6, 99);
      const [x2, y2] = path(t, [[6, .6, 1.05], [7.6, gc[0], gc[1]]]);
      cur2.move(x2, y2, t > 8.0 && t < 8.3); cur2.show(seg(t, 6.2, 6.5)); cur2.ripple(gc[0], gc[1], (t - 8.1) / .7);
    };
  }

  function s6(sc) {
    const C = co(), ph = frame(sc, 'ph', 'pre', 12, 5.5, 46), rec = ph.swap('rec');
    const R = C.rec, ids = [1, 2, 3, 4], rings = ids.map((i) => ring(ph.ov, R[i]));
    const names = [T('Original'), T('Aufnahme'), T('Mein Take'), T('Weiter')], icons = ['🔊', '🎙️', '🎧', '➜'];
    const leg = el('div', 'tt-leg', sc); place(leg, 42, 7.5);
    const pills = names.map((n, i) => { const p = pill(leg, n, icons[i]); return p; });
    const orow = el('div', 'tt-row', sc); place(orow, 40, 38.5, 59); orow.style.justifyContent = 'flex-start';
    const opt = ['Stimmeffekt', 'Countdown', 'Untertitel'].map((n, i) => { const p = pill(orow, T(n), ['🎭', '⏱️', '💬'][i]); p.style.fontSize = U(1.9); p.style.transformOrigin = '50% 50%'; return p; });
    const T0 = [0, 3, 6, 9];
    return (t) => {
      const a = out(seg(t, 0, .6)); ph.b.style.opacity = a; ph.b.style.transform = 'translateY(' + U((1 - a) * 8) + ')';
      rec.style.opacity = inOut(seg(t, 3.4, 3.9)) * (1 - inOut(seg(t, 5.6, 6.1)));
      pills.forEach((p, i) => { const k = back(seg(t, T0[i], T0[i] + .5)); pop(p, k); p.classList.toggle('on', t >= T0[i] && t < (T0[i + 1] || 11.5)); });
      rings.forEach((r, i) => ringAt(r, t, T0[i] + .2, T0[i + 1] ? T0[i + 1] : 11.5));
      opt.forEach((p, i) => pop(p, back(seg(t, 11.6 + i * .35, 12.1 + i * .35))));
    };
  }

  function s7(sc) {
    const C = co(), f = frame(sc, 'pc', 'result', 12, 9, 76), r1 = ring(f.ov, C.result[0]), r2 = ring(f.ov, C.result[1]);
    const cur = cursor(f.ov), c1 = mid(C.result[0]), c2 = mid(C.result[1]);
    const conf = el('div', 'tt-conf', sc), cc = ['#ff6f8a', '#4fdcc9', '#ffc778', '#9b7dff', '#fff'];
    const bits = Array.from({ length: 26 }, (_, i) => { const e = el('i', '', conf); e.style.background = cc[i % 5]; e.style.left = ((i * 37) % 100) + '%'; return { e, sp: 7 + (i * 13) % 9, ph: (i * 29 % 100) / 100 }; });
    return (t) => {
      const a = back(seg(t, 0, .6)); f.b.style.opacity = clamp(a * 3); f.b.style.transform = 'scale(' + (.9 + .1 * Math.min(a, 1.05)) + ')';
      bits.forEach((o) => { const y = ((o.ph * 80 + t * o.sp * 1.4) % 80) - 8; o.e.style.top = U(y); o.e.style.transform = 'rotate(' + (t * 160 + o.ph * 300) + 'deg)'; });
      setO(conf, 1 - seg(t, 3, 3.6));
      ringAt(r1, t, 3.5, 6); ringAt(r2, t, 6, 99);
      const [x, y] = path(t, [[3.2, .9, .98], [4.4, c1[0], c1[1]], [7, c2[0], c2[1]]]);
      cur.move(x, y, (t > 4.6 && t < 4.9) || (t > 7.2 && t < 7.5)); cur.show(seg(t, 3.2, 3.5));
      cur.ripple(c1[0], c1[1], (t - 4.7) / .7);
    };
  }

  function s8(sc) {
    const mk = el('div', 'tt-mark', sc); mk.innerHTML = MARK; place(mk, 44, 3.2);
    const wm = el('div', 'tt-a', sc, ((window.VD_CONFIG && window.VD_CONFIG.appName) || 'Vibing Together')); place(wm, 0, 18.6); wm.style.width = '100%'; wm.style.textAlign = 'center'; wm.style.fontSize = U(4.6); wm.style.fontWeight = 800;
    const items = [['🌐', 'Läuft komplett im Browser'], ['🎁', 'Kostenlos'], ['👤', 'Ohne Konto'], ['📲', 'Als Web-App installierbar'], ['🌍', 'Sprache umschaltbar']];
    const row = el('div', 'tt-row', sc); place(row, 3, 28.5, 94);
    const ch = items.map(([ic, k]) => { const p = pill(row, T(k), ic); p.style.fontSize = U(2.4); p.style.transformOrigin = '50% 50%'; return p; });
    const T0 = [0, 1.7, 3.4, 5, 6.6];
    return (t) => {
      pop(mk, back(seg(t, 0, .7)), '');
      setO(wm, seg(t, .3, .9));
      ch.forEach((p, i) => { pop(p, back(seg(t, T0[i], T0[i] + .5))); p.classList.toggle('on', t >= T0[i] && t < (T0[i + 1] || 8.2)); });
      mk.style.transform += ' rotate(' + (Math.sin(t * 2.2) * 3) + 'deg)';
    };
  }

  /* ---------- Ablauf: Titel, Länge und Texte jeder Szene ---------- */
  const SCN = [
    { d: 9, title: 'Was ist das?', build: s1, caps: [['Eine Filmszene läuft ohne Originalton.', 0, 3.2], ['Jeder spricht seine Rolle selbst.', 3.2, 6.6], ['Am Ende hört ihr die Szene mit allen Stimmen.', 6.6, 9]] },
    { d: 10, title: '1. Raum erstellen', build: s2, caps: [['Der Host öffnet die Seite am PC.', 0, 2.8], ['Tippe auf „Raum erstellen“.', 2.8, 5.6], ['Dein Raum hat einen Code und einen QR-Code. Damit treten die anderen bei.', 5.6, 10]] },
    { d: 11, title: '2. Dub-Pack wählen', build: s3, caps: [['Packs findest du über den Link „Dub-Packs finden“ auf der Startseite.', 0, 4.2], ['Oder baue selbst eins mit „Dub-Pack erstellen“.', 4.2, 6.6], ['Wähle ein Dub-Pack für die Szene.', 6.6, 11]] },
    { d: 14, title: '3. Beitreten', build: s4, caps: [['Mitspieler öffnen die Seite am Handy oder PC.', 0, 2.8], ['Gib den 4-stelligen Raum-Code ein oder scanne den QR-Code.', 2.8, 7], ['Wähle deinen Namen und ein Symbol.', 7, 10.2], ['Tippe auf „Mit Mikrofon beitreten“. Erlaube das Mikrofon, wenn du gefragt wirst.', 10.2, 14]] },
    { d: 9, title: '4. Lobby', build: s5, caps: [['Wähle deine Wunschrolle und tippe auf „Ich bin bereit“.', 0, 5.8], ['Der Host startet die Runde.', 5.8, 9]] },
    { d: 14, title: '5. Aufnehmen', build: s6, caps: [['Original: Hör dir die Szene an.', 0, 3], ['Aufnahme: Jetzt sprichst du.', 3, 6], ['Mein Take: Hör dir deine Aufnahme an.', 6, 9], ['Weiter oder Fertig: zur nächsten Zeile.', 9, 11.5], ['Optional in den Einstellungen: Stimmeffekt, Countdown und Untertitel.', 11.5, 14]] },
    { d: 9, title: '6. Ergebnis', build: s7, caps: [['Die Szene läuft mit allen Stimmen.', 0, 3.4], ['„Nochmal ansehen“ spielt sie noch einmal ab.', 3.4, 6.2], ['„Als Video speichern“ speichert sie als Datei.', 6.2, 9]] },
    { d: 10, title: 'Gut zu wissen', build: s8, caps: [['Läuft komplett im Browser', 0, 1.7], ['Kostenlos', 1.7, 3.4], ['Ohne Konto', 3.4, 5], ['Über den Browser als Web-App installierbar, kein App-Store nötig.', 5, 6.6], ['Sprache umschaltbar', 6.6, 8.2], ['Viel Spaß beim Synchronisieren!', 8.2, 10]] }
  ];
  const TOTAL = SCN.reduce((a, s) => a + s.d, 0);
  const STARTS = SCN.map((s, i) => SCN.slice(0, i).reduce((a, x) => a + x.d, 0));

  /* ---------- Fenster ---------- */
  let dlg = null, st = null;

  function build() {
    if (!document.getElementById('tt-css')) { const s = document.createElement('style'); s.id = 'tt-css'; s.textContent = CSS; document.head.appendChild(s); }
    const reduce = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
    dlg = el('dialog', 'tt', document.body); dlg.setAttribute('aria-label', T('Tutorial'));
    const inn = el('div', 'tt-in', dlg), head = el('div', 'tt-head', inn);
    el('h2', '', head, T('Tutorial'));
    const x = el('button', 'btn sm', head, T('Schließen')); x.type = 'button';
    const stage = el('div', 'tt-stage', inn);
    const capw = el('div', 'tt-capw', inn); capw.setAttribute('aria-live', 'off');
    const ctl = el('div', 'tt-ctl', inn);
    const scs = SCN.map((s) => { const sc = el('div', 'tt-sc', stage); return { sc, chip: el('div', 'tt-chip', sc, T(s.title)), upd: null }; });
    const fit = () => stage.style.setProperty('--u', (stage.clientWidth / 100) + 'px');
    const ro = window.ResizeObserver ? new ResizeObserver(fit) : null; if (ro) ro.observe(stage); fit();
    st = { dlg, stage, scs, capw, reduce, t: 0, playing: false, raf: 0, last: 0, cur: -1, capI: -1, ro, fit };
    SCN.forEach((s, i) => { scs[i].upd = s.build(scs[i].sc); });
    const render = () => {
      let i = SCN.length - 1; while (i > 0 && st.t < STARTS[i]) i--;
      const lt = st.t - STARTS[i];
      if (i !== st.cur) { scs.forEach((o, j) => o.sc.classList.toggle('on', j === i)); st.cur = i; st.capI = -1; }
      scs[i].upd(lt);
      scs[i].chip.style.transform = 'scale(' + Math.max(back(seg(lt, 0, .5)), 0) + ')';
      const caps = SCN[i].caps; let ci = caps.findIndex((c) => lt >= c[1] && lt < c[2]); if (ci < 0) ci = lt >= SCN[i].d ? caps.length - 1 : 0;
      if (ci !== st.capI) { st.capI = ci; capw.replaceChildren(); const p = el('p', 'tt-cap', capw, T(caps[ci][0])); }
      return i;
    };
    st.render = render;
    if (reduce) {
      /* Standbilder: pro Abschnitt ein Bild im Endzustand, darunter alle Texte */
      const bar = el('div', 'tt-ctl', inn), prev = el('button', 'btn', bar, T('Zurück')), dots = el('div', 'tt-dots', bar), next = el('button', 'btn primary', bar, T('Weiter'));
      prev.type = next.type = 'button'; ctl.remove();
      const dd = SCN.map(() => el('i', '', dots));
      const show = (i) => {
        i = clamp(i, 0, SCN.length - 1); st.cur = -1; st.t = STARTS[i] + SCN[i].d - .01; render();
        capw.replaceChildren(); const ul = el('ul', 'tt-list', capw); SCN[i].caps.forEach((c) => el('li', '', ul, T(c[0])));
        dd.forEach((d, j) => d.classList.toggle('on', j === i)); st.still = i; prev.disabled = i === 0; next.disabled = i === SCN.length - 1;
      };
      st.show = show; prev.onclick = () => show(st.still - 1); next.onclick = () => show(st.still + 1);
      dlg.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') show(st.still - 1); else if (e.key === 'ArrowRight') show(st.still + 1); });
    } else {
      const pb = el('button', 'btn primary', ctl, '▶'); pb.type = 'button';
      const barw = el('div', 'tt-bar', ctl), seek = el('input', 'tt-seek', barw); seek.type = 'range'; seek.min = 0; seek.max = TOTAL; seek.step = .1; seek.value = 0;
      STARTS.slice(1).forEach((s) => { const k = el('i', 'tt-tick', barw); k.style.left = (s / TOTAL * 100) + '%'; });
      const tm = el('span', 'tt-time', ctl, '0:00 / ' + fmt(TOTAL));
      const sync = () => {
        const i = render(); seek.value = st.t; tm.textContent = fmt(st.t) + ' / ' + fmt(TOTAL);
        seek.setAttribute('aria-valuetext', T('Abschnitt {n} von {m}', { n: i + 1, m: SCN.length }) + ', ' + fmt(st.t));
        const end = st.t >= TOTAL - .01; pb.textContent = st.playing ? '❚❚' : end ? '↻' : '▶';
        pb.setAttribute('aria-label', st.playing ? T('Pause') : end ? T('Von vorn') : T('Abspielen'));
      };
      const tick = (now) => {
        if (!st.playing) return; const dt = Math.min(.1, (now - st.last) / 1000); st.last = now; st.t = Math.min(TOTAL, st.t + dt);
        if (st.t >= TOTAL) st.playing = false; sync(); if (st.playing) st.raf = requestAnimationFrame(tick);
      };
      st.play = () => { if (st.t >= TOTAL - .01) st.t = 0; st.playing = true; st.last = performance.now(); cancelAnimationFrame(st.raf); st.raf = requestAnimationFrame(tick); sync(); };
      st.pause = () => { st.playing = false; cancelAnimationFrame(st.raf); sync(); };
      st.seek = (v) => { st.t = clamp(v, 0, TOTAL); sync(); };
      st.sync = sync;
      pb.onclick = () => (st.playing ? st.pause() : st.play());
      seek.oninput = () => st.seek(+seek.value);
      seek.onkeydown = (e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); st.seek(st.t + (e.key === 'ArrowRight' ? 5 : -5)); } };
      dlg.addEventListener('keydown', (e) => {
        const tg = e.target && e.target.tagName;
        if ((e.key === ' ' || e.key === 'k') && tg !== 'BUTTON' && tg !== 'INPUT') { e.preventDefault(); pb.click(); }
        else if (e.key === 'ArrowLeft' && tg !== 'INPUT') { e.preventDefault(); st.seek(st.t - 5); }
        else if (e.key === 'ArrowRight' && tg !== 'INPUT') { e.preventDefault(); st.seek(st.t + 5); }
        else if (e.key === 'Home') { e.preventDefault(); st.seek(0); }
      });
      st.pb = pb;
    }
    x.onclick = () => close();
    dlg.addEventListener('close', () => { if (st.pause) st.pause(); });
    dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  }

  function open() {
    if (!dlg) build();
    if (!dlg.open) dlg.showModal();
    st.fit();
    if (st.reduce) { st.show(0); } else { st.cur = -1; st.t = 0; st.play(); st.pb.focus(); }
  }
  function close() { if (dlg && dlg.open) dlg.close(); }

  VD.Tutorial = { open, close, total: TOTAL, seek(t) { if (st && st.seek) { st.pause(); st.seek(t); } } };
})();
