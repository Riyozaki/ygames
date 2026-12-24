#!/usr/bin/env node
// SVG -> PNG renderer (resvg). Usage:
//   node scripts/render-svg.js <in.svg> <out.png> [width]
// Requires: npm install  (@resvg/resvg-js)

const fs = require('fs');
const { Resvg } = require('@resvg/resvg-js');

const [, , inFile, outFile, widthArg] = process.argv;

if (!inFile || !outFile) {
  console.error('usage: node scripts/render-svg.js <in.svg> <out.png> [width]');
  process.exit(1);
}

const svg = fs.readFileSync(inFile);
const width = widthArg ? parseInt(widthArg, 10) : null;

const resvg = new Resvg(svg, {
  fitTo: width ? { mode: 'width', value: width } : { mode: 'original' },
  font: { loadSystemFonts: true },
});

fs.writeFileSync(outFile, resvg.render().asPng());
console.log(`${inFile} -> ${outFile} (width=${width || 'native'})`);
