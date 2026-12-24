# art/ — векторные ассеты

## pelican-on-bicycle.svg / .png

Рукописный SVG «пеликан на велосипеде» (задание пришло hex-строкой:
`сделай SVG пеликана на велосипеде и покажи png`).

- `pelican-on-bicycle.svg` — исходник, viewBox `0 0 1000 700`, чистый вектор:
  градиенты в `<defs>`, переиспользуемые блоки `<g id="spokes">`, `<g id="foot">`,
  маска горлового мешка под рыбкой через `clipPath`. Никаких растровых вставок,
  текста и фильтров — SVG рисуется любым конвейером (браузер, resvg, librsvg).
- `pelican-on-bicycle.png` — растер 2000×1400 (ровно 2× от viewBox).

Слои (сзади вперёд): небо + солнце + облака → холмы, кусты, деревья → дорога,
травка, цветы → линии скорости → тень → велосипёд (колёса, рама, цепь, седло,
руль, фляга, дальний шатун и лапа) → пеликан (хвост, тело-шея-голова единым
контуром, клюв и горловой мешок с рыбкой, каска, глаз, крыло-рука, шарф,
ближняя лапа) → трава на переднем плане.

### Как пересобрать PNG

```bash
npm i --no-save @resvg/resvg-js        # node_modules в .gitignore
node -e "
const fs=require('fs'),{Resvg}=require('@resvg/resvg-js');
const r=new Resvg(fs.readFileSync('art/pelican-on-bicycle.svg','utf8'),{fitTo:{mode:'width',value:2000}});
fs.writeFileSync('art/pelican-on-bicycle.png', r.render().asPng());"
```

Либо без Node: `rsvg-convert -w 2000 art/pelican-on-bicycle.svg -o art/pelican-on-bicycle.png`
или `inkscape art/pelican-on-bicycle.svg --export-type=png -w 2000`.
