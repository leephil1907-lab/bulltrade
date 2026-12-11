#!/usr/bin/env python3
"""
Render the page PNGs used for review when a PDF viewer is not available.

    python tools/ebooks/preview.py

Writes ebook-preview/ (gitignored): one PNG per page, a 2x2 "hero" sheet of the
pages that carry the design, an all-pages overview, an index.html reader, and
copies of the two PDFs so the reader works when served on its own.
"""
import os
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(ROOT, "ebook-preview")
DOWNLOADS = os.path.join(ROOT, "public", "downloads")
SLUG = "cheat-guide-2026-preview"


def main():
    import pypdfium2 as pdfium
    from PIL import Image

    os.makedirs(OUT, exist_ok=True)
    pdf = pdfium.PdfDocument(os.path.join(DOWNLOADS, SLUG + "-a4.pdf"))
    pages = []
    for i in range(len(pdf)):
        img = pdf[i].render(scale=2.4).to_pil().convert("RGB")
        img.save(os.path.join(OUT, "page-%02d.png" % (i + 1)))
        pages.append(img)

    w, h = pages[0].size
    pad, gap, bg = 46, 26, (29, 15, 8)

    def sheet(picks, thumb_w, name, cols):
        thumbs = [pages[i].resize((thumb_w, int(h * thumb_w / w)), Image.LANCZOS) for i in picks]
        tw, th = thumbs[0].size
        rows = (len(thumbs) + cols - 1) // cols
        canvas = Image.new("RGB", (pad * 2 + tw * cols + gap * (cols - 1),
                                   pad * 2 + th * rows + gap * (rows - 1)), bg)
        for idx, t in enumerate(thumbs):
            canvas.paste(t, (pad + (idx % cols) * (tw + gap), pad + (idx // cols) * (th + gap)))
        canvas.save(os.path.join(OUT, name))
        print("  %s  %dx%d" % (name, canvas.size[0], canvas.size[1]))

    # single-page cover at review resolution
    pdf[0].render(scale=2.9).to_pil().convert("RGB").save(os.path.join(OUT, "cover.png"))
    print("  cover.png  %dx%d" % Image.open(os.path.join(OUT, "cover.png")).size)

    sheet([0, 3, 4, 5], 780, "hero.png", 2)
    sheet(range(len(pages)), 520, "overview.png", 2)

    for size in ("a4", "letter"):
        src = os.path.join(DOWNLOADS, "%s-%s.pdf" % (SLUG, size))
        if os.path.exists(src):
            shutil.copy2(src, os.path.join(OUT, "%s-%s.pdf" % (SLUG, size)))

    print("preview ready in", OUT)


if __name__ == "__main__":
    main()
