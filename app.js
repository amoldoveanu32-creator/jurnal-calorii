import * as C from './calc.js';
import * as db from './db.js';
import * as off from './off.js';
import * as scanner from './scanner.js';

const $ = s => document.querySelector(s);
const view = $('#view'), sheet = $('#sheet');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const fmt = (n, d = 0) => Number(n).toLocaleString('ro-RO', { maximumFractionDigits: d });
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const val = n => n === null || n === undefined ? '' : String(n).replace('.', ',');

const S = { tab: 'day', date: C.dayKey(), q: '', limit: 30, open: new Set() }; // open: mesele desfășurate
let foods = new Map(), entries = [], profile = null, targets = [];
let act = {};          // acțiunile foii deschise
let cam = null, token = 0; // token: ignoră răspunsurile sosite după închiderea foii

async function load() {
  foods = new Map((await db.all('foods')).map(f => [f.id, f]));
  entries = await db.all('entries');
  const kv = new Map((await db.all('kv')).map(x => [x.id, x.value]));
  profile = kv.get('profile') || null;
  targets = kv.get('targets') || [];
}
const ofDay = key => entries.filter(e => e.date === key).sort((a, b) => a.ts - b.ts);
function dayName(key, long) {
  const today = C.dayKey();
  if (key === today) return 'Azi';
  if (key === C.shiftDay(today, -1)) return 'Ieri';
  if (key === C.shiftDay(today, 1)) return 'Mâine';
  const o = { weekday: long ? 'long' : 'short', day: 'numeric', month: long ? 'long' : 'short' };
  if (key.slice(0, 4) !== today.slice(0, 4)) o.year = 'numeric';
  const s = C.toDate(key).toLocaleDateString('ro-RO', o);
  return s[0].toUpperCase() + s.slice(1);
}
// Masa propusă la scanare: cea la care ai adăugat ultima dată, iar azi, după 90 de minute, următoarea.
function mealNow(date) {
  const last = ofDay(date).pop();
  if (!last) return 0;
  const later = date === C.dayKey() && Date.now() - last.ts > 90 * 60000;
  return Math.min(C.MEALS.length - 1, last.meal + (later ? 1 : 0));
}

let toastTimer;
function toast(msg, label, fn) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>${label ? `<button>${esc(label)}</button>` : ''}`;
  if (label) t.querySelector('button').onclick = () => { t.className = ''; fn(); };
  t.className = 'on'; clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = ''; }, label ? 6000 : 2800);
}

/* ---------- Ecrane ---------- */
// Inel de progres: capătul rotund dispare la 0, iar peste țintă rămâne plin.
function ring(size, stroke, part, color, label, inside = '') {
  const r = (size - stroke) / 2, len = 2 * Math.PI * r, on = Math.min(1, Math.max(0, part)) * len, m = size / 2;
  const circle = (c, extra = '') => `<circle cx="${m}" cy="${m}" r="${r}" fill="none" stroke="${c}" stroke-width="${stroke}" ${extra}/>`;
  return `<svg class="ring" role="img" aria-label="${esc(label)}" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${circle('var(--track)')}${on > 0
    ? circle(`var(--${color})`, `stroke-linecap="round" stroke-dasharray="${on} ${len}" transform="rotate(-90 ${m} ${m})"`) : ''}${inside}</svg>`;
}
function dayView() {
  const today = C.dayKey(), list = ofDay(S.date), t = C.totals(list), g = C.targetFor(targets, S.date), future = S.date > today;
  const kcal = Math.round(t.kcal), left = g ? g.kcal - kcal : null, over = left < 0, done = future ? 'planificate' : 'mâncate';
  const name = dayName(S.date, true), near = [today, C.shiftDay(today, -1), C.shiftDay(today, 1)].includes(S.date);
  const full = C.toDate(S.date).toLocaleDateString('ro-RO', { weekday: 'long', day: 'numeric', month: 'long' });
  const macro = (k, label, color) => `<div>${ring(76, 8, g?.[k] ? t[k] / g[k] : 0, color, `${label}: ${fmt(t[k])}${g ? ` din ${fmt(g[k])}` : ''} grame`,
    `<text x="38" y="45" text-anchor="middle">${fmt(t[k])}</text>`)}<b>${label}</b><span class="small dim">${g ? `din ${fmt(g[k])} g` : 'grame'}</span></div>`;
  return `<div class="datebar"><button data-act="prev" aria-label="Ziua anterioară">${CHEV('M15 5l-7 7 7 7')}</button>
      <div><h1><button class="pickdate" data-act="calendar" aria-haspopup="dialog" title="Deschide calendarul"><span>${esc(name)} ${CHEV('M6 9l6 6 6-6')}</span>${near ? `<span class="small dim">${esc(full)}</span>` : ''}</button></h1>${S.date !== today ? `<button class="link small" data-act="today">Înapoi la azi</button>` : ''}</div>
      <button data-act="next" aria-label="Ziua următoare">${CHEV('M9 5l7 7-7 7')}</button></div>
    <section class="summary"><div class="main">${ring(236, 24, g ? t.kcal / g.kcal : 0, over ? 'bad' : 'go', g ? `${kcal} din ${g.kcal} kcal ${done}` : `${kcal} kcal ${done}`)}
      <div><span class="left${over ? ' bad' : ''}">${fmt(g ? Math.abs(left) : kcal)}</span><span>${g ? (over ? 'kcal peste țintă' : 'kcal rămase') : `kcal ${done}`}</span></div></div>
      <p class="dim small">${g ? `${fmt(kcal)} din ${fmt(g.kcal)} kcal ${done}` : '<button class="link" data-tab="profile">Completează profilul pentru o țintă</button>'}</p>
      <div class="macros">${macro('p', 'Proteine', 'p')}${macro('c', 'Carbo.', 'c')}${macro('f', 'Grăsimi', 'f')}</div></section>
    ${C.MEALS.map((meal, i) => {
      const m = list.filter(e => e.meal === i), open = m.length > 0 && S.open.has(i);
      return `<section class="meal"><div class="row"><button class="mhead" ${m.length ? `data-act="toggle" aria-expanded="${open}"` : 'data-act="add"'} data-meal="${i}">
        <span><b>${meal}</b><small>${m.length ? m.map(e => esc(e.name)).join(', ') : 'Adaugă'}</small></span>${m.length ? `<b>${fmt(C.totals(m).kcal)}</b>` : ''}</button>
        <button class="plus" data-act="dots" data-meal="${i}" aria-label="Opțiuni pentru ${meal}">${CHEV('M12 5.5v.01M12 12v.01M12 18.5v.01')}</button>        <button class="plus" data-act="add" data-meal="${i}" aria-label="Adaugă la ${meal}">${CHEV('M12 5v14M5 12h14')}</button></div>${open ? m.map(entryRow).join('') : ''}</section>`;
    }).join('')}`;
}
const CHEV = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const QUICK = 'Adăugare rapidă';
const amount = e => e.quick ? '' : fmt(e.grams, 1) + ' g';
function entryRow(e) {
  const n = C.nutrition(e.per100, e.grams);
  return `<button class="item" data-act="entry" data-id="${esc(e.id)}"><span>${esc(e.name)}<small>${[amount(e), esc(e.brand), `P ${fmt(n.p)} C ${fmt(n.c)} G ${fmt(n.f)}`].filter(Boolean).join(' · ')}</small></span><b>${fmt(n.kcal)}</b></button>`;
}
const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function dayRow(d) {
    const t = C.totals(entries.filter(e => e.date === d)), g = C.targetFor(targets, d), over = g && t.kcal > g.kcal;
    return `<button class="item" data-act="goto" data-date="${d}"><span style="flex:1">${esc(dayName(d))}<small>P ${fmt(t.p)} · C ${fmt(t.c)} · G ${fmt(t.f)} g</small>
      ${g ? `<div class="bar"><i style="width:${Math.min(100, t.kcal / g.kcal * 100)}%;background:var(--${over ? 'bad' : 'go'})"></i></div>` : ''}</span><b>${fmt(t.kcal)} kcal</b></button>`;
}
function historyBody() {
  const q = plain(S.q.trim());
  if (q) {
    const hits = entries.filter(e => plain(e.name + ' ' + e.brand).includes(q)).sort((a, b) => b.date.localeCompare(a.date) || b.ts - a.ts);
    if (!hits.length) return `<p class="dim">Nu ai înregistrat nimic cu acest nume.</p>`;
    return `<p class="dim small">${hits.length === 1 ? 'O înregistrare' : fmt(hits.length) + ' înregistrări'}${hits.length > 100 ? ', cele mai noi 100' : ''}</p><div class="panel list">${hits.slice(0, 100).map(e =>
      `<button class="item" data-act="goto" data-date="${e.date}"><span>${esc(e.name)}<small>${esc(dayName(e.date))} · ${C.MEALS[e.meal]}${e.quick ? '' : ' · ' + amount(e)}</small></span><b>${fmt(C.nutrition(e.per100, e.grams).kcal)}</b></button>`).join('')}</div>`;
  }
  const all = [...new Set(entries.map(e => e.date))].sort(), today = C.dayKey();
  const plan = all.filter(d => d > today), days = all.filter(d => d <= today).reverse();
  if (!all.length) return `<p class="dim">Zilele apar aici după ce adaugi primul aliment.</p>`;
  const from = C.shiftDay(C.dayKey(), -7), week = days.filter(d => d >= from && d < C.dayKey());
  const avg = week.length ? C.totals(entries.filter(e => week.includes(e.date))) : null;
  return `${avg ? `<div class="panel"><p class="dim small">Media zilelor înregistrate din ultimele 7 (fără azi)</p><p><b>${fmt(avg.kcal / week.length)} kcal</b> · P ${fmt(avg.p / week.length)} · C ${fmt(avg.c / week.length)} · G ${fmt(avg.f / week.length)} g</p></div>` : ''}
    ${plan.length ? `<h2>Planificate</h2><div class="panel list">${plan.map(dayRow).join('')}</div><h2>Până azi</h2>` : ''}
    ${days.length ? `<div class="panel list">${days.slice(0, S.limit).map(dayRow).join('')}</div>` : '<p class="dim">Încă nimic.</p>'}${days.length > S.limit ? '<button class="btn alt" data-act="more">Arată zile mai vechi</button>' : ''}`;
}
const historyView = () => `<div class="stack"><h1>Istoric</h1><input type="search" id="hq" placeholder="Caută ce ai mâncat" aria-label="Caută în istoric" value="${esc(S.q)}"><div id="hist" class="stack">${historyBody()}</div></div>`;

const opts = (list, cur) => list.map(([v, l, x]) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${l}${x ? ` (${x})` : ''}</option>`).join('');
function profileView() {
  const p = profile || { sex: '', birth: '', height: null, weight: null, activity: 1.375, rate: 0, manualKcal: null };
  // Profilurile vechi aveau procente: pornim de la aceleași ținte, transformate în grame.
  const g = p.grams || (profile ? C.computeTarget({ ...p, mode: 'auto' }) : { p: null, c: null, f: null });
  return `<div class="stack"><h1>Profil</h1><form id="pf" class="panel stack" novalidate>
    <div class="two"><label>Sex<select name="sex">${opts([['', 'Alege'], ['m', 'Bărbat'], ['f', 'Femeie']], p.sex)}</select></label>
      <label>Data nașterii<input type="date" name="birth" value="${esc(p.birth)}" max="${C.dayKey()}"></label></div>
    <div class="two"><label>Înălțime (cm)<input name="height" inputmode="decimal" value="${val(p.height)}"></label>
      <label>Greutate (kg)<input name="weight" inputmode="decimal" value="${val(p.weight)}"></label></div>
    <label>Activitate<select name="activity">${opts(C.ACTIVITY, p.activity)}</select></label>
    <label>Obiectiv<select name="rate">${opts(C.RATES, p.rate)}</select></label>
    <label>Ținta zilnică<select name="mode">${opts([['grams', 'Aleg eu gramele de macronutrienți'], ['auto', 'Calculată din datele mele']], p.mode || 'grams')}</select></label>
    <div class="three" id="gbox"><label>Proteine (g)<input name="gp" inputmode="decimal" autocomplete="off" value="${val(g.p)}"></label>
      <label>Carbo. (g)<input name="gc" inputmode="decimal" autocomplete="off" value="${val(g.c)}"></label>
      <label>Grăsimi (g)<input name="gf" inputmode="decimal" autocomplete="off" value="${val(g.f)}"></label></div>
    <label id="mbox">Altă țintă de calorii (opțional)<input name="manual" inputmode="numeric" placeholder="calculată automat" value="${val(p.manualKcal)}"></label>
    <div id="calc" class="stack" aria-live="polite"></div>
    <button class="btn">Salvează profilul</button></form>
    <section class="panel stack"><h2>Alimentele mele</h2><p class="small dim">Adaugă dintr-odată mai multe alimente, dintr-o listă.</p><button class="btn alt" data-act="list">Lipește o listă</button></section>
    <section class="panel stack"><h2>Copie de siguranță</h2><p class="small dim">Jurnalul există doar pe acest dispozitiv. Salvează din când în când un fișier.</p>
      <div class="two"><button class="btn alt" data-act="export">Exportă</button><label class="btn alt file">Importă<input type="file" id="imp" accept="application/json,.json"></label></div></section>
    <p class="small dim">Date despre produse: Open Food Facts (ODbL). Pot conține greșeli; eticheta are prioritate.</p></div>`;
}
function readProfile() {
  const d = new FormData($('#pf')), n = k => C.num(d.get(k)), mode = d.get('mode'), manual = String(d.get('manual')).trim();
  const p = { sex: d.get('sex'), birth: d.get('birth'), height: n('height'), weight: n('weight'), activity: Number(d.get('activity')), rate: Number(d.get('rate')),
    mode, grams: { p: n('gp'), c: n('gc'), f: n('gf') }, split: profile?.split || C.SPLIT, manualKcal: manual ? n('manual') : null };
  const g = Object.values(p.grams), full = g.every(x => x !== null);
  let body = '', err = '';
  if (!p.sex) body = 'Alege sexul: formula îl folosește.';
  else if (!p.birth || C.ageOn(p.birth, C.dayKey()) < 10 || C.ageOn(p.birth, C.dayKey()) > 110) body = 'Verifică data nașterii.';
  else if (!(p.height >= 100 && p.height <= 250)) body = 'Înălțimea trebuie să fie între 100 și 250 cm.';
  else if (!(p.weight >= 25 && p.weight <= 350)) body = 'Greutatea trebuie să fie între 25 și 350 kg.';
  if (mode === 'grams') {
    if (!full) err = 'Scrie gramele pentru proteine, carbohidrați și grăsimi.';
    else if (C.kcalOf(p.grams) < 500 || C.kcalOf(p.grams) > 10000) err = `Gramele dau ${fmt(C.kcalOf(p.grams))} kcal. Ținta trebuie să fie între 500 și 10.000.`;
  } else if (manual && !(p.manualKcal >= 500 && p.manualKcal <= 10000)) err = 'Ținta de calorii trebuie să fie între 500 și 10.000 kcal.';
  if (!full) p.grams = null;
  return { p, body, err: body || err, target: err };
}
function showCalc() {
  const { p, body, target } = readProfile(), el = $('#calc'), grams = p.mode === 'grams';
  $('#gbox').hidden = !grams; $('#mbox').hidden = grams;
  const t = body || (target && !grams) ? null : C.computeTarget(p.grams ? p : { ...p, mode: 'auto', manualKcal: null });
  const kcal = grams ? (p.grams ? C.kcalOf(p.grams) : null) : t?.kcal;
  const a = t?.advice, same = a && p.grams && ['p', 'c', 'f'].every(k => p.grams[k] === a[k]);
  const pace = t && Math.abs(t.weekly) >= 0.05 ? `, adică aproximativ ${t.weekly < 0 ? 'minus' : 'plus'} ${fmt(Math.abs(t.weekly), 1)} kg pe săptămână` : ', deci te menții';
  el.innerHTML = `${kcal != null ? `<div><p class="big">${fmt(kcal)} kcal</p><p class="small dim">${grams ? 'pe zi, calculate din gramele tale' : `pe zi · P ${t.p} g · C ${t.c} g · G ${t.f} g`}</p></div>` : ''}
    ${body || target ? `<p class="small dim">${body || target}</p>` : `<p class="small dim">Consum estimat ${fmt(t.tdee)} kcal${pace}.</p>`}
    ${t && kcal != null && t.low ? '<p class="small bad">Ținta e foarte mică. Alege una mai mare sau vorbește cu un medic.</p>' : ''}
    ${t && t.age < 18 ? '<p class="small bad">Formula este pentru adulți. Sub 18 ani, recomandarea rămâne la menținere.</p>' : ''}
    ${grams && a && !same ? `<button type="button" class="btn alt" data-act="advice" data-p="${a.p}" data-c="${a.c}" data-f="${a.f}">Folosește recomandarea: P ${a.p} · C ${a.c} · G ${a.f}</button>` : ''}`;
}
function render() {
  view.innerHTML = { day: dayView, history: historyView, profile: profileView }[S.tab]();
  document.querySelectorAll('nav [data-tab]').forEach(b => b.dataset.tab === S.tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  if (S.tab === 'profile') showCalc();
}

/* ---------- Foi ---------- */
function openSheet(html, actions = {}) {
  cam?.stop(); cam = null; token++;
  act = actions;
  sheet.innerHTML = `<div class="sheet">${html}</div>`;
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
  return token;
}
const clean = () => { cam?.stop(); cam = null; token++; act = {}; sheet.innerHTML = ''; };
const closeSheet = () => { sheet.close(); clean(); };
sheet.addEventListener('close', () => { if (!sheet.open) clean(); }); // evenimentul vine târziu; foaia poate fi deja redeschisă
sheet.addEventListener('click', e => { if (e.target === sheet) closeSheet(); });
const head = t => `<div class="row"><h2>${esc(t)}</h2><button class="link" data-act="close">Închide</button></div>`;
const ctx = meal => { const date = S.tab === 'day' ? S.date : C.dayKey(); return { date, meal: meal ?? mealNow(date) }; };

function foodRow(f) {
  return `<button class="item" data-act="pick" data-id="${esc(f.id)}"><span>${esc(f.name)}<small>${f.brand ? esc(f.brand) + ' · ' : ''}la 100 g: P ${fmt(f.per100.p, 1)} C ${fmt(f.per100.c, 1)} G ${fmt(f.per100.f, 1)}</small></span><b>${fmt(f.per100.kcal)}</b></button>`;
}
function addSheet(c) {
  const found = new Map();
  const recent = [...foods.values()].sort((a, b) => (b.used || 0) - (a.used || 0));
  const tk = openSheet(`${head('Adaugă la ' + C.MEALS[c.meal].toLowerCase())}
    <button class="btn" data-act="scanHere">Scanează codul de bare</button>
    <button class="btn alt" data-act="quick">Adăugare rapidă: doar macronutrienții</button>
    <form id="sf" class="stack"><input type="search" id="fq" placeholder="Caută un aliment" aria-label="Caută un aliment" autocomplete="off"></form>
    <div id="res" class="list"></div><button class="btn alt" data-act="new">Aliment nou, cu valorile tale</button>`, {
    scanHere: () => scanSheet(c), quick: () => quickSheet(c), new: () => foodForm({ name: $('#fq').value.trim() }, c),
    pick: b => portionSheet(foods.get(b.dataset.id) || found.get(b.dataset.id), c), online: () => online(),
  });
  const local = () => {
    const q = plain($('#fq').value.trim());
    const hits = recent.filter(f => plain(f.name + ' ' + f.brand).includes(q)).slice(0, 20);
    $('#res').innerHTML = hits.map(foodRow).join('') + (q.length > 1 ? `<button class="item link" data-act="online">Caută „${esc($('#fq').value.trim())}” online</button>` : hits.length ? '' : '<p class="dim small">Alimentele folosite apar aici.</p>');
  };
  let seq = 0;
  const online = async () => {
    const q = $('#fq').value.trim(), my = ++seq; if (q.length < 2) return;
    $('#res').innerHTML = '<p class="dim">Caut…</p>';
    let html;
    try {
      const list = await off.byName(q);
      list.forEach(f => found.set(f.id, f));
      html = list.length ? list.map(foodRow).join('') : '<p class="dim">Niciun rezultat cu valori complete. Adaugă-l mai jos cu valorile de pe etichetă.</p>';
    } catch { html = '<p class="bad">Căutarea nu a mers. Verifică internetul.</p><button class="item link" data-act="online">Încearcă din nou</button>'; }
    if (tk === token && my === seq) $('#res').innerHTML = html;
  };
  $('#fq').oninput = () => { seq++; local(); };
  $('#sf').onsubmit = e => { e.preventDefault(); online(); };
  local();
}

async function scanSheet(c) {
  const tk = openSheet(`${head('Scanează codul de bare')}
    <div class="cam"><video playsinline muted></video></div><p id="ss" class="dim" role="status">Pornesc camera…</p>
    <div class="two"><button class="btn alt" data-act="torch" hidden>Lanternă</button><label class="btn alt file">Din poză<input type="file" id="ph" accept="image/*"></label></div>
    <form id="cf" class="row"><input id="cc" inputmode="numeric" placeholder="Sau scrie cifrele de sub cod" aria-label="Codul de bare" autocomplete="off"><button class="link">Caută</button></form>`, {
    torch: async b => { const on = b.dataset.on !== '1'; try { await cam?.torch(on); b.dataset.on = on ? '1' : ''; } catch { toast('Lanterna nu a pornit.'); } },
  });
  const status = m => { if (tk === token) $('#ss').textContent = m; };
  $('#cf').onsubmit = e => {
    e.preventDefault();
    const code = C.normalizeCode($('#cc').value);
    C.validCode(code) ? lookup(code, c) : status('Codul nu e corect. Verifică toate cele 8 sau 13 cifre.');
  };
  $('#ph').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    status('Citesc poza…');
    try { const code = await scanner.readImage(f); if (tk !== token) return; code ? lookup(code, c) : status('Nu văd un cod în poză. Încearcă mai aproape și cu lumină.'); }
    catch (err) { status('Nu am putut citi poza. ' + err.message); }
    e.target.value = '';
  };
  try {
    const s = await scanner.start($('.cam video'), code => { if (tk === token) lookup(code, c); }, err => status(err.message));
    if (tk !== token) { s.stop(); return; }
    cam = s; status('Ține codul în cadru, la 10-20 cm.');
    if (s.torch) sheet.querySelector('[data-act=torch]').hidden = false;
  } catch (err) {
    if (tk !== token) return;
    sheet.querySelector('.cam').hidden = true;
    status(err.name === 'NotAllowedError' ? 'Camera e blocată. Permite accesul din setările browserului sau scrie cifrele mai jos.'
      : err.name === 'NotFoundError' ? 'Nu găsesc o cameră. Alege o poză sau scrie cifrele.' : 'Camera nu a pornit. ' + err.message);
  }
}
async function lookup(code, c) {
  const mine = [...foods.values()].find(f => f.code === code);
  if (mine) return portionSheet(mine, c);
  const tk = openSheet(`${head('Caut produsul')}<p class="dim">Cod ${code}</p>`, { retry: () => lookup(code, c), manual: () => foodForm({ code }, c) });
  try {
    const f = await off.byCode(code);
    if (tk !== token) return;
    if (!f) return foodForm({ code }, c, /^2/.test(code) && code.length === 13
      ? 'Pare un cod intern de magazin (produs cântărit), care se schimbă la fiecare pachet. Completează valorile de pe etichetă.'
      : 'Produsul nu e în Open Food Facts. Completează valorile de pe etichetă o dată, apoi codul va fi recunoscut.');
    if (!off.isComplete(f)) return foodForm(f, c, 'Produs găsit, dar cu date incomplete sau suspecte. Completează de pe etichetă.');
    portionSheet(f, c);
  } catch {
    if (tk !== token) return;
    sheet.querySelector('.sheet').innerHTML = `${head('Nu am putut căuta produsul')}<p class="dim">Verifică internetul. Cod ${code}</p><button class="btn" data-act="retry">Încearcă din nou</button><button class="btn alt" data-act="manual">Completez eu valorile</button>`;
  }
}

function foodForm(f, c, note) {
  const x = f.per100 || {};
  openSheet(`${head(f.id ? 'Corectează alimentul' : 'Aliment nou')}${note ? `<p>${esc(note)}</p>` : ''}
    <form id="ff" class="stack" novalidate><label>Nume<input name="name" value="${esc(f.name)}" autocomplete="off"></label><label>Marcă (opțional)<input name="brand" value="${esc(f.brand)}" autocomplete="off"></label>
    <p class="dim small">Valori la 100 g sau 100 ml</p>
    <div class="two"><label>Calorii (kcal)<input name="kcal" inputmode="decimal" value="${val(x.kcal)}"></label><label>Proteine (g)<input name="p" inputmode="decimal" value="${val(x.p)}"></label>
      <label>Carbohidrați (g)<input name="c" inputmode="decimal" value="${val(x.c)}"></label><label>Grăsimi (g)<input name="f" inputmode="decimal" value="${val(x.f)}"></label></div>
    <label>O porție, în grame (opțional)<input name="serving" inputmode="decimal" value="${val(f.serving)}"></label>
    ${f.code ? `<p class="dim small">Cod de bare ${esc(f.code)}</p>` : ''}<p id="fe" class="bad small" role="alert"></p><button class="btn">Salvează și alege cantitatea</button></form>`);
  $('#ff').onsubmit = async e => {
    e.preventDefault();
    const d = new FormData(e.target), per100 = {}, name = d.get('name').trim(), fail = m => { $('#fe').textContent = m; };
    for (const k of ['kcal', 'p', 'c', 'f']) per100[k] = C.num(d.get(k));
    if (!name) return fail('Scrie un nume.');
    if (Object.values(per100).some(v => v === null)) return fail('Completează toate cele patru valori. Pune 0 unde e cazul.');
    if (per100.kcal > 950 || per100.p + per100.c + per100.f > 105) return fail('Valorile sunt prea mari pentru 100 g. Verifică eticheta.');
    const serving = C.num(d.get('serving'));
    if (d.get('serving').trim() && !serving) return fail('Porția trebuie să fie un număr de grame.');
    const food = { ...f, id: f.id || 'my:' + uid(), source: 'mine', name, brand: d.get('brand').trim(), per100, serving };
    try { await db.put('foods', food); } catch { return fail('Nu am putut salva pe dispozitiv.'); }
    foods.set(food.id, food); portionSheet(food, c);
  };
}

/* Listă de alimente lipită ca text. Doar adaugă: jurnalul și alimentele existente rămân neatinse. */
const LINE = 'Nume; Marcă; grame; kcal; carbohidrați; grăsimi; proteine';
function parseFoods(text) {
  const key = f => plain(f.name + '|' + f.brand), seen = new Set([...foods.values()].map(key)), out = { fresh: [], known: 0, bad: [] };
  text.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim() || plain(line.trim()).startsWith('nume;')) return;
    const p = line.split(';').map(s => s.trim()), n = p.slice(2).map(C.num);
    const [g, kcal, c, f, pr] = n, k = 100 / g;
    const per100 = { kcal: kcal * k, p: pr * k, c: c * k, f: f * k };
    if (p.length !== 7 || !p[0] || n.includes(null) || !(g > 0 && g <= 5000) || per100.kcal > 950 || per100.p + per100.c + per100.f > 105) return out.bad.push(i + 1);
    const food = { id: 'my:' + uid(), source: 'mine', name: p[0], brand: p[1], per100, serving: g };
    if (seen.has(key(food))) return out.known++;
    seen.add(key(food)); out.fresh.push(food);
  });
  return out;
}
function listSheet() {
  openSheet(`${head('Adaugă mai multe alimente')}<p class="dim small">Lipește lista, câte un aliment pe rând, cu valorile unei porții: ${LINE}. Jurnalul nu se schimbă.</p>
    <form id="lf" class="stack"><textarea id="lt" rows="7" aria-label="Lista de alimente" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Iaurt; Marca mea; 150; 95; 6; 5; 7"></textarea>
    <p id="li" class="small" aria-live="polite"></p><button class="btn" id="lo" disabled>Adaugă</button></form>`);
  let r;
  $('#lt').oninput = () => {
    r = parseFoods($('#lt').value);
    const n = r.fresh.length, msg = [];
    if (n) msg.push(n === 1 ? 'Un aliment nou.' : `${n} alimente noi.`);
    if (r.known) msg.push(`${r.known} deja în aplicație, ${r.known === 1 ? 'rămâne neschimbat' : 'rămân neschimbate'}.`);
    if (r.bad.length) msg.push(`Verifică ${r.bad.length === 1 ? 'rândul' : 'rândurile'} ${r.bad.join(', ')}.`);
    $('#li').textContent = msg.join(' '); $('#li').classList.toggle('bad', r.bad.length > 0);
    $('#lo').disabled = !n || r.bad.length > 0;
  };
  $('#lf').onsubmit = async ev => {
    ev.preventDefault();
    const add = r?.fresh || []; if (!add.length || r.bad.length) return; r = null;
    try { await db.putAll('foods', add); } catch { return toast('Nu am putut salva pe dispozitiv.'); }
    add.forEach(f => foods.set(f.id, f)); closeSheet(); toast(add.length === 1 ? 'Aliment adăugat.' : `${add.length} alimente adăugate.`);
  };
}

function portionSheet(f, c, entry) {
  if (!f) return;
  const start = entry?.grams ?? f.lastGrams ?? f.serving ?? 100;
  const chips = [...new Set([f.serving, f.lastGrams, 50, 100, 150, 200].filter(Boolean))].sort((a, b) => a - b);
  openSheet(`${head(f.name)}<p class="dim small">${f.brand ? esc(f.brand) + ' · ' : ''}${fmt(f.per100.kcal)} kcal la 100 g</p>
    ${!entry && f.source === 'off' && C.looksOff(f.per100) ? '<p class="bad small">Caloriile nu se potrivesc cu macronutrienții. Compară cu eticheta.</p>' : ''}
    <form id="gf" class="stack" novalidate><label>Cantitate (g sau ml)<input id="gr" inputmode="decimal" value="${val(start)}" autocomplete="off"></label>
    <div class="chips">${chips.map(g => `<button type="button" data-act="chip" data-g="${g}">${g === f.serving ? 'Porție ' : ''}${fmt(g, 1)} g</button>`).join('')}</div>
    <label>Masă<select id="ml">${opts(C.MEALS.map((m, i) => [i, m]), c.meal)}</select></label>
    <div aria-live="polite"><p class="big" id="pk"></p><p class="dim" id="pm"></p></div>
    <button class="btn" id="ok">${entry ? 'Salvează' : 'Adaugă în jurnal'}${!entry && c.date !== C.dayKey() ? ' · ' + esc(dayName(c.date)) : ''}</button></form>
    ${entry ? '<button class="link bad" data-act="remove">Șterge din jurnal</button>' : '<button class="link" data-act="fix">Corectează valorile</button>'}`, {
    chip: b => { $('#gr').value = val(b.dataset.g); show(); },
    fix: () => foodForm(f, c),
    remove: () => removeEntry(entry),
  });
  const show = () => {
    const g = C.num($('#gr').value), ok = g > 0 && g <= 5000, n = C.nutrition(f.per100, ok ? g : 0);
    $('#pk').textContent = fmt(n.kcal) + ' kcal';
    $('#pm').textContent = `Proteine ${fmt(n.p, 1)} g · Carbohidrați ${fmt(n.c, 1)} g · Grăsimi ${fmt(n.f, 1)} g`;
    $('#ok').disabled = !ok; return ok ? g : null;
  };
  $('#gr').oninput = show; $('#gr').onfocus = e => e.target.select(); show();
  let busy = false;
  $('#gf').onsubmit = async ev => {
    ev.preventDefault();
    const grams = show(); if (!grams || busy) return; busy = true;
    const meal = Number($('#ml').value);
    // Valorile se copiază în înregistrare: corecturile ulterioare nu schimbă istoricul.
    const e = entry ? { ...entry, grams, meal } : { id: uid(), ts: Date.now(), date: c.date, meal, foodId: f.id, name: f.name, brand: f.brand || '', grams, per100: { ...f.per100 } };
    try {
      await db.put('entries', e);
      if (!entry) { const u = { ...f, used: Date.now(), lastGrams: grams }; await db.put('foods', u); foods.set(u.id, u); }
    } catch { busy = false; return toast('Nu am putut salva pe dispozitiv.'); }
    entries = entries.filter(x => x.id !== e.id).concat(e);
    if (!entry) { S.tab = 'day'; S.date = c.date; }
    closeSheet(); render(); toast(entry ? 'Salvat.' : `Adăugat la ${C.MEALS[meal].toLowerCase()}.`);
  };
}

// Calendar pe luni; punctul marchează zilele cu mâncare înregistrată sau planificată.
function calendarSheet() {
  const today = C.dayKey(), full = new Set(entries.map(e => e.date));
  let month = S.date.slice(0, 7) + '-01';
  const step = n => { const d = C.toDate(month); d.setDate(1); d.setMonth(d.getMonth() + n); month = C.dayKey(d); draw(); };
  openSheet(`${head('Alege ziua')}<div id="cal"></div><button class="btn alt" data-act="pickday" data-d="${today}">Azi</button>`, {
    before: () => step(-1), after: () => step(1),
    pickday: b => { S.date = b.dataset.d; closeSheet(); render(); scrollTo(0, 0); },
  });
  const draw = () => {
    const first = C.toDate(month), blanks = (first.getDay() + 6) % 7, days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    const cells = Array.from({ length: days }, (_, i) => {
      const d = month.slice(0, 8) + String(i + 1).padStart(2, '0'), has = full.has(d);
      const label = C.toDate(d).toLocaleDateString('ro-RO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
      return `<button class="${[d === S.date && 'on', d === today && 'now', has && 'has'].filter(Boolean).join(' ')}" data-act="pickday" data-d="${d}" aria-label="${label}${has ? ', cu mâncare' : ''}" ${d === S.date ? 'aria-current="date"' : ''}>${i + 1}</button>`;
    }).join('');
    const focus = document.activeElement?.dataset?.act;
    $('#cal').innerHTML = `<div class="datebar"><button data-act="before" aria-label="Luna anterioară">${CHEV('M15 5l-7 7 7 7')}</button><div aria-live="polite"><b>${first.toLocaleDateString('ro-RO', { month: 'long', year: 'numeric' })}</b></div><button data-act="after" aria-label="Luna următoare">${CHEV('M9 5l7 7-7 7')}</button></div>
      <div class="cal">${['L', 'Ma', 'Mi', 'J', 'V', 'S', 'D'].map(x => `<span aria-hidden="true">${x}</span>`).join('')}${'<i></i>'.repeat(blanks)}${cells}</div>`;
    if (focus === 'before' || focus === 'after') $(`#cal [data-act=${focus}]`).focus();
  };
  draw();
}

/* Copierea unei mese în altă zi sau la altă masă */
const mealOf = (date, meal) => ofDay(date).filter(e => e.meal === meal);
function mealMenu(b) {
  const meal = Number(b.dataset.meal), here = { date: S.date, meal }, full = mealOf(here.date, meal).length > 0;
  openSheet(`${head(`${C.MEALS[meal]} · ${dayName(S.date)}`)}${full ? '<button class="btn" data-act="copy">Copiază la…</button>' : ''}<button class="btn${full ? ' alt' : ''}" data-act="from">Copiază de la…</button><button class="btn alt" data-act="more1">Adaugă un aliment</button>`,
    { copy: () => copySheet(here), from: () => copyFromSheet(here), more1: () => addSheet(here) });
}
// Pune copii independente ale alimentelor la ziua și masa cerute, cu anulare.
async function copyTo(list, to) {
  const now = Date.now(), made = list.map((e, i) => ({ ...e, ...to, per100: { ...e.per100 }, id: uid(), ts: now + i }));
  try { await db.putAll('entries', made); } catch { toast('Nu am putut copia.'); return false; }
  entries = entries.concat(made); closeSheet(); render();
  toast(`Copiat: ${dayName(to.date).toLowerCase()}, ${C.MEALS[to.meal].toLowerCase()}.`, 'Anulează', async () => {
    const ids = new Set(made.map(e => e.id));
    await db.delAll('entries', [...ids]); entries = entries.filter(e => !ids.has(e.id)); render();
  });
  return true;
}
const dayChips = days => `<div class="chips">${days.map(d => `<button type="button" data-act="day" data-d="${d}">${esc(dayName(d))}</button>`).join('')}</div>`;
function copySheet(from) {
  const list = mealOf(from.date, from.meal), today = C.dayKey(), tomorrow = C.shiftDay(today, 1);
  openSheet(`${head(`Copiază ${C.MEALS[from.meal].toLowerCase()} la…`)}<p class="dim small">${list.map(e => esc(e.name)).join(', ')} · ${fmt(C.totals(list).kcal)} kcal</p>
    <form id="kf" class="stack" novalidate><label>Ziua<input type="date" name="date" value="${from.date === today ? tomorrow : today}"></label>
    ${dayChips([C.shiftDay(today, -1), today, tomorrow])}
    <label>Masa<select name="meal">${opts(C.MEALS.map((m, i) => [i, m]), from.meal)}</select></label>
    <p id="ki" class="dim small" aria-live="polite"></p><button class="btn" id="ko">Copiază</button></form>`, { day: b => { form.date.value = b.dataset.d; show(); } });
  const form = $('#kf').elements;
  const show = () => {
    const date = form.date.value, meal = Number(form.meal.value), same = date === from.date && meal === from.meal;
    const there = date ? mealOf(date, meal).length : 0;
    $('#ki').textContent = !date ? 'Alege o zi.' : same ? 'E chiar masa pe care o copiezi. Alege altă zi sau altă masă.'
      : there ? `Acolo ${there === 1 ? 'e deja un aliment' : `sunt deja ${there} alimente`}. Cele copiate se adaugă lângă.` : `Se copiază la ${dayName(date, true).toLowerCase()}, ${C.MEALS[meal].toLowerCase()}.`;
    $('#ko').disabled = !date || same;
    return !date || same ? null : { date, meal };
  };
  $('#kf').oninput = show; show();
  let busy = false;
  $('#kf').onsubmit = async ev => {
    ev.preventDefault();
    const to = show(); if (!to || busy) return;
    busy = true; busy = await copyTo(list, to);
  };
}
// Invers: aduce în masa deschisă o masă din altă zi. Pornește de la cea mai apropiată zi anterioară cu mâncare.
function copyFromSheet(to) {
  const other = [...new Set(entries.map(e => e.date))].filter(d => d !== to.date).sort().reverse();
  const recent = other.filter(d => d < to.date).slice(0, 3);
  let busy = false;
  openSheet(`${head(`Copiază în ${C.MEALS[to.meal].toLowerCase()} de la…`)}<label>Ziua<input type="date" id="cd" value="${recent[0] || other[0] || C.shiftDay(to.date, -1)}"></label>
    ${recent.length ? dayChips(recent) : ''}<div id="cl" aria-live="polite"></div>`, {
    day: b => { $('#cd').value = b.dataset.d; show(); },
    take: async b => { if (busy) return; busy = true; busy = await copyTo(mealOf($('#cd').value, Number(b.dataset.meal)), to); },
  });
  const show = () => {
    const date = $('#cd').value;
    const rows = C.MEALS.map((name, i) => [name, i, date && !(date === to.date && i === to.meal) ? mealOf(date, i) : []]).filter(r => r[2].length);
    $('#cl').innerHTML = rows.length ? `<p class="dim small">Apasă pe masa pe care vrei să o copiezi.</p><div class="list">${rows.map(([name, i, list]) =>
      `<button class="item" data-act="take" data-meal="${i}"><span><b>${name}</b><small>${list.map(e => esc(e.name)).join(', ')}</small></span><b>${fmt(C.totals(list).kcal)}</b></button>`).join('')}</div>`
      : `<p class="dim">${date ? 'Nu e nicio masă de copiat în ziua asta. Alege altă zi.' : 'Alege o zi.'}</p>`;
  };
  $('#cd').oninput = show; show();
}

async function removeEntry(entry) {
  try { await db.del('entries', entry.id); } catch { return toast('Nu am putut șterge.'); }
  entries = entries.filter(e => e.id !== entry.id); closeSheet(); render();
  toast('Șters din jurnal.', 'Anulează', async () => { await db.put('entries', entry); entries.push(entry); render(); });
}
// Fără aliment: doar macronutrienții mâncați, caloriile rezultă. Se păstrează ca „100 g” cu exact aceste valori.
function quickSheet(c, entry) {
  const x = entry?.per100 || {}, name = entry && entry.name !== QUICK ? entry.name : '';
  openSheet(`${head(QUICK)}<p class="dim small">Scrie câte grame ai mâncat din fiecare. Ce lași gol se socotește 0.</p>
    <form id="qf" class="stack" novalidate><div class="three"><label>Carbo. (g)<input name="c" inputmode="decimal" autocomplete="off" value="${val(x.c)}"></label>
      <label>Grăsimi (g)<input name="f" inputmode="decimal" autocomplete="off" value="${val(x.f)}"></label>
      <label>Proteine (g)<input name="p" inputmode="decimal" autocomplete="off" value="${val(x.p)}"></label></div>
    <div aria-live="polite"><p class="big" id="qk"></p><p id="qe" class="bad small"></p></div>
    <label>Masă<select name="meal">${opts(C.MEALS.map((m, i) => [i, m]), c.meal)}</select></label>
    <label>Nume (opțional)<input name="name" maxlength="80" autocomplete="off" placeholder="de exemplu: restaurant" value="${esc(name)}"></label>
    <button class="btn" id="qo">${entry ? 'Salvează' : 'Adaugă în jurnal'}${!entry && c.date !== C.dayKey() ? ' · ' + esc(dayName(c.date)) : ''}</button></form>
    ${entry ? '<button class="link bad" data-act="remove">Șterge din jurnal</button>' : ''}`, { remove: () => removeEntry(entry) });
  const form = $('#qf').elements;
  const show = () => {
    const g = {}; let bad = false;
    for (const k of ['p', 'c', 'f']) { const t = form[k].value.trim(); g[k] = t ? C.num(t) : 0; if (g[k] === null || g[k] > 1000) bad = true; }
    g.kcal = bad ? 0 : C.kcalOf(g);
    $('#qk').textContent = fmt(g.kcal) + ' kcal';
    $('#qe').textContent = bad ? 'Folosește numere între 0 și 1000.' : '';
    $('#qo').disabled = bad || !g.kcal;
    return bad || !g.kcal ? null : g;
  };
  $('#qf').oninput = show; show();
  if (!entry) form.c.focus();
  let busy = false;
  $('#qf').onsubmit = async ev => {
    ev.preventDefault();
    const per100 = show(); if (!per100 || busy) return; busy = true;
    const meal = Number(form.meal.value), rest = { meal, per100, name: form.name.value.trim() || QUICK };
    const e = entry ? { ...entry, ...rest } : { id: uid(), ts: Date.now(), date: c.date, foodId: null, brand: '', grams: 100, quick: true, ...rest };
    try { await db.put('entries', e); } catch { busy = false; return toast('Nu am putut salva pe dispozitiv.'); }
    entries = entries.filter(x => x.id !== e.id).concat(e);
    if (!entry) { S.tab = 'day'; S.date = c.date; }
    closeSheet(); render(); toast(entry ? 'Salvat.' : `Adăugat la ${C.MEALS[meal].toLowerCase()}.`);
  };
}

/* ---------- Evenimente ---------- */
const base = {
  prev: () => { S.date = C.shiftDay(S.date, -1); render(); },
  next: () => { S.date = C.shiftDay(S.date, 1); render(); }, // și în viitor, pentru mese planificate
  today: () => { S.date = C.dayKey(); render(); },
  calendar: () => calendarSheet(),
  dots: b => mealMenu(b),
  toggle: b => { const i = Number(b.dataset.meal); S.open.has(i) ? S.open.delete(i) : S.open.add(i); render(); view.querySelector(`.mhead[data-meal="${i}"]`)?.focus(); },
  goto: b => { S.tab = 'day'; S.date = b.dataset.date; render(); scrollTo(0, 0); },
  more: () => { S.limit += 30; render(); },
  advice: b => { const f = $('#pf').elements; f.gp.value = b.dataset.p; f.gc.value = b.dataset.c; f.gf.value = b.dataset.f; showCalc(); },
  scan: () => scanSheet(ctx()),
  add: b => addSheet(ctx(Number(b.dataset.meal))),
  entry: b => { const e = entries.find(x => x.id === b.dataset.id); if (e?.quick) quickSheet({ date: e.date, meal: e.meal }, e); else if (e) portionSheet({ ...e, serving: foods.get(e.foodId)?.serving }, { date: e.date, meal: e.meal }, e); },
  close: closeSheet,
  list: () => listSheet(),
  export: async () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(await db.dump())], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `shredz-${C.dayKey()}.json` });
    a.click(); setTimeout(() => URL.revokeObjectURL(url), 10000);
  },
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act],[data-tab]'); if (!b) return;
  if (b.dataset.tab) { S.tab = b.dataset.tab; if (S.tab === 'day') S.date = C.dayKey(); S.q = ''; render(); scrollTo(0, 0); return; }
  (act[b.dataset.act] || base[b.dataset.act])?.(b);
});
view.addEventListener('input', e => {
  if (e.target.id === 'hq') { S.q = e.target.value; $('#hist').innerHTML = historyBody(); }
  else if (e.target.closest('#pf')) showCalc();
});
view.addEventListener('submit', async e => {
  e.preventDefault();
  if (e.target.id !== 'pf') return;
  const { p, err } = readProfile(); if (err) return toast(err);
  const t = C.computeTarget(p), from = C.dayKey();
  const next = targets.filter(x => x.from !== from).concat({ from, kcal: t.kcal, p: t.p, c: t.c, f: t.f });
  try { await db.put('kv', { id: 'profile', value: p }); await db.put('kv', { id: 'targets', value: next }); } catch { return toast('Nu am putut salva pe dispozitiv.'); }
  profile = p; targets = next; S.tab = 'day'; S.date = from; render(); toast('Profil salvat.');
});
view.addEventListener('change', async e => {
  if (e.target.id !== 'imp' || !e.target.files[0]) return;
  const file = e.target.files[0]; e.target.value = '';
  let data; try { data = JSON.parse(await file.text()); } catch { return toast('Fișierul nu este un backup valid.'); }
  if (!confirm(`Importul înlocuiește tot jurnalul de pe acest dispozitiv (${entries.length} înregistrări) cu cel din fișier (${data?.entries?.length ?? 0}). Continui?`)) return;
  try { await db.restore(data); await load(); S.tab = 'day'; render(); toast('Jurnal importat.'); } catch (x) { toast(x.message); }
});
let lastToday = C.dayKey();
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (cam) closeSheet(); return; }
  const now = C.dayKey(); // aplicația a rămas deschisă peste noapte
  if (now !== lastToday) { if (S.date === lastToday) S.date = now; lastToday = now; if (S.tab !== 'profile') render(); }
});

try {
  await db.open(); await load(); render();
  navigator.storage?.persist?.();
  if ('serviceWorker' in navigator) {
    try { await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready; }
    catch (e) { console.warn('Fără mod offline:', e.message); } // aplicația merge și așa, cu internet
  }
  scanner.warmUp();
} catch (e) {
  console.error(e);
  if (!view.innerHTML) view.innerHTML = '<h1>Jurnalul nu s-a deschis</h1><p>Browserul blochează salvarea datelor. Ieși din modul privat și încearcă din nou.</p>';
}
