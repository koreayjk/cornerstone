// Builds the school's certificate seal (img/seal-cert.png and .webp) from the blank gold foil
// base (tools/seal/seal-base.png, AI-generated with Higgsfield and cut out by cutout.py): the
// school's name around the band, the crest in the middle and the founding year, all pressed into
// the foil (a dark impression with a light edge). Typed lettering, so the name is always exact.
// Usage: node tools/seal/build.js   (needs Playwright; writes img/seal-cert.png and .webp)
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', '..');
const b64 = f => fs.readFileSync(path.join(root, f)).toString('base64');
const S = 720, C = S / 2;
const html = `<!doctype html><html><head><style>
@font-face{font-family:IT;src:url(data:font/woff2;base64,${b64('fonts/inter-tight-latin-var.woff2')}) format('woff2');font-weight:400 700}
html,body{margin:0;background:transparent}svg{display:block}
text{font-family:IT;font-weight:650}
</style></head><body>
<svg id="s" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}" xmlns="http://www.w3.org/2000/svg">
<defs>
  <!-- top band: clockwise arc, baseline inside; bottom band: counter-clockwise arc, baseline outside -->
  <path id="top" d="M ${C - 186} ${C} A 186 186 0 0 1 ${C + 186} ${C}"/>
  <path id="bot" d="M ${C - 222} ${C} A 222 222 0 0 0 ${C + 222} ${C}"/>
  <filter id="press" x="-10%" y="-10%" width="120%" height="120%">
    <feOffset in="SourceAlpha" dx="1.4" dy="1.6" result="o"/><feFlood flood-color="#FFF3C4" flood-opacity=".75"/><feComposite in2="o" operator="in" result="hi"/>
    <feMerge><feMergeNode in="hi"/><feMergeNode in="SourceGraphic"/></feMerge>
  </filter>
</defs>
<image href="data:image/png;base64,${b64('tools/seal/seal-base.png')}" width="${S}" height="${S}"/>
<g filter="url(#press)" fill="#5A3F0C" fill-opacity=".86">
  <circle cx="${C}" cy="${C}" r="166" fill="none" stroke="#5A3F0C" stroke-opacity=".7" stroke-width="2.2"/>
  <circle cx="${C}" cy="${C}" r="159" fill="none" stroke="#5A3F0C" stroke-opacity=".5" stroke-width="1"/>
  <text font-size="31" letter-spacing="0"><textPath href="#top" startOffset="50%" text-anchor="middle" textLength="528" lengthAdjust="spacing">CORNERSTONE CHRISTIAN ACADEMY</textPath></text>
  <text font-size="25"><textPath href="#bot" startOffset="50%" text-anchor="middle" textLength="410" lengthAdjust="spacing">BRAZOS VALLEY · BRYAN, TEXAS</textPath></text>
  <path d="M ${C - 204} ${C - 9} l 7 9 l -7 9 l -7 -9 z M ${C + 204} ${C - 9} l 7 9 l -7 9 l -7 -9 z"/>
  <image id="crest" x="${C - 57}" y="${C - 126}" width="114" height="163"/>
  <text x="${C}" y="${C + 68}" font-size="17" text-anchor="middle" letter-spacing="5">OFFICIAL SEAL</text>
  <path d="M ${C - 70} ${C + 88} H ${C + 70}" stroke="#5A3F0C" stroke-opacity=".6" stroke-width="1.4"/>
  <text x="${C}" y="${C + 122}" font-size="27" text-anchor="middle" letter-spacing="6">2002</text>
  <path d="M ${C - 66} ${C + 113} l 5 -5 l 5 5 l -5 5 z M ${C + 56} ${C + 113} l 5 -5 l 5 5 l -5 5 z"/>
</g>
</svg>
<script>
// the crest as an impression in the foil: dark gold where the crest is dark, lighter where it is light
const img = new Image();
img.onload = () => {
  const cv = document.createElement('canvas'); cv.width = 280; cv.height = 400;
  const g = cv.getContext('2d'); g.drawImage(img, 0, 0, 280, 400);
  const d = g.getImageData(0, 0, 280, 400), p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    const l = (0.3 * p[i] + 0.59 * p[i + 1] + 0.11 * p[i + 2]) / 255, k = Math.pow(l, 0.8);
    p[i] = 74 + (176 - 74) * k; p[i + 1] = 50 + (138 - 50) * k; p[i + 2] = 10 + (52 - 10) * k;
  }
  g.putImageData(d, 0, 0);
  document.getElementById('crest').setAttribute('href', cv.toDataURL());
  document.fonts.ready.then(() => { document.title = 'ready' });
};
img.src = 'data:image/png;base64,${b64('img/crest.png')}';
</script></body></html>`;
(async () => {
  const b = await chromium.launch(), pg = await b.newPage({ viewport: { width: S, height: S } });
  await pg.setContent(html); await pg.waitForFunction(() => document.title === 'ready');
  const buf = await pg.locator('#s').screenshot({ omitBackground: true });
  await b.close();
  fs.writeFileSync(path.join(__dirname, 'seal-full.png'), buf);   // not committed; export.py makes the portal's copies
  console.log('rendered tools/seal/seal-full.png; now run: python3 tools/seal/export.py');
})();
