#!/usr/bin/env python3
"""Generates assets/pelican-bike.svg - a pelican riding a bicycle (flat vector style).

Usage:  python3 tools/gen_pelican_svg.py
Then rasterise it, e.g. with resvg:
    npx @resvg/resvg-js-cli assets/pelican-bike.svg assets/pelican-bike.png
"""
import math
import os

W, H = 900, 640
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(HERE, "assets", "pelican-bike.svg")

INK = "#33322e"


def spokes(cx, cy, r, n=12, offset=7.5):
    out = []
    for i in range(n):
        a = math.radians(offset + i * 360.0 / n)
        out.append(
            f'<line x1="{cx}" y1="{cy}" x2="{cx + r * math.cos(a):.1f}" y2="{cy + r * math.sin(a):.1f}"/>'
        )
    return "\n        ".join(out)


def stroke(d, color, w, outline=INK, ow=None, cap="round"):
    """Two-pass outlined stroke (outline underneath, colour on top)."""
    s = []
    if outline:
        s.append(
            f'<path d="{d}" fill="none" stroke="{outline}" stroke-width="{ow or w + 4}" '
            f'stroke-linecap="{cap}" stroke-linejoin="round"/>'
        )
    s.append(
        f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{w}" '
        f'stroke-linecap="{cap}" stroke-linejoin="round"/>'
    )
    return "\n      ".join(s)


def shape(d, fill, sw=3.4, extra=""):
    return (
        f'<path d="{d}" fill="{fill}" stroke="{INK}" stroke-width="{sw}" '
        f'stroke-linejoin="round" stroke-linecap="round"{extra}/>'
    )


# ---------------------------------------------------------------- geometry
REAR = (250, 455)
FRONT = (660, 455)
BB = (430, 455)          # bottom bracket
HT = (610, 340)          # head tube top
HB = (622, 388)          # head tube bottom
SC = (392, 344)          # seat cluster
PED_A = (467, 497)       # front pedal
PED_B = (393, 413)       # rear pedal
BAR_BACK = (578, 288)    # left end of the handlebar
BAR_FRONT = (664, 320)   # right end of the handlebar

svg = []
svg.append(
    f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" '
    f'role="img" aria-label="A pelican riding a bicycle">'
)

# ------------------------------------------------------------------ defs
svg.append(
    """  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#a9dcf2"/>
      <stop offset="0.6" stop-color="#d8eef9"/>
      <stop offset="1" stop-color="#f2f8ef"/>
    </linearGradient>
    <linearGradient id="feathers" x1="0.1" y1="0" x2="0.2" y2="1">
      <stop offset="0" stop-color="#ffffff"/>
      <stop offset="0.55" stop-color="#fdfaf1"/>
      <stop offset="1" stop-color="#e6dfcb"/>
    </linearGradient>
    <linearGradient id="wing" x1="0" y1="0" x2="0.3" y2="1">
      <stop offset="0" stop-color="#fbf7ec"/>
      <stop offset="1" stop-color="#ddd5be"/>
    </linearGradient>
    <linearGradient id="beak" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffd06a"/>
      <stop offset="1" stop-color="#f0a63a"/>
    </linearGradient>
    <linearGradient id="pouch" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#f6b64b"/>
      <stop offset="1" stop-color="#e1862c"/>
    </linearGradient>
    <linearGradient id="frame" gradientUnits="userSpaceOnUse" x1="0" y1="290" x2="0" y2="470">
      <stop offset="0" stop-color="#ef6a5c"/>
      <stop offset="1" stop-color="#d2402f"/>
    </linearGradient>
    <radialGradient id="sun" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#fff3bf"/>
      <stop offset="0.6" stop-color="#ffe391"/>
      <stop offset="1" stop-color="#ffd76a"/>
    </radialGradient>
  </defs>"""
)

# ------------------------------------------------------------- background
svg.append('  <rect width="900" height="640" fill="url(#sky)"/>')
svg.append('  <circle cx="822" cy="68" r="72" fill="#fff6d6" opacity="0.35"/>')
svg.append('  <circle cx="822" cy="68" r="44" fill="url(#sun)"/>')

for cx, cy, sc in ((150, 118, 1.0), (470, 74, 0.72), (86, 248, 0.55)):
    svg.append(
        f'  <g transform="translate({cx},{cy}) scale({sc})" fill="#ffffff" opacity="0.9">'
        '<ellipse cx="0" cy="0" rx="46" ry="24"/>'
        '<ellipse cx="38" cy="6" rx="34" ry="18"/>'
        '<ellipse cx="-34" cy="8" rx="28" ry="15"/>'
        '<ellipse cx="6" cy="-18" rx="24" ry="16"/>'
        "</g>"
    )

svg.append(
    '  <g fill="none" stroke="#7d8fa0" stroke-width="2.6" stroke-linecap="round" opacity="0.8">'
    '<path d="M 690 148 q 9 -9 18 0 q 9 -9 18 0"/>'
    '<path d="M 742 126 q 7 -7 14 0 q 7 -7 14 0"/>'
    "</g>"
)

svg.append(
    '  <path d="M 0 560 L 0 505 Q 120 455 250 500 Q 360 536 470 505 Q 600 468 720 505 '
    'Q 820 532 900 505 L 900 560 Z" fill="#a8d894"/>'
)
svg.append(
    '  <path d="M 0 560 L 0 528 Q 150 500 300 528 Q 460 556 620 524 Q 780 494 900 522 L 900 560 Z" '
    'fill="#bfe6a2"/>'
)
svg.append('  <rect x="0" y="556" width="900" height="84" fill="#cdead0"/>')
svg.append('  <path d="M 0 566 H 900" stroke="#b6dda9" stroke-width="6" opacity="0.7"/>')

for gx, gy in ((70, 560), (150, 562), (800, 558), (865, 561), (520, 561)):
    svg.append(
        f'  <path d="M {gx} {gy} q -4 -16 -12 -22 M {gx} {gy} q 1 -18 6 -26 M {gx} {gy} q 6 -15 15 -20" '
        'fill="none" stroke="#7fb463" stroke-width="3" stroke-linecap="round"/>'
    )

svg.append('  <ellipse cx="452" cy="566" rx="255" ry="17" fill="#2f5c2a" opacity="0.18"/>')
svg.append('  <ellipse cx="452" cy="566" rx="175" ry="10" fill="#2f5c2a" opacity="0.14"/>')

# --------------------------------------------------------- far leg (behind)
svg.append(
    '  <g id="leg-far">'
    + stroke("M 416 338 C 428 358 430 376 420 390 C 412 400 402 402 394 402", "#e79a48", 12)
    + "</g>"
)

# ---------------------------------------------------------------- bicycle
svg.append('  <g id="bicycle">')

for cx, cy in (REAR, FRONT):
    svg.append(f'  <circle cx="{cx}" cy="{cy}" r="105" fill="none" stroke="#2b2b2f" stroke-width="14"/>')
    svg.append(
        f'  <g stroke="#c6ccd3" stroke-width="2.2" opacity="0.95">\n        {spokes(cx, cy, 84)}\n      </g>'
    )
    svg.append(f'  <circle cx="{cx}" cy="{cy}" r="86" fill="none" stroke="#d8dde3" stroke-width="5"/>')
    svg.append(f'  <circle cx="{cx}" cy="{cy}" r="9" fill="#9aa2ab" stroke="{INK}" stroke-width="2.6"/>')
    svg.append(
        f'  <path d="M {cx - 74} {cy - 74} a 105 105 0 0 1 104 4" fill="none" stroke="#6b6b72" '
        'stroke-width="4" opacity="0.55" stroke-linecap="round"/>'
    )

tubes = [
    f"M {BB[0]} {BB[1]} L {SC[0]} {SC[1]}",                              # seat tube
    f"M {SC[0]} {SC[1]} L {HT[0]} {HT[1]}",                              # top tube
    f"M {HB[0]} {HB[1]} L {BB[0]} {BB[1]}",                              # down tube
    f"M {BB[0]} {BB[1]} C 370 455 300 455 {REAR[0]} {REAR[1]}",         # chainstay
    f"M {SC[0]} {SC[1]} L {REAR[0]} {REAR[1]}",                          # seatstay
    f"M {HT[0]} {HT[1]} L {HB[0]} {HB[1]}",                              # head tube
    f"M {HB[0]} {HB[1]} C 636 414 651 437 {FRONT[0]} {FRONT[1]}",        # fork
]
for d in tubes:
    svg.append("  " + stroke(d, "url(#frame)", 11, INK, 15))

# rear cog
svg.append(f'  <circle cx="{REAR[0]}" cy="{REAR[1]}" r="15" fill="#b9c0c8" stroke="{INK}" stroke-width="2.4"/>')

# chainring + crank
svg.append(f'  <circle cx="{BB[0]}" cy="{BB[1]}" r="34" fill="#d5dae0" stroke="{INK}" stroke-width="3"/>')
svg.append(f'  <circle cx="{BB[0]}" cy="{BB[1]}" r="13" fill="#b6bdc5" stroke="{INK}" stroke-width="2.4"/>')
for k in range(5):
    a = math.radians(18 + k * 72)
    x2 = BB[0] + 30 * math.cos(a)
    y2 = BB[1] + 30 * math.sin(a)
    svg.append(
        f'  <path d="M {BB[0]} {BB[1]} L {x2:.1f} {y2:.1f}" stroke="#9aa1a9" stroke-width="4.5" stroke-linecap="round"/>'
    )
svg.append(stroke(f"M {BB[0]} {BB[1]} L {PED_A[0]} {PED_A[1]}", "#8f979f", 8, INK, 11))
svg.append(stroke(f"M {BB[0]} {BB[1]} L {PED_B[0]} {PED_B[1]}", "#8f979f", 8, INK, 11))
for px, py in (PED_A, PED_B):
    svg.append(
        f'  <rect x="{px - 15}" y="{py - 2}" width="30" height="8" rx="3" fill="#3c3c41" stroke="{INK}" stroke-width="2"/>'
    )

# chain: runs round the chainring and the rear cog
svg.append(
    f'  <path d="M {REAR[0]} 441 L {BB[0]} 418 A 37 37 0 1 1 {BB[0]} 492 L {REAR[0]} 469" '
    'fill="none" stroke="#8b939b" stroke-width="4" stroke-linecap="round"/>'
)
svg.append(
    f'  <path d="M {REAR[0]} 441 L {BB[0]} 418 M {REAR[0]} 469 L {BB[0]} 492" fill="none" '
    'stroke="#c3cad1" stroke-width="1.6" stroke-linecap="round" opacity="0.8"/>'
)

# seat post + saddle (the saddle pokes out behind the bird)
svg.append(stroke(f"M {SC[0]} {SC[1]} L 356 310", "#a8afb7", 8, INK, 11))
svg.append(
    shape(
        "M 282 314 C 286 300 306 292 330 293 C 350 294 362 302 366 312 "
        "C 356 320 306 322 282 314 Z",
        "#4b4740",
        3,
    )
)
svg.append(
    '  <path d="M 300 304 C 316 299 338 300 350 306" fill="none" stroke="#6e675e" '
    'stroke-width="3" stroke-linecap="round" opacity="0.8"/>'
)

svg.append("  </g>")

# ------------------------------------------------- far foot (on its pedal)
svg.append(
    '  <g id="foot-far">'
    + shape(
        "M 386 394 C 392 389 400 388 406 391 C 410 393 414 391 418 393 "
        "C 423 395 423 402 418 405 C 410 408 398 408 390 405 "
        "C 383 402 382 397 386 394 Z",
        "#eda04c",
        2.6,
    )
    + '  <path d="M 404 391 C 406 397 406 403 405 407" fill="none" stroke="#c9801f" '
    'stroke-width="2.2" stroke-linecap="round" opacity="0.7"/>'
    + "</g>"
)

# ------------------------------------------------------------ near leg
svg.append(
    '  <g id="leg-near">'
    + stroke("M 452 334 C 466 364 474 396 472 422 C 471 446 466 466 462 482", "#f0a851", 14)
    + shape(
        "M 456 479 C 462 472 470 470 477 473 C 482 475 486 471 492 472 "
        "C 500 473 506 477 505 483 C 504 490 494 495 480 495 "
        "C 466 495 452 490 453 484 C 453 482 454 480 456 479 Z",
        "#f7b662",
        2.8,
    )
    + '  <path d="M 477 474 C 480 482 480 490 478 494" fill="none" stroke="#cf8a2e" '
    'stroke-width="2.2" stroke-linecap="round" opacity="0.75"/>'
    + '  <path d="M 492 473 C 495 480 495 487 493 493" fill="none" stroke="#cf8a2e" '
    'stroke-width="2.2" stroke-linecap="round" opacity="0.75"/>'
    + "</g>"
)

# ---------------------------------------------------------------- pelican
svg.append('  <g id="pelican">')

# neck (behind the body)
svg.append(stroke("M 466 228 C 518 212 554 182 560 110", "url(#feathers)", 33, INK, 39))

# reaching wing - the arm part is drawn behind the body so its root is hidden
svg.append(
    shape(
        "M 484 212 C 542 214 602 248 648 286 C 657 294 659 307 650 312 "
        "C 634 299 588 268 476 252 C 471 237 475 217 484 212 Z",
        "url(#feathers)",
        3.4,
    )
)

# tail feathers
svg.append(
    shape(
        "M 344 244 C 312 226 274 218 244 226 C 262 242 274 262 278 282 "
        "C 292 292 318 288 336 272 C 344 264 348 254 344 244 Z",
        "#e9e2cf",
        3.2,
    )
)
svg.append(
    '  <g fill="none" stroke="#bdb49c" stroke-width="2.4" stroke-linecap="round">'
    '<path d="M 300 232 C 292 250 290 268 294 284"/>'
    '<path d="M 324 234 C 316 250 314 266 318 280"/>'
    "</g>"
)

# body
svg.append(
    shape(
        "M 342 308 C 324 280 320 246 332 212 C 346 170 394 144 452 144 "
        "C 508 144 548 168 562 204 C 573 230 579 260 572 288 "
        "C 563 320 524 344 474 347 C 426 350 374 336 342 308 Z",
        "url(#feathers)",
        3.6,
    )
)

# folded wing over the body
svg.append(
    shape(
        "M 514 204 C 472 184 416 188 382 212 C 354 232 344 266 360 288 "
        "C 378 312 416 318 452 310 C 492 301 516 272 522 242 C 525 222 522 210 514 204 Z",
        "url(#wing)",
        3.4,
    )
)
svg.append(
    '  <g fill="none" stroke="#b9ae93" stroke-width="2.6" stroke-linecap="round">'
    '<path d="M 400 206 C 374 226 360 250 358 280"/>'
    '<path d="M 430 198 C 406 218 394 244 394 274"/>'
    '<path d="M 460 197 C 438 216 428 240 428 266"/>'
    "</g>"
)

# pouch (gular pouch) - before the head so the face overlaps its base
svg.append('  <g id="head" transform="translate(-4,-14)">')
svg.append(
    shape(
        "M 604 146 C 648 152 708 156 766 146 C 761 196 728 240 678 242 "
        "C 632 243 602 206 604 146 Z",
        "url(#pouch)",
        3.6,
    )
)
svg.append(
    '  <path d="M 616 168 C 640 190 682 198 724 184" fill="none" stroke="#c9761f" '
    'stroke-width="3" opacity="0.55" stroke-linecap="round"/>'
)

# head
svg.append(
    f'  <ellipse cx="572" cy="108" rx="49" ry="43" transform="rotate(-12 572 108)" '
    'fill="url(#feathers)" stroke="#33322e" stroke-width="3.6"/>'
)

# crest - a swept-back nape tuft
svg.append(
    shape(
        "M 520 62 C 510 54 502 42 503 32 C 513 36 521 45 527 56 "
        "C 529 47 532 38 539 33 C 541 42 539 53 534 62 "
        "C 541 55 550 51 558 51 C 557 60 551 68 543 73 Z",
        "#f7f2e4",
        3,
    )
)

# beak (upper mandible)
svg.append(
    shape(
        "M 604 82 C 652 82 712 96 764 124 C 776 129 778 141 766 146 "
        "C 712 151 654 155 610 151 C 601 131 598 102 604 82 Z",
        "url(#beak)",
        3.6,
    )
)
svg.append(
    '  <path d="M 622 102 C 664 102 712 114 750 130" fill="none" stroke="#ffe3a3" '
    'stroke-width="4" opacity="0.7" stroke-linecap="round"/>'
)
svg.append(
    '  <path d="M 640 96 q 10 -4 18 2" fill="none" stroke="#c9761f" stroke-width="3" '
    'stroke-linecap="round" opacity="0.7"/>'
)

# gape (corner of the mouth)
svg.append(
    '  <path d="M 606 84 C 597 102 597 130 608 150" fill="none" stroke="#33322e" '
    'stroke-width="3" stroke-linecap="round"/>'
)

# eye
svg.append('  <circle cx="588" cy="91" r="8.6" fill="#33322e"/>')
svg.append('  <circle cx="590.5" cy="88" r="3.1" fill="#ffffff"/>')

svg.append("  </g>")  # /head

svg.append("  </g>")  # /pelican

# ------------------------------------------------------- handlebar (in front)
svg.append('  <g id="handlebar">')
svg.append(stroke(f"M {HT[0]} {HT[1]} L 614 298", "#a8afb7", 9, INK, 12))
svg.append(
    stroke(
        f"M {BAR_BACK[0]} {BAR_BACK[1]} C 600 279 626 281 640 291 C 652 299 659 309 {BAR_FRONT[0]} {BAR_FRONT[1]}",
        "#a8afb7",
        10,
        INK,
        13,
    )
)
svg.append(
    stroke(
        f"M {BAR_FRONT[0] - 22} {BAR_FRONT[1] - 13} C 646 300 656 310 {BAR_FRONT[0]} {BAR_FRONT[1]}",
        "#5a5750",
        13,
        INK,
        16,
    )
)
svg.append("  </g>")

# ------------------------------- wing tip wrapped over the handlebar grip
svg.append(
    '  <g id="reach-tip">'
    + shape(
        "M 632 286 C 652 284 667 294 666 308 C 665 321 652 327 641 320 "
        "C 631 314 628 290 632 286 Z",
        "url(#feathers)",
        3,
    )
    + '  <path d="M 640 300 C 650 298 658 302 660 310" fill="none" stroke="#b9ae93" '
    'stroke-width="2.4" stroke-linecap="round"/>'
    + "</g>"
)

svg.append("</svg>")

os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, "w", encoding="utf-8") as f:
    f.write("\n".join(svg) + "\n")
print("wrote", OUT, os.path.getsize(OUT), "bytes")
