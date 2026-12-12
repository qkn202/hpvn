// HPVN static export: WebP-only art, sha256-stamped modules, safe dist CSS minification, and pre-compressed Gzip (.gz) + Brotli (.br) sidecars.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, extname, join, relative } from 'node:path';
import { brotliCompressSync, constants as zlibConstants, gzipSync } from 'node:zlib';

const sha10 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 10);

const STAMPED_SCRIPTS = [
  'modules/aaa-3d-vfx.js',
  'hpvn.js',
];

const COMPRESSIBLE_EXTS = new Set(['.html', '.js', '.css', '.svg', '.json']);

function syncHtmlStamps() {
  let html = readFileSync('index.html', 'utf8');
  let changed = false;
  for (const file of STAMPED_SCRIPTS) {
    if (!existsSync(file)) throw new Error(`Missing required asset: ${file}`);
    const hash = sha10(file);
    const escaped = file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`<script src="\\./${escaped}(?:\\?v=[0-9a-f]+)?"><\\/script>`);
    if (!re.test(html)) throw new Error(`Script tag for ./${file} not found in index.html`);
    const replacement = `<script src="./${file}?v=${hash}"></script>`;
    const next = html.replace(re, replacement);
    if (next !== html) {
      html = next;
      changed = true;
    }
  }
  if (changed) {
    writeFileSync('index.html', html, 'utf8');
    console.log('Updated ?v= sha256 stamps in index.html');
  }
}

// Conservative CSS minifier for dist/index.html only: strips comments and redundant whitespace
// while preserving calc(...) spacing, @media queries, and quoted strings.
function minifyCssSafe(css) {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s*\{\s*/g, '{')
    .replace(/\s*\}\s*/g, '}')
    .replace(/;\s*\n/g, ';')
    .replace(/,\s*\n/g, ',');
}

function optimizeDistHtml(distHtmlPath) {
  const raw = readFileSync(distHtmlPath, 'utf8');
  // Only minify custom <style> blocks (leave pre-minified #tailwind-build and all <script> untouched)
  const optimized = raw.replace(/<style>([\s\S]*?)<\/style>/g, (_, css) => `<style>${minifyCssSafe(css)}</style>`);
  writeFileSync(distHtmlPath, optimized, 'utf8');
  return { rawBytes: Buffer.byteLength(raw, 'utf8'), optBytes: Buffer.byteLength(optimized, 'utf8') };
}

function walkFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

function precompressDist(distDir) {
  const report = [];
  let rawTextTotal = 0;
  let gzTotal = 0;
  let brTotal = 0;
  let imgCount = 0;
  let imgBytes = 0;

  for (const file of walkFiles(distDir)) {
    const ext = extname(file).toLowerCase();
    if (ext === '.webp') {
      imgCount++;
      imgBytes += statSync(file).size;
      continue;
    }
    if (!COMPRESSIBLE_EXTS.has(ext)) continue;
    const buf = readFileSync(file);
    const gz = gzipSync(buf, { level: 9 });
    const br = brotliCompressSync(buf, {
      params: {
        [zlibConstants.BROTLI_PARAM_QUALITY]: 11,
        [zlibConstants.BROTLI_PARAM_MODE]: zlibConstants.BROTLI_MODE_TEXT,
      },
    });
    writeFileSync(`${file}.gz`, gz);
    writeFileSync(`${file}.br`, br);
    rawTextTotal += buf.length;
    gzTotal += gz.length;
    brTotal += br.length;
    report.push({ file: relative(distDir, file), raw: buf.length, gz: gz.length, br: br.length });
  }

  return { report, rawTextTotal, gzTotal, brTotal, imgCount, imgBytes };
}

syncHtmlStamps();

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist', { recursive: true });

for (const file of ['index.html', 'hpvn.js', 'modules']) {
  if (existsSync(file)) cpSync(file, `dist/${file}`, { recursive: true });
}

if (existsSync('images')) {
  cpSync('images', 'dist/images', {
    recursive: true,
    filter: (src) => {
      const base = basename(src);
      if (base === 'manifest.json') return false;
      const ext = extname(src).toLowerCase();
      if (ext === '.jpg' || ext === '.jpeg' || ext === '.png') return false;
      return true;
    },
  });
}

const htmlOpt = optimizeDistHtml('dist/index.html');
const stats = precompressDist('dist');

const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
console.log(`Built dist/ cleanly (WebP-only art + stamped modules + CSS minify + Gzip/Brotli).`);
console.log(`  HTML CSS minify : ${kb(htmlOpt.rawBytes)} -> ${kb(htmlOpt.optBytes)} (${((1 - htmlOpt.optBytes / htmlOpt.rawBytes) * 100).toFixed(1)}% saved)`);
for (const r of stats.report) {
  console.log(`  ${r.file.padEnd(24)} raw ${kb(r.raw).padStart(9)} | gzip ${kb(r.gz).padStart(8)} | brotli ${kb(r.br).padStart(8)}`);
}
console.log(`  TEXT TOTAL               raw ${kb(stats.rawTextTotal).padStart(9)} | gzip ${kb(stats.gzTotal).padStart(8)} | brotli ${kb(stats.brTotal).padStart(8)}`);
console.log(`  WEBP IMAGES (${stats.imgCount} files)  ${kb(stats.imgBytes)}`);
console.log(`  TOTAL WIRE (GZIP + WEBP) ${kb(stats.gzTotal + stats.imgBytes)} | (BROTLI + WEBP) ${kb(stats.brTotal + stats.imgBytes)}`);
