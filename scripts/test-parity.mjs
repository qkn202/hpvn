// Automated Client–Server Parity Test: prevents drift between index.html and server/vua-dau-bep-data.js.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const D = require('../server/vua-dau-bep-data.js');

const html = readFileSync('index.html', 'utf8');

// Extract the catalog section (Section 5) and DAILY_EVENTS from the main inline game script
const startMarker = 'const MARKET_KEYS = ';
const endMarker = 'const MARKET_SHORT_META = ';
const startIdx = html.indexOf(startMarker);
const endIdx = html.indexOf(endMarker);
assert.ok(startIdx > 0 && endIdx > startIdx, 'Could not locate client catalog block in index.html');

// Cut out only the pure constant declarations (excluding createChefState/buildSoloMarkets/uid/shuffleArray)
const block = html.slice(startIdx, endIdx);
const catalogEnd = block.indexOf('let __uidSeq = 0;');
const eventsStart = block.indexOf('const DAILY_EVENTS = [');
assert.ok(catalogEnd > 0 && eventsStart > catalogEnd, 'Could not slice catalog & DAILY_EVENTS');

const evalSrc = `
  const boardCenterZ = -3.5;
  const boardHeight = 0.35;
  ${block.slice(0, catalogEnd)}
  ${block.slice(eventsStart)}
  globalThis.__CLIENT__ = {
    MARKET_KEYS, COUNTER_SLOTS, BASE_DAILY_INCOME, ACTION_CARD_COST, GARBAGE_DISPOSAL_COST,
    CHOCOLATE_SELL_VALUE, WIN_LIKES, MAX_DAYS, MAX_UPGRADES, MILESTONE_POINTS,
    availableUpgradesDeck, actionCardPool, RESTAURANTS, CHEFS_CATALOG,
    recipeDeckBasic, recipeDeckGourmet, MARKET_CATALOG, DAILY_EVENTS,
  };
`;

const ctx = vm.createContext({});
vm.runInContext(evalSrc, ctx);
const C = JSON.parse(JSON.stringify(ctx.__CLIENT__));

// 1. Core constants
assert.deepEqual(C.MARKET_KEYS, D.MARKET_KEYS, 'MARKET_KEYS parity');
assert.equal(C.COUNTER_SLOTS, D.COUNTER_SLOTS, 'COUNTER_SLOTS parity');
assert.equal(C.BASE_DAILY_INCOME, D.BASE_DAILY_INCOME, 'BASE_DAILY_INCOME parity');
assert.equal(C.ACTION_CARD_COST, D.ACTION_CARD_COST, 'ACTION_CARD_COST parity');
assert.equal(C.GARBAGE_DISPOSAL_COST, D.GARBAGE_DISPOSAL_COST, 'GARBAGE_DISPOSAL_COST parity');
assert.equal(C.CHOCOLATE_SELL_VALUE, D.CHOCOLATE_SELL_VALUE, 'CHOCOLATE_SELL_VALUE parity');
assert.equal(C.WIN_LIKES, D.WIN_LIKES, 'WIN_LIKES parity');
assert.equal(C.MAX_DAYS, D.MAX_DAYS, 'MAX_DAYS parity');
assert.equal(C.MAX_UPGRADES, D.MAX_UPGRADES, 'MAX_UPGRADES parity');
assert.deepEqual(C.MILESTONE_POINTS, D.MILESTONE_POINTS, 'MILESTONE_POINTS parity');

// 2. Upgrades (ids + costs)
assert.deepEqual(
  C.availableUpgradesDeck.map(u => ({ id: u.id, cost: u.cost })),
  D.UPGRADES.map(u => ({ id: u.id, cost: u.cost })),
  'UPGRADES parity'
);

// 3. Action cards (types)
assert.deepEqual(
  C.actionCardPool.map(a => a.type),
  D.ACTION_CARDS.map(a => a.type),
  'ACTION_CARDS parity'
);

// 4. Daily Events (ids + effects)
assert.deepEqual(
  C.DAILY_EVENTS.map(e => ({ id: e.id, effect: e.effect })),
  D.DAILY_EVENTS.map(e => ({ id: e.id, effect: e.effect })),
  'DAILY_EVENTS parity'
);

// 5. Restaurants & 3/7/12⭐ Milestones
assert.deepEqual(Object.keys(C.RESTAURANTS).sort(), Object.keys(D.RESTAURANTS).sort(), 'RESTAURANTS keys parity');
for (const rid of Object.keys(D.RESTAURANTS)) {
  const sr = D.RESTAURANTS[rid];
  const cr = C.RESTAURANTS[rid];
  assert.equal(cr.cuisine, sr.cuisine, `restaurant ${rid} cuisine`);
  for (const pt of D.MILESTONE_POINTS) {
    assert.equal(cr.milestones[pt].effect, sr.milestones[pt].effect, `restaurant ${rid} milestone ${pt} effect`);
    assert.equal(cr.milestones[pt].amount, sr.milestones[pt].amount, `restaurant ${rid} milestone ${pt} amount`);
  }
}

// 6. Chefs
assert.deepEqual(Object.keys(C.CHEFS_CATALOG).sort(), Object.keys(D.CHEFS).sort(), 'CHEFS keys parity');
for (const cid of Object.keys(D.CHEFS)) {
  assert.equal(C.CHEFS_CATALOG[cid].defaultRestaurant, D.CHEFS[cid].defaultRestaurant, `chef ${cid} defaultRestaurant`);
  assert.equal(C.CHEFS_CATALOG[cid].colorHex, D.CHEFS[cid].colorHex, `chef ${cid} colorHex`);
}

// 7. Recipes (all 14 Basic + 10 Gourmet)
const normRec = r => ({ id: r.id, name: r.name, likes: r.likes, garbage: r.garbage, cuisine: r.cuisine, requires: r.requires, isGourmet: r.isGourmet });
assert.deepEqual(C.recipeDeckBasic.map(normRec), D.BASIC_RECIPES.map(normRec), 'BASIC_RECIPES parity');
assert.deepEqual(C.recipeDeckGourmet.map(normRec), D.GOURMET_RECIPES.map(normRec), 'GOURMET_RECIPES parity');

// 8. Markets & Cards (costs, types, copies)
for (const mk of D.MARKET_KEYS) {
  assert.equal(C.MARKET_CATALOG[mk].cost, D.MARKETS[mk].cost, `market ${mk} cost`);
  const cCards = C.MARKET_CATALOG[mk].catalog.map(c => ({ name: c.name, cost: c.cost, type: c.type, copies: c.copies }));
  const sCards = D.MARKETS[mk].cards.map(c => ({ name: c.name, cost: c.cost, type: c.type, copies: c.copies }));
  assert.deepEqual(cCards, sCards, `market ${mk} catalog parity`);
}

console.log('vua-dau-bep client-server parity ok (24 recipes, 8 restaurants, 8 chefs, 7 upgrades, 8 action cards, 10 daily events, 6 markets)');
