const fs = require('fs');
const { Resvg } = require('@resvg/resvg-js');

const src = process.argv[2] || 'pelican/pelican-on-bicycle.svg';
const out = process.argv[3] || 'pelican/pelican-on-bicycle.png';
const zoom = Number(process.argv[4] || 2);

const svg = fs.readFileSync(src, 'utf8');
const resvg = new Resvg(svg, {
  fitTo: { mode: 'zoom', value: zoom },
  shapeRendering: 2,
  textRendering: 2,
});
const r = resvg.render();
const { width, height } = r;
const png = r.asPng();
fs.writeFileSync(out, png);
console.log(`${out}  ${width}x${height}  @${zoom}x  ${(png.length / 1024).toFixed(1)} KB`);
