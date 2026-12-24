# ygames

Game assets and tooling.

## Assets

| File | Description |
| --- | --- |
| [`assets/pelican-bicycle.svg`](assets/pelican-bicycle.svg) | Vector illustration of a pelican riding a bicycle (900×640 viewBox, hand-written SVG). |
| [`assets/pelican-bicycle.png`](assets/pelican-bicycle.png) | Rendered PNG of the above at 1400×996. |

## Rendering SVG → PNG

The renderer uses [`@resvg/resvg-js`](https://www.npmjs.com/package/@resvg/resvg-js), which
produces the same output as a browser without needing a headless browser.

```bash
npm install
npm run render:pelican                       # assets/pelican-bicycle.svg -> assets/pelican-bicycle.png (1400px)
node scripts/render-svg.js in.svg out.png 900   # any SVG, custom width
```

`scripts/render-svg.js` takes an input SVG, an output PNG path and an optional target width
(in pixels). Without a width the SVG is rendered at its natural size.
