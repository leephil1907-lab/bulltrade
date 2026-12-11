# Ebook pipeline

Generates the branded product PDFs in `public/downloads/` from source — no
design tool, no browser, no third-party fonts.

```
python3 -m venv .venv-ebooks
.venv-ebooks/bin/pip install reportlab fonttools brotli pillow
.venv-ebooks/bin/python tools/ebooks/build.py                 # all books, both sizes
.venv-ebooks/bin/python tools/ebooks/build.py --size a4 --only preview
```

Outputs are deterministic: same source, same pages, same file sizes.

## Why Python and not the browser

The site ships one runtime dependency (`web-push`) and no headless Chrome. A
build-time Python tool keeps the running app unchanged, and reportlab gives
vector output — diagrams stay sharp at any zoom and the whole 10-page sample is
about 234 kB.

## Fonts are the site's own

`fonts.py` reads the exact `woff2` files the website serves
(`public/assets/fonts/`), decompresses them, and — because Inter ships as a
variable font — cuts static instances at 400 / 500 / 600 / 700. The PDF is
therefore set in the real brand typefaces rather than a lookalike. Instances are
cached in `tools/ebooks/.fonts/` (gitignored, rebuilt on demand).

## Design system

`brand.py` holds the palette, geometry and type scale. Every colour comes from
`public/assets/css/main.css`: cream `#f8f1e0` field, `#3f140c` ink, gold
`#d3a877`, hairlines at `rgba(63,20,12,.14)`, green/red for up/down. Two page
sizes are computed from one source — A4 (210 × 297 mm) and US Letter — with the
measure and type scale derived from the page box, so nothing is reflowed by hand.

| File | Contains |
|---|---|
| `brand.py` | palette, geometry (A4 / Letter), paragraph styles |
| `blocks.py` | callout cards, KPI tiles, tables, checklists, bullets, pull quotes, section openers, running-head state |
| `diagrams.py` | vector candle anatomy, body/wick patterns, structure map, risk curve |
| `content.py` | the writing, the contents page and the job list |
| `build.py` | page furniture (cover, header, folio), two-pass build, CLI |
| `fonts.py` | woff2 → TTF static instances |

## Two-pass build

The contents page needs folios that don't exist until the document is laid out.
`build()` runs the layout once with an empty contents (recording each section
opener's page in `blocks.TOC`), then rebuilds with those numbers filled in.

## Adding a section

1. Write a `section_three(g, st, book)` in `content.py` returning a flowable
   list, starting with a `SetSection(...)` and a `SectionOpener(..., toc_key="03")`.
2. Add its entry to the `Contents([...])` list at the top of `front_matter`.
3. Call it from `story()` and rebuild.

## Rules for the writing

- No invented numbers. Every worked figure shows its arithmetic.
- Diagrams are labelled schematics, never presented as price history.
- No profit claims, no signals, no "guaranteed" anything. The book is education
  and says so on the cover, the inside cover and the last page.
