// HPVN core invariants for Vua Đầu Bếp: checked against every change before release.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const D = require('../server/vua-dau-bep-data.js');

const html = readFileSync('index.html', 'utf8');
const hpvn = readFileSync('hpvn.js', 'utf8');
const aaa = readFileSync('modules/aaa-3d-vfx.js', 'utf8');
const sha10 = (buf) => createHash('sha256').update(buf).digest('hex').slice(0, 10);

// 1. All local scripts are sha256-stamped (?v=<10hex>); hpvn.js is the last script before </body>
const aaaStamp = sha10(aaa);
const hpvnStamp = sha10(hpvn);

assert.doesNotMatch(html, /three-vendor\.min\.js/, 'Three.js removed (pure 2.5D stage)');
assert.match(html, new RegExp(`<script src="\\./modules/aaa-3d-vfx\\.js\\?v=${aaaStamp}"></script>`), `aaa-3d-vfx.js stamped ?v=${aaaStamp}`);
assert.match(html, new RegExp(`<script src="\\./hpvn\\.js\\?v=${hpvnStamp}"></script>\\s*</body>`), `hpvn.js is the last script, stamped ?v=${hpvnStamp}`);

// 2. Nothing remote: no CDN, no web fonts, no analytics across client files
assert.doesNotMatch(html, /<(script|link)[^>]+(src|href)="https?:/i);
assert.doesNotMatch(hpvn, /https?:\/\//);
assert.doesNotMatch(aaa, /https?:\/\//);

// 3. Security hardening: CSP meta, XSS escaping, Bidding War Escape guard, strict iframe handoff
assert.match(html, /http-equiv="Content-Security-Policy"/, 'CSP meta tag present');
assert.match(html, /function escapeHtml\(/, 'escapeHtml helper present');
assert.match(html, /dialogBidding\?\.addEventListener\('cancel'/, 'Bidding War Escape-cancel guard present');
assert.match(hpvn, /params\.get\('hpvn-ticket'\)/);
assert.match(hpvn, /data\.nonce\.length < 16/, 'strong ticket nonce check');
assert.match(hpvn, /new URL\(document\.referrer\)\.origin !== location\.origin/);
assert.match(hpvn, /event\.source !== window\.parent \|\| event\.origin !== location\.origin/);
assert.doesNotMatch(hpvn, /postMessage\([^)]*'\*'\)/);
assert.doesNotMatch(hpvn, /innerHTML\s*=\s*(?!\s*'')/);

// 4. Every table action goes through the server; the game hooks still exist
for (const name of ['buyIngredientCard', 'cookRecipe', 'trashIngredient', 'setupTargetSelector', 'renderMarketShelf', 'updateRecipeUI', 'getStandeeForChef', 'dialForChef']) {
  assert.match(html, new RegExp(`function ${name}\\(`), name);
}
for (const id of ['btn-reveal-dials', 'btn-done-buying', 'btn-next-day', 'btn-buy-upgrade', 'btn-claim-dumpster', 'btn-execute-action', 'btn-submit-trade', 'btn-confirm-snatch', 'btn-seat-lola']) {
  assert.match(html, new RegExp(`id="${id}"`), id);
}

// 5. All WebP dish, chef & 2.5D scene artwork files exist on disk
for (const rec of [...D.BASIC_RECIPES, ...D.GOURMET_RECIPES]) {
  assert.ok(existsSync(`images/dishes/${rec.id}.webp`), `missing dish art images/dishes/${rec.id}.webp`);
}
for (const cid of Object.keys(D.CHEFS)) {
  assert.ok(existsSync(`images/chefs/${cid}.webp`), `missing chef art images/chefs/${cid}.webp`);
  assert.ok(existsSync(`images/sprites/chef_${cid}.webp`), `missing 2.5D character sprite images/sprites/chef_${cid}.webp`);
}
for (const sc of ['town_map', 'kitchen_hearth', 'stall_fruit', 'stall_vegetable', 'stall_carbs', 'stall_chop', 'stall_dairy', 'stall_mystery', 'stall_island']) {
  assert.ok(existsSync(`images/scenes/${sc}.webp`), `missing 2.5D scene images/scenes/${sc}.webp`);
}
for (const ing of [
  'ing_baroi', 'ing_suon', 'ing_bapbo', 'prop_basket',
  'ing_xoai', 'ing_duahau', 'ing_chanhot', 'ing_rauthom',
  'ing_giado', 'ing_hanhngo', 'ing_banhmi', 'ing_banhpho',
  'ing_gaotam', 'ing_tomsu', 'ing_cuabien', 'ing_trungga',
  'ing_hoique', 'ing_mamruoc', 'ing_nuocdua', 'ing_ruounep',
  'ing_sotbi', 'ing_dauhu', 'ing_socola', 'ing_wild',
  'hub_trash', 'hub_upgrade', 'hub_action', 'hub_dumpster',
]) {
  assert.ok(existsSync(`images/ingredients/${ing}.webp`), `missing ingredient art images/ingredients/${ing}.webp`);
}

console.log('vua-dau-bep hpvn core ok');
