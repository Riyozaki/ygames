# Артефакты

## assets/pelican-on-bicycle.svg

Векторная иллюстрация «пеликан на велосипеде» (viewBox 800×600, без шрифтов и внешних ресурсов).

PNG-рендеры (прозрачный фон не используется — небо нарисовано прямоугольником):

| файл | размер |
| --- | --- |
| `assets/pelican-on-bicycle.png` | 1600×1200 (итоговый PNG) |
| `assets/preview/pelican-800.png` | 800×600 (быстрый просмотр) |
| `assets/preview/pelican-2400.png` | 2400×1800 (для печати) |

### Как пересобрать PNG из SVG

В ImageMagick в песочнице нет SVG-делегата, поэтому рендер идёт через `@resvg/resvg-js`:

```bash
mkdir -p .svg2png && cd .svg2png && npm i @resvg/resvg-js && cd ..
node .svg2png/render.mjs assets/pelican-on-bicycle.svg assets/pelican-on-bicycle.png 1600
```

`.svg2png/` добавлен в `.gitignore`.
