// 抓 poe.ninja POE2 economy API + poe2db.tw 國際服繁中譯名，輸出 data/prices.json
// 無外部依賴，Node 18+（內建 fetch）。用法：node scripts/fetch-prices.mjs
import { writeFile, mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const LEAGUE = 'Conquerors of Wraeclast';
const UA = 'poe2-price-site (personal fan tool; hourly fetch)';
const EXCHANGE_TYPES = ['Currency','Ritual','Runes','Essences','SoulCores','Idols','Fragments','Expedition','Delirium','Breach','Verisium','Abyss','UncutGems','LineageSupportGems','Forgemarks'];
const UNIQUE_TYPES = ['UniqueWeapons','UniqueArmours','UniqueAccessories','UniqueFlasks','UniqueJewels','UniqueCharms','UniqueSanctumRelics','UniqueTablets','PrecursorTablets'];
// poe2db.tw 國際服繁中頁面（譯名來源；禁用台服譯名）
const ZH_PAGES = ['Currency_Exchange','Currency','Tablet','Rune','Essence','Omen','Soul_Core','Idol','Fragment','Unique_item','Breach','Delirium','Expedition','Abyss','Verisium'];

async function getJson(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json();
}
async function getText(url) {
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 ' + UA } });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.text();
}

// poe2db 連結格式：href="/tw/Divine_Orb">神聖石</a>；slug 可能 URL 編碼（%28Level_5%29、%3A、重音字 %C3%AD）
const normKey = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/'/g, '');
function parseZh(html, map) {
  const re = /href="(?:\/tw\/)?([A-Za-z][A-Za-z0-9_%'().:-]*)"[^>]*>(?:<span[^>]*>)?([^<]{1,40})/g;
  let m;
  while ((m = re.exec(html))) {
    let slug = m[1];
    try { slug = decodeURIComponent(slug); } catch {}
    const en = slug.replace(/_/g, ' ').trim();
    const zh = m[2].trim();
    const key = normKey(en);
    if (zh && /[一-鿿]/.test(zh) && !map.has(key)) map.set(key, zh);
  }
}

const cleanMod=t=>String(t).replace(/\[([^\]|]+)\|([^\]]+)\]/g,'$2').replace(/\[([^\]]+)\]/g,'$1');
const modTexts=a=>(a||[]).map(m=>cleanMod(m.text)).filter(Boolean);
const zhMap = new Map();
for (const p of ZH_PAGES) {
  try { parseZh(await getText(`https://poe2db.tw/tw/${p}`), zhMap); }
  catch (e) { console.warn('zh page skip', p, e.message); }
}
console.log('zh names:', zhMap.size);
const zh = (en) => {
  const s = String(en);
  const direct = zhMap.get(normKey(s));
  if (direct) return direct;
  const m = s.match(/^(.+?) \(Level (\d+)\)$/); // 例：Uncut Skill Gem (Level 20)
  if (m) { const base = zhMap.get(normKey(m[1])); if (base) return `${base}（等級 ${m[2]}）`; }
  return null;
};

const CATEGORY_ZH = {Currency:'通貨',Fragments:'碎片',Abyss:'深淵',UncutGems:'未切割寶石',LineageSupportGems:'族裔輔助寶石',Essences:'精髓',SoulCores:'靈魂核心',Idols:'魔偶',Runes:'符文',Ritual:'儀式',Expedition:'探險',Delirium:'譫妄',Breach:'裂痕',Verisium:'維里西姆',Forgemarks:'鍛痕與血痕',UniqueWeapons:'傳奇武器',UniqueArmours:'傳奇防具',UniqueAccessories:'傳奇飾品',UniqueFlasks:'傳奇藥劑',UniqueCharms:'傳奇護符',UniqueJewels:'傳奇珠寶',UniqueSanctumRelics:'傳奇聖物',UniqueTablets:'傳奇碑牌',PrecursorTablets:'先行者碑牌'};
const items = [];
let rates = null;

// 通貨交易所類（官方每小時成交摘要整理）
for (const type of EXCHANGE_TYPES) {
  const d = await getJson(`https://poe.ninja/poe2/api/economy/exchange/current/overview?league=${encodeURIComponent(LEAGUE)}&type=${type}`);
  if (!rates && d.core?.rates) rates = d.core.rates;
  const meta = new Map((d.items || []).map(i => [i.id, i]));
  for (const l of d.lines || []) {
    const it = meta.get(l.id); if (!it) continue;
    items.push({
      name: it.name, zh: zh(it.name), category: CATEGORY_ZH[type]||type, icon: it.image || null,
      priceDivine: l.primaryValue, volumeDivine: l.volumePrimaryValue ?? null,
      listingCount: null, change7d: l.sparkline?.totalChange ?? null, spark: l.sparkline?.data ?? null, unique: false,
    });
  }
  console.log(type, d.lines?.length ?? 0);
}

// 傳奇（市集上架中位參考價，全 roll 混合）
for (const type of UNIQUE_TYPES) {
  const d = await getJson(`https://poe.ninja/poe2/api/economy/stash/current/item/overview?league=${encodeURIComponent(LEAGUE)}&type=${type}`);
  for (const l of d.lines || []) {
    items.push({
      name: l.name, zh: zh(l.name), baseType: l.baseType || null, variant: l.variant || null, category: CATEGORY_ZH[type]||type,
      icon: l.icon || null, priceDivine: l.primaryValue, volumeDivine: null,
      listingCount: l.listingCount ?? null, change7d: l.sparkLine?.totalChange ?? null, spark: l.sparkLine?.data ?? null,
      levelRequired: l.levelRequired ?? null, implicit: modTexts(l.implicitModifiers), explicit: modTexts(l.explicitModifiers),
      unique: type.startsWith('Unique'), corrupted: !!l.corrupted,
    });
  }
  console.log(type, d.lines?.length ?? 0);
}

const out = {
  league: LEAGUE,
  fetchedAt: new Date().toISOString(),
  rates, // { exalted: 每 1 神聖石值多少崇高石, chaos: 每 1 神聖石值多少混沌石 }
  source: 'poe.ninja economy API（整理 GGG 官方每小時通貨交易所成交摘要）；中文名 poe2db.tw 國際服繁中',
  items,
};
const dest = new URL('../data/prices.json', import.meta.url);
await mkdir(dirname(fileURLToPath(dest)), { recursive: true });
await writeFile(dest, JSON.stringify(out));
// 每日快照（台北日期）：同日只留最後一份，價格與匯率都沒變就不重寫，避免每 15 分鐘產生無意義變更
try {
  const day = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei'}).format(new Date());
  const prices = {};
  for (const i of items) prices[[i.name,i.variant||'',i.baseType||'',i.corrupted?'c':''].join('|')] = i.priceDivine;
  const snap = { date: day, fetchedAt: out.fetchedAt, rates, prices };
  const histDest = new URL(`../data/history/${day}.json`, import.meta.url);
  let old = null;
  try { old = JSON.parse(await readFile(histDest, 'utf8')); } catch {}
  if (!old || JSON.stringify(old.prices) !== JSON.stringify(prices) || JSON.stringify(old.rates) !== JSON.stringify(rates)) {
    await mkdir(dirname(fileURLToPath(histDest)), { recursive: true });
    await writeFile(histDest, JSON.stringify(snap));
    console.log('history snapshot written', day);
  } else console.log('history snapshot unchanged', day);
} catch (e) { console.warn('history snapshot skip', e.message); }
const withZh = items.filter(i => i.zh).length;
console.log(`total ${items.length} items, zh ${withZh}, rates`, rates);
