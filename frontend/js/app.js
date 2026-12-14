/* ===== IRIS — UI & Integration (Person 3) =====
   Talks to backend/app.py:
     GET  /api/health    -> { ok, eye, mouse }         is each teammate module loaded?
     POST /api/start     -> start eye tracking + mouse control
     POST /api/stop      -> stop them
     GET  /api/eye       -> { face, x, y, blink, direction, fps, clicks, blinks }
     GET/POST /api/settings
     GET  /video_feed    -> MJPEG camera stream from the eye-tracking module
   With no server (opened as a plain file), the page runs in demo mode:
   browser camera if allowed, and eye data simulated from the mouse. */
{
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const DEF = { sensitivity: 5, cursor_speed: 5, dwell_time: 1000, sound: true, click_method: 'dwell' };
let S = { ...DEF };
try { Object.assign(S, JSON.parse(localStorage.getItem('iris.settings') || '{}')); } catch (e) {}

let online = false, mods = { eye: false, mouse: false };
let running = false, demo = false, t0 = 0, stream = null, poll = null;
const st = { clicks: 0, keys: 0, blinks: 0, faceOn: 0, ticks: 0, bucket: 0, hist: [] };
let last = { face: false, x: .5, y: .5, blink: false, direction: 'center', fps: 0 };

/* ---------- helpers ---------- */
async function api(path, body) {
  try {
    const r = await fetch(path, body === undefined ? {} :
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(r.status);
    return await r.json();
  } catch (e) { return null; }
}
let tt;
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 2200); }
let ac;
function beep(f = 660) {
  if (!S.sound) return;
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    const o = ac.createOscillator(), g = ac.createGain();
    o.frequency.value = f; g.gain.setValueAtTime(.08, ac.currentTime);
    g.gain.exponentialRampToValueAtTime(.0001, ac.currentTime + .12);
    o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + .13);
  } catch (e) {}
}
const dot = (el, cls) => { el.className = 'dot ' + (cls || ''); };
const fmt = s => { const h = s / 3600 | 0, m = s / 60 % 60 | 0, x = s % 60 | 0; return [h, m, x].map(n => String(n).padStart(2, '0')).join(':'); };

/* ---------- navigation ---------- */
function go(v) {
  $$('.nav').forEach(b => b.classList.toggle('on', b.dataset.view === v));
  $$('.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
  scrollTo(0, 0);
}
$$('.nav').forEach(b => b.addEventListener('click', () => go(b.dataset.view)));

/* ---------- server link ---------- */
async function check() {
  const h = await api('/api/health');
  online = !!(h && h.ok);
  mods = { eye: !!(h && h.eye), mouse: !!(h && h.mouse) };
  dot($('#srvDot'), online ? 'ok' : 'bad'); dot($('#srvDot2'), online ? 'ok' : 'bad');
  $('#srvTxt').textContent = online ? 'Server: connected' : 'Server: offline (demo)';
  $('#srvTxt2').textContent = online ? 'Connected' : 'Offline';
  $('#srcChip').textContent = online && mods.eye ? 'Source: eye module' : 'Source: demo';
  if (!running) {
    dot($('#mouseDot'), online && mods.mouse ? 'warn' : '');
    $('#mouseTxt').textContent = online ? (mods.mouse ? 'Ready' : 'Module missing') : 'Off';
  }
}

/* ---------- start / stop ---------- */
async function start() {
  if (running) return;
  setState('warn', 'Starting…', 'Connecting to the camera');
  if (online && mods.eye) {
    const r = await api('/api/start', {});
    if (!r || !r.ok) { toast((r && r.error) || 'Could not start the eye module'); setState('', 'Tracker off', 'Start failed'); return; }
    demo = false;
    const img = $('#feed'); img.src = '/video_feed?t=' + Date.now(); img.hidden = false;
  } else {
    demo = true;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' } });
      const v = $('#video'); v.srcObject = stream; await v.play();
    } catch (e) { stream = null; toast('Demo mode: camera unavailable — move your mouse over the camera box'); }
  }
  running = true; t0 = Date.now();
  Object.assign(st, { clicks: 0, blinks: 0, keys: st.keys, faceOn: 0, ticks: 0, bucket: 0, hist: [] });
  $('#stage').classList.add('live');
  $('#startBtn').classList.add('stop'); $('#startBtn span').textContent = 'Stop';
  $('#startBtn svg').innerHTML = '<rect x="6" y="6" width="12" height="12" rx="2"/>';
  $('#power').setAttribute('aria-pressed', 'true');
  dot($('#camDot'), 'ok'); $('#camTxt').textContent = demo ? (stream ? 'Browser camera' : 'Simulated') : 'Eye module';
  dot($('#mouseDot'), demo ? 'warn' : 'ok'); $('#mouseTxt').textContent = demo ? 'Demo only' : 'Moving cursor';
  beep(880);
  poll = setInterval(tick, 100);
}
async function stop() {
  if (!running) return;
  running = false; clearInterval(poll);
  if (!demo) { await api('/api/stop', {}); $('#feed').hidden = true; $('#feed').removeAttribute('src'); }
  if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
  $('#stage').classList.remove('live');
  $('#startBtn').classList.remove('stop'); $('#startBtn span').textContent = 'Start';
  $('#startBtn svg').innerHTML = '<path d="M7 4v16l13-8z"/>';
  $('#power').setAttribute('aria-pressed', 'false');
  dot($('#camDot'), ''); $('#camTxt').textContent = 'Off';
  dot($('#eyeDot'), ''); $('#eyeTxt').textContent = 'Waiting';
  setState('', 'Tracker off', 'Session saved'); $('#sState').textContent = 'stopped';
  check(); beep(440);
}
const toggle = () => running ? stop() : start();
$('#startBtn').addEventListener('click', toggle);
$('#power').addEventListener('click', toggle);

function setState(c, big, sub) {
  $('#stateBig').textContent = big; $('#stateSub').textContent = sub;
  dot($('#stDot'), c); $('#stTxt').textContent = big;
}

/* ---------- demo eye data (pointer over the camera box) ---------- */
const sim = { x: .5, y: .5, seen: 0 };
$('#stage').addEventListener('pointermove', e => {
  const r = e.currentTarget.getBoundingClientRect();
  sim.x = (e.clientX - r.left) / r.width; sim.y = (e.clientY - r.top) / r.height; sim.seen = Date.now();
});
function demoData() {
  const blink = Math.random() < .012;
  const x = sim.x, y = sim.y;
  const direction = x < .35 ? 'left' : x > .65 ? 'right' : y < .35 ? 'up' : y > .65 ? 'down' : 'center';
  return { face: Date.now() - sim.seen < 4000 || !!stream, x, y, blink, direction, fps: 30 };
}

/* ---------- main loop: read eye data, show it ---------- */
async function tick() {
  if (!running) return;
  const d = demo ? demoData() : await api('/api/eye');
  if (!d) { setState('bad', 'Connection lost', 'Server not answering'); return; }
  st.ticks++; if (d.face) st.faceOn++;
  if (demo) { if (d.blink && !last.blink) st.blinks++; }
  else { st.blinks = d.blinks ?? st.blinks; if (d.clicks != null && d.clicks > st.clicks) { st.bucket += d.clicks - st.clicks; st.clicks = d.clicks; beep(); } }
  last = d;

  if (d.face) setState('ok', 'Tracking', 'Eyes detected — looking ' + d.direction);
  else setState('warn', 'Looking for you', 'Face the camera, light on your face');
  dot($('#eyeDot'), d.face ? 'ok' : 'warn'); $('#eyeTxt').textContent = d.face ? 'Tracking' : 'No face';
  $('#fpsChip').textContent = Math.round(d.fps || 0) + ' fps';

  const gp = $('#gp'); gp.style.left = (d.x * 100) + '%'; gp.style.top = (d.y * 100) + '%';
  gp.style.opacity = d.face ? 1 : .25;
  const p = $('#pupil'), p2 = $('#pupil2');
  const off = `translate(${(d.x - .5) * 60}px,${(d.y - .5) * 40}px)`; p.style.transform = p2.style.transform = off;

  const pct = Math.round(st.faceOn / st.ticks * 100);
  $('#focusPct').textContent = pct + '%';
  $('#focusRing').style.strokeDashoffset = 327 - 327 * pct / 100;

  if (st.ticks % 10 === 0) renderStats();
  if (st.ticks % 100 === 0) { st.hist.push(st.bucket); st.bucket = 0; renderBars(); }
  renderLive(d);
}

function renderLive(d) {
  $('#live').innerHTML = [
    ['Gaze X', Math.round(d.x * 100) + '%'], ['Gaze Y', Math.round(d.y * 100) + '%'],
    ['Direction', d.direction], ['Eyes', d.blink ? 'Blink' : d.face ? 'Open' : '—']
  ].map(([k, v]) => `<div><span class="lbl">${k}</span><b>${v}</b></div>`).join('');
}
function renderStats() {
  const s = (Date.now() - t0) / 1000;
  $('#sClicks').textContent = st.clicks; $('#sKeys').textContent = st.keys; $('#sBlinks').textContent = st.blinks;
  $('#sBpm').textContent = (s > 5 ? Math.round(st.blinks / s * 60) : 0) + ' per minute';
  $('#sTime').textContent = `${s / 60 | 0}:${String(s % 60 | 0).padStart(2, '0')}`;
  $('#sState').textContent = running ? 'recording' : 'stopped';
  $('#clock').textContent = fmt(s);
}
function renderBars() {
  const h = [...st.hist.slice(-29), st.bucket], n = 30, mx = Math.max(3, ...h);
  const pad = Array(Math.max(0, n - h.length)).fill(0);
  $('#bars').innerHTML = [...pad, ...h].map((v, i) =>
    `<i class="${i === n - 1 && running ? 'now' : v ? 'has' : ''}" style="height:${v / mx * 100}%" title="${v} clicks"></i>`).join('');
}

/* every click on the page counts (the mouse module clicks for real; in demo, you do) */
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  b.classList.remove('fired'); void b.offsetWidth; b.classList.add('fired');
  if (running && demo) { st.clicks++; st.bucket++; beep(); renderStats(); }
}, true);

/* ---------- settings ---------- */
const OPTS = [
  { g: 'Eye tracking', k: 'sensitivity', t: 'Eye tracking sensitivity', d: 'How far the cursor moves for a small eye movement', min: 1, max: 10, step: 1, f: v => v + ' / 10' },
  { g: 'Eye tracking', k: 'cursor_speed', t: 'Cursor speed', d: 'Higher is faster, lower is smoother', min: 1, max: 10, step: 1, f: v => v + ' / 10' },
  { g: 'Clicking', k: 'dwell_time', t: 'Dwell time', d: 'How long to look at something before it clicks', min: 300, max: 3000, step: 100, f: v => (v / 1000).toFixed(1) + ' s' },
  { g: 'Clicking', k: 'click_method', t: 'Click method', d: 'Look and hold, blink, or either', seg: [['dwell', 'Dwell'], ['blink', 'Blink'], ['both', 'Both']] },
  { g: 'Clicking', k: 'sound', t: 'Sound', d: 'Play a tick on every click', tog: 1 },
];
function renderPrefs() {
  const groups = [...new Set(OPTS.map(o => o.g))];
  $('#prefs').innerHTML = groups.map(g => `<div class="card grp"><h3>${g}</h3>${OPTS.filter(o => o.g === g).map(o => {
    const v = S[o.k];
    let ctl;
    if (o.seg) ctl = `<div class="seg">${o.seg.map(([val, l]) => `<button data-k="${o.k}" data-v="${val}" class="${v === val ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    else if (o.tog) ctl = `<button class="tg" data-k="${o.k}" data-tog aria-pressed="${!!v}"><span class="sw"></span></button>`;
    else ctl = `<div class="step"><button data-k="${o.k}" data-d="-1" aria-label="Less">−</button><output>${o.f(v)}</output><button data-k="${o.k}" data-d="1" aria-label="More">+</button></div>`;
    const meter = o.min != null ? `<div class="meter"><i style="width:${(v - o.min) / (o.max - o.min) * 100}%"></i></div>` : '';
    return `<div class="opt"><div><b>${o.t}</b><small>${o.d}</small></div>${ctl}${meter}</div>`;
  }).join('')}</div>`).join('');
}
$('#prefs').addEventListener('click', e => {
  const b = e.target.closest('button[data-k]'); if (!b) return;
  const o = OPTS.find(x => x.k === b.dataset.k);
  if (b.dataset.d) S[o.k] = Math.min(o.max, Math.max(o.min, S[o.k] + o.step * +b.dataset.d));
  else if (b.dataset.v) S[o.k] = b.dataset.v;
  else if ('tog' in b.dataset) S[o.k] = !S[o.k];
  renderPrefs(); push(false);
});
let pt;
function push(loud) {
  try { localStorage.setItem('iris.settings', JSON.stringify(S)); } catch (e) {}
  clearTimeout(pt);
  pt = setTimeout(async () => {
    const r = await api('/api/settings', S);
    if (loud) toast(r ? 'Settings saved and sent to the tracker' : 'Saved on this device (server offline)');
  }, loud ? 0 : 400);
}
$('#saveBtn').addEventListener('click', () => push(true));
$('#resetBtn').addEventListener('click', () => { S = { ...DEF }; renderPrefs(); push(true); });

/* ---------- virtual keyboard ---------- */
const L = {
  en: [['q','w','e','r','t','y','u','i','o','p'], ['a','s','d','f','g','h','j','k','l'], ['⇧','z','x','c','v','b','n','m','⌫']],
  ar: [['ض','ص','ث','ق','ف','غ','ع','ه','خ','ح','ج'], ['ش','س','ي','ب','ل','ا','ت','ن','م','ك','ط'], ['ئ','ء','ؤ','ر','ى','ة','و','ز','ظ','د','⌫']],
  num: [['1','2','3','4','5','6','7','8','9','0'], ['@','#','-','/',':',';','(',')','"'], ['.',',','?','!',"'",'+','=','%','⌫']],
};
const WORDS = {
  en: 'the I you yes no please thank thanks help hello hi water food need want go come home good bad more stop call doctor family friend today tomorrow now later where what when how why who can tired pain okay love sorry bathroom hungry thirsty cold hot medicine sleep open close turn light music phone message mom dad'.split(' '),
  ar: 'أنا أنت نعم لا من فضلك شكرا مساعدة مرحبا ماء أكل عايز محتاج تعال البيت كويس تعبان وجع دكتور دواء النهارده بكره دلوقتي فين إيه امتى ليه ازاي حمام جعان عطشان برد حر نوم افتح اقفل النور ماما بابا اتصل'.split(' '),
};
const PHR = ['Yes', 'No', 'Thank you', 'I need help', 'I am tired', 'نعم', 'لا', 'شكرا', 'محتاج مساعدة'];
let lang = 'en', mode = 'en', shift = false, text = '';
function renderKeys() {
  const rows = L[mode];
  const fnRow = [['123', mode === 'num' ? 'ABC' : '123', 'fn'], ['space', 'space', ''], ['.', '.', 'fn'], ['clear', 'Clear', 'fn'], ['enter', '↵', 'big']];
  $('#keys').innerHTML = rows.map(r => `<div class="row" style="--n:${r.length}">${r.map(k => {
    const c = k === '⌫' || k === '⇧' ? 'fn' + (k === '⇧' && shift ? ' on' : '') : '';
    const lab = shift && k.length === 1 && mode === 'en' ? k.toUpperCase() : k;
    return `<button class="key ${c}" data-key="${k}">${lab}</button>`;
  }).join('')}</div>`).join('') +
    `<div class="row" style="grid-template-columns:1.2fr 4fr 1fr 1.2fr 1.4fr">${fnRow.map(([k, l, c]) => `<button class="key ${c}" data-key="${k}">${l}</button>`).join('')}</div>`;
}
function renderText() {
  $('#text').textContent = text;
  const cur = (text.match(/[^\s]*$/) || [''])[0].toLowerCase();
  const pool = /[؀-ۿ]/.test(cur) || lang === 'ar' ? WORDS.ar : WORDS.en;
  const list = cur ? pool.filter(w => w.toLowerCase().startsWith(cur) && w.toLowerCase() !== cur).slice(0, 4) : [];
  $('#sug').innerHTML = list.map(w => `<button data-w="${w}">${w}</button>`).join('');
}
function type(k) {
  if (k === '⌫') text = text.slice(0, -1);
  else if (k === '⇧') { shift = !shift; renderKeys(); return; }
  else if (k === '123') { mode = mode === 'num' ? lang : 'num'; renderKeys(); return; }
  else if (k === 'space') text += ' ';
  else if (k === 'enter') text += '\n';
  else if (k === 'clear') text = '';
  else { text += shift && mode === 'en' ? k.toUpperCase() : k; if (shift) { shift = false; renderKeys(); } }
  st.keys++; $('#sKeys').textContent = st.keys; renderText();
}
$('#keys').addEventListener('click', e => { const b = e.target.closest('[data-key]'); if (b) type(b.dataset.key); });
$('#sug').addEventListener('click', e => {
  const b = e.target.closest('[data-w]'); if (!b) return;
  text = text.replace(/[^\s]*$/, b.dataset.w + ' '); st.keys++; renderText();
});
$('#phrases').innerHTML = PHR.map(p => `<button data-p="${p}" dir="auto">${p}</button>`).join('');
$('#phrases').addEventListener('click', e => {
  const b = e.target.closest('[data-p]'); if (!b) return;
  text += (text && !/\s$/.test(text) ? ' ' : '') + b.dataset.p + ' '; renderText();
});
$('#langBtn').addEventListener('click', () => {
  lang = lang === 'en' ? 'ar' : 'en'; mode = lang; shift = false;
  $('#langBtn').textContent = lang === 'en' ? 'عربي' : 'English'; renderKeys(); renderText();
});
$('#speakBtn').addEventListener('click', () => {
  if (!text.trim()) { toast('Type something first'); return; }
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = /[؀-ۿ]/.test(text) ? 'ar-EG' : 'en-US';
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  } catch (e) { toast('Speech is not available in this browser'); }
});
$('#copyBtn').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(text); toast('Copied'); } catch (e) { toast('Copy blocked by the browser'); }
});

/* ---------- shortcuts ---------- */
addEventListener('keydown', e => {
  if (e.target.matches('input,textarea')) return;
  const k = e.key.toLowerCase();
  if (k === 's') toggle(); else if (k === 'k') go('keys'); else if (k === 'h') go('dash');
});

/* ---------- boot ---------- */
renderPrefs(); renderKeys(); renderText(); renderBars(); renderLive(last);
check().then(async () => {
  if (online) { const s = await api('/api/settings'); if (s && !s.error) { Object.assign(S, s); renderPrefs(); } }
});
setInterval(() => { if (!running) check(); }, 5000);
}
