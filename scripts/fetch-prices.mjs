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
// poe2db Unique_item 頁內含全部傳奇的國際服繁中詞綴（implicitMod/explicitMod），逐件對應
const decodeEnt=s=>s.replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&nbsp;/g,' ');
function cleanZhMod(html){
  let t=decodeEnt(html.replace(/<img[^>]*>/g,'').replace(/<[^>]+>/g,''));
  t=t.replace(/[—–]/g,'-').replace(/\s+/g,' ').trim();
  t=t.replace(/local [a-z ]*hidden[^[]*\[[^\]]*\]/g,'').trim(); // 內部隱藏詞綴殘留
  t=t.replace(/\[([^\]|]+)\|([^\]]+)\]/g,'$2').replace(/MartialWeapon/g,'軍用武器').replace(/Passive Skill/g,'天賦');
  return t;
}
function parseUniqueMods(html, map){
  const parts=html.split(/href="\/tw\/([A-Za-z0-9_%().:-]+)"><span class="uniqueName">/);
  for(let i=1;i<parts.length;i+=2){
    let slug=parts[i]; try{slug=decodeURIComponent(slug);}catch{}
    const body=parts[i+1]||'';
    const grab=cls=>[...body.matchAll(new RegExp(`class="${cls}">(.*?)</div>`,'gs'))]
      .map(m=>cleanZhMod(m[1])).filter(t=>/[一-鿿]/.test(t));
    if(!map.has(slug)) map.set(slug,{implicitZh:grab('implicitMod'),explicitZh:grab('explicitMod')});
  }
}
const slugify=name=>String(name).replace(/'/g,'').replace(/ /g,'_');
// 變體（汙染/褻瀆）額外詞綴不在 poe2db 基礎詞綴內，用模板補譯；術語依 poe2db 國際服繁中，查不到的保留英文
const MOD_TEMPLATES=[
 [/^([+-]?[\d.()\-]+)% increased Movement Speed$/,'增加$1%移動速度'],
 [/^([+-]?[\d.()\-]+)% increased Area of Effect for Attacks$/,'增加$1%攻擊的範圍效果'],
 [/^\+?([\d.()\-]+) to maximum Runic Ward$/,'+$1最大符文保護'],
 [/^([+-]?[\d.()\-]+)% increased Runic Ward Regeneration Rate$/,'增加$1%符文保護回復率'],
 [/^Recover ([\d.()\-]+) Runic Ward when you Block$/,'格擋時回復$1符文保護'],
 [/^Runic Ward recovery can Overflow maximum Runic Ward$/,'符文保護回復可以溢出最大符文保護'],
 [/^([+-]?[\d.()\-]+)% Life Recovery from Flasks also applies to Runic Ward$/,'藥劑的$1%生命回復同時作用於符文保護'],
 [/^([+-]?[\d.()\-]+)% chance for Spell Skills to fire (\d+) additional Projectiles$/,'法術技能有$1%機率發射$2個額外投射物'],
 [/^([+-]?[\d.()\-]+)% increased Mana Regeneration Rate$/,'增加$1%魔力回復率'],
 [/^([+-]?[\d.()\-]+)% increased Lightning Damage$/,'增加$1%閃電傷害'],
 [/^([+-]?[\d.()\-]+)% chance for Lightning Skills to Chain an additional time$/,'閃電技能有$1%機率額外連鎖一次'],
 [/^Cold Damage also Contributes to Bleeding Magnitude$/,'冰冷傷害同時貢獻至流血幅度'],
 [/^Your Sand Disks deal ([\d.()\-]+)% more Damage against Frozen enemies$/,'你的沙盤對冰凍敵人造成$1%更多傷害'],
 [/^Fangs of Agnar inflicts Bleeding$/,'艾格納之牙會施加流血'],
 [/^([+-]?[\d.()\-]+)% increased Freeze Buildup$/,'增加$1%冰凍累積'],
 [/^Strikes deal Splash Damage$/,'打擊造成擴散傷害'],
 [/^([+-]?[\d.()\-]+)% increased effect of Fully Broken Armour$/,'增加$1%完全破甲效果'],
 [/^Ignites you inflict deal Damage ([\d.()\-]+)% faster$/,'你施加的點燃造成傷害的速度加快$1%'],
 [/^([+-]?[\d.()\-]+)% increased Bleeding Duration$/,'增加$1%流血持續時間'],
 [/^([+-]?[\d.()\-]+)% less Freeze Duration on Enemies$/,'敵人身上的冰凍持續時間減少$1%'],
 [/^([+-]?[\d.()\-]+)% increased Magnitude of Bleeding you inflict$/,'增加$1%你所施加之流血的幅度'],
 [/^\+?([\d.()\-]+) to Maximum Power Charges$/,'+$1最大暴擊球數量'],
 [/^\+?([\d.()\-]+) metres to Melee Strike Range$/,'+$1公尺近戰打擊範圍'],
 [/^([+-]?[\d.()\-]+)% of Lightning Damage Converted to Cold Damage$/,'$1%的閃電傷害轉換成冰冷傷害'],
 [/^([+-]?[\d.()\-]+)% reduced Projectile Range$/,'減少$1%投射物範圍'],
 [/^\+?([\d.()\-]+) to maximum number of Elemental Infusions$/,'+$1最大元素灌注數量'],
 [/^\+?([\d.()\-]+) to Spirit$/,'+$1精魂'],
 [/^You are Immune to Bleeding$/,'免疫流血'],
 [/^Immune to Curses$/,'免疫詛咒'],
 [/^Cannot be Chilled$/,'不會被冰緩'],
 [/^Critical Hits Poison the enemy$/,'暴擊擊中會使敵人中毒'],
 [/^Ambushing Hits inflict Poison$/,'伏擊擊中會施加中毒'],
 [/^Skill Gems have no Attribute Requirements$/,'技能寶石沒有能力值需求'],
 [/^Lightning Resistance does not affect Lightning damage taken$/,'閃電抗性不影響承受的閃電傷害'],
 [/^On-Kill Effects happen twice$/,'擊殺效果觸發兩次'],
 [/^([+-]?[\d.()\-]+) Life Regeneration per second$/,'每秒回復$1生命'],
 [/^Physical Damage from Hits also Contributes to Shock Chance$/,'來自擊中的物理傷害同時貢獻至感電機率'],
 [/^Allies in your Presence Regenerate Mana equal to ([\d.()\-]+)% of your maximum Mana per second$/,'處於你的存在範圍中的友方每秒回復等同於你最大魔力$1%的魔力'],
 [/^Allies in your Presence Regenerate Life equal to ([\d.()\-]+)% of your maximum Life per second$/,'處於你的存在範圍中的友方每秒回復等同於你最大生命$1%的生命'],
 [/^Has (\d+) Sockets$/,'有$1個插槽'],
 [/^\+?([\d.()\-]+) to Level of all Cold Skills$/,'+$1全部冰冷技能等級'],
 [/^\+?([\d.()\-]+)% to Maximum Cold Resistance$/,'+$1%最大冰冷抗性'],
 [/^\+?([\d.()\-]+)% to Lightning Resistance$/,'+$1%閃電抗性'],
 [/^\+?([\d.()\-]+) Intelligence Requirement$/,'+$1點智慧需求'],
 [/^([+-]?[\d.()\-]+)% reduced Duration of Curses on you$/,'減少$1%你身上的詛咒持續時間'],
 [/^Flasks gain ([\d.()\-]+) charges per Second$/,'藥劑每秒獲得$1充能'],
 [/^([+-]?[\d.()\-]+)% increased bonuses gained from left Equipped Ring$/,'增加$1%自已裝備左手戒指獲得的加成'],
 [/^([+-]?[\d.()\-]+)% increased bonuses gained from right Equipped Ring$/,'增加$1%自已裝備右手戒指獲得的加成'],
 [/^Temporary Minion Skills have \+?([\d.()\-]+) to Limit of Minions summoned$/,'暫時召喚物技能的召喚物上限+$1'],
 [/^Every (\d+) seconds, gain a Verisium Infusion$/,'每$1秒獲得一個維里西姆灌注'],
 [/^Ice Crystals have ([\d.()\-]+)% increased maximum Life per (\d+)% Cold Resistance you have$/,'你每有$2%冰冷抗性，冰晶的最大生命增加$1%'],
];
function translateMod(t){
  for(const [re,zh] of MOD_TEMPLATES){ if(re.test(t)) return t.replace(re,zh); }
  return null;
}
const zhMap = new Map();
const uniqueMods = new Map();
for (const p of ZH_PAGES) {
  try {
    const html = await getText(`https://poe2db.tw/tw/${p}`);
    parseZh(html, zhMap);
    if (p === 'Unique_item') parseUniqueMods(html, uniqueMods);
  }
  catch (e) { console.warn('zh page skip', p, e.message); }
}
console.log('unique zh mods:', uniqueMods.size);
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
    const implicit = modTexts(l.implicitModifiers), explicit = modTexts(l.explicitModifiers);
    const zm = uniqueMods.get(slugify(l.name));
    let implicitZh = zm ? [...zm.implicitZh] : [], explicitZh = zm ? [...zm.explicitZh] : [];
    // 變體額外詞綴（英文條數多於 poe2db 基礎詞綴）：多出的條目模板補譯，譯不出保留英文附在中文後
    const baseImp = implicitZh.length - (implicitZh[0]?.startsWith('賦予技能') ? 1 : 0);
    if (implicit.length > baseImp) implicitZh.push(...implicit.slice(baseImp).map(t => translateMod(t) || t));
    if (explicit.length > explicitZh.length && explicit.length - explicitZh.length <= 2)
      explicitZh.push(...explicit.slice(explicitZh.length).map(t => translateMod(t) || t));
    items.push({
      name: l.name, zh: zh(l.name), baseType: l.baseType || null, variant: l.variant || null, category: CATEGORY_ZH[type]||type,
      icon: l.icon || null, priceDivine: l.primaryValue, volumeDivine: null,
      listingCount: l.listingCount ?? null, change7d: l.sparkLine?.totalChange ?? null, spark: l.sparkLine?.data ?? null,
      levelRequired: l.levelRequired ?? null, implicit, explicit, implicitZh, explicitZh,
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
const withMods = items.filter(i => i.implicit?.length || i.explicit?.length);
const withZhMods = withMods.filter(i => i.implicitZh?.length || i.explicitZh?.length);
console.log(`total ${items.length} items, zh ${withZh}, mods zh ${withZhMods.length}/${withMods.length}, rates`, rates);
