// Builds one small share page per species, so shared links preview with the species name and photo.
// Runs in GitHub Actions; reads the live observations.json, writes everything into ./site
const fs = require('fs');

const OBS_URL = 'https://sajankc143.github.io/observationmap/observations.json';
const NAMES_URL = 'https://sajankc143.github.io/observationmap/common-names.json';
const GALLERY = 'https://www.butterflyexplorers.com/p/recently-added.html';
const SHARE_BASE = 'https://share.butterflyexplorers.com';

const esc = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const decode = s => String(s || '').replace(/&#(\d+);/g, (m, n) => String.fromCharCode(n)).replace(/&amp;/g, '&');
const slug = binomial => binomial.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const fixCapitals = name => name.split(' ').map((w, i) =>
  (i > 0 && ['of', 'the', 'and', 'in', 'on', 'a'].includes(w.toLowerCase())) ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
// Same as the gallery's generateSpeciesId
const speciesId = (species, common) => encodeURIComponent(`${species}-${common}`.toLowerCase()
  .replace(/[^a-z0-9\s-]/g, '').replace(/\s+/g, '-').replace(/-+/g, '-').trim());
// Large version of a Google-hosted photo for the preview card
const bigImage = url => {
  if (!url) return '';
  if (url.includes('googleusercontent.com/d/')) return url.split('=')[0] + '=w1200';
  if (/\/(s\d+|w\d+-h\d+)[^/]*\//.test(url)) return url.replace(/\/(s\d+|w\d+-h\d+)[^/]*\//, '/w1200/');
  if (url.includes('googleusercontent.com')) return url.split('=')[0] + '=w1200';
  return url;
};

function page(s) {
  const title = `${s.binomial}${s.common ? ' (' + s.common + ')' : ''}`;
  const desc = `${s.count} photo${s.count !== 1 ? 's' : ''} of ${title} by Sajan K.C. and Anisha Sapkota on Butterfly Explorers.`;
  const shareUrl = `${SHARE_BASE}/s/${s.slug}.html`;
  const target = `${GALLERY}?species_view=${speciesId(s.binomial, s.common)}`;
  const img = bigImage(s.rep.fullImageUrl || s.rep.thumbnailUrl);
  return `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="utf-8">
<title>${esc(title)} | Butterfly Explorers</title>
<meta name="robots" content="noindex">
<link rel="canonical" href="${esc(target)}">
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Butterfly Explorers">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(shareUrl)}">
<meta property="og:image" content="${esc(img)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${esc(img)}">
<script>
  var obs = new URLSearchParams(location.search).get('obs');
  location.replace(obs ? ${JSON.stringify(GALLERY + '?obs=')} + encodeURIComponent(obs) : ${JSON.stringify(target)});
</script>
</head><body>
<p><a href="${esc(target)}">${esc(title)} on Butterfly Explorers</a></p>
</body></html>
`;
}

async function main() {
  const raw = await (await fetch(OBS_URL)).json();
  const obs = raw.observations || raw;
  if (!Array.isArray(obs) || obs.length < 1000) throw new Error('observations.json looks empty, stopping');
  let names = {};
  try { names = await (await fetch(NAMES_URL)).json(); } catch (e) {}

  const all = {};
  obs.forEach(o => {
    if (!o.species || /unknown/i.test(o.species)) return;
    const binomial = o.species.trim().split(/\s+/).slice(0, 2).join(' ');
    const key = slug(binomial);
    if (!key) return;
    if (!all[key]) {
      const common = names[o.species] ? fixCapitals(names[o.species]) : (o.commonName || '');
      all[key] = { binomial, common: decode(common), slug: key, count: 0, rep: o };
    }
    const s = all[key];
    s.count++;
    // Same pick as the Species Summary card: featured first, then the newest
    const r = s.rep;
    if ((o.isFeatured && !r.isFeatured) || (!!o.isFeatured === !!r.isFeatured && String(o.date || '') > String(r.date || ''))) s.rep = o;
  });

  fs.rmSync('site', { recursive: true, force: true });
  fs.mkdirSync('site/s', { recursive: true });
  Object.values(all).forEach(s => fs.writeFileSync(`site/s/${s.slug}.html`, page(s)));
  fs.writeFileSync('site/index.html',
    `<!DOCTYPE html><meta charset="utf-8"><meta name="robots" content="noindex"><script>location.replace("https://www.butterflyexplorers.com/")</script><a href="https://www.butterflyexplorers.com/">Butterfly Explorers</a>`);
  fs.writeFileSync('site/robots.txt', 'User-agent: *\nAllow: /\n');
  console.log(`Built ${Object.keys(all).length} share pages from ${obs.length} observations`);
}

main().catch(e => { console.error(e); process.exit(1); });
