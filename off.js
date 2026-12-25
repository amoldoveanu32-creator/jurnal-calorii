// Open Food Facts: produse după cod de bare și căutare după nume.
const FIELDS = 'code,product_name,product_name_ro,brands,serving_quantity,nutriments';
async function getJson(url) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 12000);
  try {
    const r = await fetch(url, { signal: c.signal });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}
const n = v => { if (v === null || v === undefined || v === '') return null; const x = Number(v); return isFinite(x) && x >= 0 ? x : null; };
const r1 = v => v === null ? null : Math.round(v * 10) / 10;

export function toFood(code, p) {
  const u = p.nutriments || {};
  const kj = n(u['energy-kj_100g']) ?? n(u['energy_100g']);
  const brands = (Array.isArray(p.brands) ? p.brands : String(p.brands || '').split(','))
    .map(b => String(b).trim()).map(b => /^[a-z]{2}:/.test(b) ? b.slice(3).replace(/-/g, ' ') : b).filter(Boolean);
  const sv = n(p.serving_quantity);
  return {
    id: 'off:' + code, code, source: 'off',
    name: String(p.product_name_ro || p.product_name || '').trim(), brand: brands[0] || '',
    serving: sv && sv <= 2000 ? sv : null,
    per100: {
      kcal: r1(n(u['energy-kcal_100g']) ?? (kj === null ? null : kj / 4.184)),
      p: r1(n(u.proteins_100g)), c: r1(n(u.carbohydrates_100g)), f: r1(n(u.fat_100g)),
    },
  };
}
export const isComplete = f => !!f.name && Object.values(f.per100).every(v => v !== null) && f.per100.kcal <= 950;

export async function byCode(code) { // null = produsul nu există
  const d = await getJson(`https://world.openfoodfacts.org/api/v3/product/${code}?fields=${FIELDS}`);
  return d?.product ? toFood(code, d.product) : null;
}
export async function byName(q) {
  const d = await getJson(`https://search.openfoodfacts.org/search?q=${encodeURIComponent(q)}&page_size=30&fields=${FIELDS}`);
  return (d?.hits || []).map(h => toFood(String(h.code), h)).filter(isComplete);
}
