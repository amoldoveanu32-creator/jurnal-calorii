// Calcule pure, fără interfață.
export const MEALS = ['Masa 1', 'Masa 2', 'Masa 3', 'Masa 4', 'Masa 5'];
export const ACTIVITY = [
  [1.2, 'Sedentar', 'birou, puțin mers'],
  [1.375, 'Ușor activ', 'sport 1-3 zile pe săptămână'],
  [1.55, 'Activ', 'sport 3-5 zile pe săptămână'],
  [1.725, 'Foarte activ', 'sport aproape zilnic'],
];
export const RATES = [
  [-0.75, 'Slăbesc 0,75 kg pe săptămână'], [-0.5, 'Slăbesc 0,5 kg pe săptămână'],
  [-0.25, 'Slăbesc 0,25 kg pe săptămână'], [0, 'Mă mențin'],
  [0.25, 'Cresc 0,25 kg pe săptămână'], [0.5, 'Cresc 0,5 kg pe săptămână'],
];

export function num(v) { // acceptă virgulă; null dacă nu e număr >= 0
  const s = String(v ?? '').trim().replace(',', '.');
  return /^\d+(\.\d*)?$|^\.\d+$/.test(s) ? Number(s) : null;
}
const pad = n => String(n).padStart(2, '0');
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const toDate = key => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d, 12); };
export const shiftDay = (key, n) => { const d = toDate(key); d.setDate(d.getDate() + n); return dayKey(d); };
export function ageOn(birth, today) {
  const [y, m, d] = birth.split('-').map(Number), [Y, M, D] = today.split('-').map(Number);
  return Y - y - (M < m || (M === m && D < d) ? 1 : 0);
}

export const SPLIT = { p: 30, c: 40, f: 30 }; // procente folosite doar la recomandarea automată
export const kcalOf = g => Math.round(4 * g.p + 4 * g.c + 9 * g.f);

// Două moduri: 'grams' (tu dai gramele, caloriile rezultă) și 'auto' (din datele corporale).
export function computeTarget(p, today = dayKey()) {
  const age = ageOn(p.birth, today);
  const bmr = 10 * p.weight + 6.25 * p.height - 5 * age + (p.sex === 'm' ? 5 : -161);
  const tdee = bmr * p.activity;
  const rate = age < 18 ? 0 : p.rate; // fără deficit sau surplus automat pentru minori
  const split = p.split || SPLIT;
  const manual = p.mode === 'grams' ? null : p.manualKcal;
  const base = Math.round(manual || tdee + rate * 7700 / 7);
  const advice = { kcal: base, p: Math.round(base * split.p / 400), c: Math.round(base * split.c / 400), f: Math.round(base * split.f / 900) };
  const t = p.mode === 'grams' ? { ...p.grams, kcal: kcalOf(p.grams) } : advice;
  return {
    ...t, advice, age, bmr: Math.round(bmr), tdee: Math.round(tdee),
    weekly: (t.kcal - tdee) * 7 / 7700, // kg pe săptămână, estimat
    low: t.kcal < (p.sex === 'm' ? 1500 : 1200),
  };
}

export function nutrition(per100, grams) {
  const k = grams / 100;
  return { kcal: per100.kcal * k, p: per100.p * k, c: per100.c * k, f: per100.f * k };
}
export function totals(entries) {
  return entries.reduce((t, e) => {
    const n = nutrition(e.per100, e.grams);
    return { kcal: t.kcal + n.kcal, p: t.p + n.p, c: t.c + n.c, f: t.f + n.f };
  }, { kcal: 0, p: 0, c: 0, f: 0 });
}
// Ținta valabilă într-o zi, ca istoricul să nu se schimbe când modifici profilul.
export function targetFor(history, key) {
  let hit = null;
  for (const t of history) if (t.from <= key && (!hit || t.from > hit.from)) hit = t;
  return hit || history.reduce((a, t) => (!a || t.from < a.from ? t : a), null);
}
export function looksOff(x) { // caloriile nu se potrivesc cu macronutrienții
  const est = 4 * x.p + 4 * x.c + 9 * x.f;
  return Math.abs(est - x.kcal) > Math.max(40, x.kcal * 0.25);
}
export function normalizeCode(raw) {
  const s = String(raw).replace(/\D/g, '');
  return s.length === 12 ? '0' + s : s;
}
export function validCode(code) {
  if (code.length !== 8 && code.length !== 13) return false;
  const d = [...code].map(Number), check = d.pop();
  const sum = d.reverse().reduce((a, n, i) => a + n * (i % 2 ? 1 : 3), 0);
  return (10 - sum % 10) % 10 === check;
}
