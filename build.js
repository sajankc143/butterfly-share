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

// ---------- Rename tracking ----------
// history.json (saved in the repo) remembers which observations belonged to which link,
// so a renamed species keeps its old links working, with the new name and photo.
const HISTORY_FILE = 'history.json';
const SAMPLE = 50; // observation IDs remembered per species (enough to follow a rename)

function loadHistory() {
  try { return JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8')); } catch (e) { return { slugs: {}, aliases: {} }; }
}

function trackRenames(history, all, idToSlug) {
  const aliases = Object.assign({}, history.aliases || {});
  // A species link that disappeared: follow most of its old observations to their new link
  Object.entries(history.slugs || {}).forEach(([oldSlug, ids]) => {
    if (all[oldSlug]) return;
    const votes = {};
    ids.forEach(id => { const now = idToSlug[id]; if (now) votes[now] = (votes[now] || 0) + 1; });
    const best = Object.keys(votes).sort((a, b) => votes[b] - votes[a])[0];
    if (best) aliases[oldSlug] = best;
  });
  // Follow chains (renamed twice), drop links that are live again or lead nowhere
  Object.keys(aliases).forEach(a => {
    if (all[a]) { delete aliases[a]; return; }
    let t = aliases[a], hops = 0;
    while (!all[t] && aliases[t] && hops++ < 20) t = aliases[t];
    if (all[t]) aliases[a] = t; else delete aliases[a];
  });
  return aliases;
}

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
  const idToSlug = {};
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
    if (o.fullImageUrl && (s.images = s.images || []).length < 1000 && !s.images.includes(o.fullImageUrl)) s.images.push(o.fullImageUrl);
    const id = o.observationId || o.fullImageUrl;
    if (id) { idToSlug[id] = key; if ((s.ids = s.ids || []).length < SAMPLE) s.ids.push(id); }
    // Same pick as the Species Summary card: featured first, then the newest
    const r = s.rep;
    if ((o.isFeatured && !r.isFeatured) || (!!o.isFeatured === !!r.isFeatured && String(o.date || '') > String(r.date || ''))) s.rep = o;
  });

  fs.rmSync('site', { recursive: true, force: true });
  fs.mkdirSync('site/s', { recursive: true });
  Object.values(all).forEach(s => fs.writeFileSync(`site/s/${s.slug}.html`, page(s)));

  // Old links of renamed species: same page as the species' current one
  const history = loadHistory();
  const aliases = trackRenames(history, all, idToSlug);
  Object.entries(aliases).forEach(([oldSlug, now]) => fs.writeFileSync(`site/s/${oldSlug}.html`, page(all[now])));
  const slugs = {};
  Object.values(all).forEach(s => { slugs[s.slug] = s.ids || []; });
  fs.writeFileSync(HISTORY_FILE, JSON.stringify({ slugs, aliases }));
  console.log(`${Object.keys(aliases).length} renamed-species links kept working`);
  fs.writeFileSync('site/index.html',
    `<!DOCTYPE html><meta charset="utf-8"><meta name="robots" content="noindex"><script>location.replace("https://www.butterflyexplorers.com/")</script><a href="https://www.butterflyexplorers.com/">Butterfly Explorers</a>`);
  fs.writeFileSync('site/robots.txt', `User-agent: *\nAllow: /\nSitemap: ${SHARE_BASE}/sitemap-images.xml\n`);

  // Image sitemap: each gallery species page and the photos on it, so Google Images can find them
  const xml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const entries = Object.values(all).map(s =>
    `<url><loc>${xml(`${GALLERY}?species_view=${speciesId(s.binomial, s.common)}`)}</loc>` +
    (s.images || []).map(u => `<image:image><image:loc>${xml(u)}</image:loc></image:image>`).join('') + '</url>');
  fs.writeFileSync('site/sitemap-images.xml',
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" ' +
    'xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n' + entries.join('\n') + '\n</urlset>\n');

  // Small index for the fallback page: slug -> gallery link, grouped by species epithet
  const index = Object.values(all).map(s => ({
    slug: s.slug,
    epithet: s.binomial.split(' ')[1] ? s.binomial.split(' ')[1].toLowerCase() : '',
    url: `${GALLERY}?species_view=${speciesId(s.binomial, s.common)}`
  }));
  fs.writeFileSync('site/species-index.json', JSON.stringify(index));

  // Fallback for links that no longer exist (renamed or brand-new species)
  fs.writeFileSync('site/404.html', `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex">
<title>Butterfly Explorers</title>
<script>
(function () {
  var GALLERY = ${JSON.stringify(GALLERY)};
  var obs = new URLSearchParams(location.search).get('obs');
  // Observation links never depend on the species name: open the observation directly
  if (obs) { location.replace(GALLERY + '?obs=' + encodeURIComponent(obs)); return; }
  var file = location.pathname.split('/').pop();
  if (location.pathname.indexOf('/s/') !== 0 || file.slice(-5) !== '.html') { location.replace('https://www.butterflyexplorers.com/'); return; }
  var parts = file.slice(0, -5).split('-');
  var epithet = parts.length > 1 ? parts.slice(1).join('-') : parts[0];
  var search = GALLERY + '?species=' + encodeURIComponent(parts.join(' '));
  fetch('/species-index.json').then(function (r) { return r.json(); }).then(function (list) {
    // Same species epithet under a new genus (the usual kind of rename)
    var same = list.filter(function (x) { return x.epithet === epithet; });
    if (same.length === 1) { location.replace(same[0].url); return; }
    location.replace(same.length > 1 ? GALLERY + '?species=' + encodeURIComponent(epithet) : search);
  }).catch(function () { location.replace(search); });
})();
</script>
</head><body><p><a href="https://www.butterflyexplorers.com/">Butterfly Explorers</a></p></body></html>
`);
  console.log(`Built ${Object.keys(all).length} share pages from ${obs.length} observations`);
}

main().catch(e => { console.error(e); process.exit(1); });
