#!/usr/bin/env python3
"""
Ebook builder.

    python tools/ebooks/build.py            # every product, both page sizes
    python tools/ebooks/build.py --only cheat --size a4

Outputs land in public/downloads/. The build is deterministic: same source,
same PDFs. Fonts are the site's own, cut to static instances at build time, so
nothing here depends on a font server or a browser.
"""
import argparse
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))

from reportlab.lib.units import mm
from reportlab.platypus import (BaseDocTemplate, Frame, NextPageTemplate,
                                PageBreak, PageTemplate)

from tools.ebooks import brand as B
from tools.ebooks import blocks
from tools.ebooks.blocks import STATE
from tools.ebooks import content as C
from tools.ebooks.fonts import register as register_fonts

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT_DIR = os.path.join(ROOT, "public", "downloads")
LOGO = os.path.join(ROOT, "public", "assets", "img", "brand", "logo-full.png")


# ------------------------------------------------------------------ furniture --
def _page_bg(c, g):
    c.setFillColor(B.BG)
    c.rect(0, 0, g.width, g.height, stroke=0, fill=1)


def draw_cover(c, g, book):
    """Deep-brown field, gold frame, cream seal, title stack, faint candle motif."""
    c.saveState()
    c.linearGradient(0, g.height, 0, 0,
                     (B.BROWN_800, B.BROWN_600, B.BROWN_800), (0, 0.55, 1), extend=True)

    # faint rising candles behind the title — texture, not decoration
    c.saveState()
    c.setFillColor(B.Color(211 / 255, 168 / 255, 119 / 255, alpha=0.10))
    base_y = g.height * 0.18
    heights = [26, 44, 34, 62, 52, 78, 68, 96, 86, 112]
    step = g.width / (len(heights) + 3)
    for i, hh in enumerate(heights):
        x = step * (i + 2)
        c.rect(x - 5, base_y, 10, hh, stroke=0, fill=1)
        c.setLineWidth(1.1)
        c.setStrokeColor(B.Color(211 / 255, 168 / 255, 119 / 255, alpha=0.10))
        c.line(x, base_y - 9, x, base_y + hh + 12)
        c.setFillColor(B.Color(211 / 255, 168 / 255, 119 / 255, alpha=0.10))
    c.restoreState()

    # gold frame
    inset = 11 * mm
    c.setStrokeColor(B.Color(211 / 255, 168 / 255, 119 / 255, alpha=0.75))
    c.setLineWidth(0.9)
    c.rect(inset, inset, g.width - 2 * inset, g.height - 2 * inset, stroke=1, fill=0)
    c.setStrokeColor(B.Color(211 / 255, 168 / 255, 119 / 255, alpha=0.30))
    c.setLineWidth(0.45)
    c.rect(inset + 4, inset + 4, g.width - 2 * inset - 8, g.height - 2 * inset - 8,
           stroke=1, fill=0)

    # cream seal with the horn mark
    seal_r = 26 * mm
    cx, cy = g.width / 2, g.height - 92 * mm
    c.setFillColor(B.BG)
    c.circle(cx, cy, seal_r, stroke=0, fill=1)
    c.setStrokeColor(B.GOLD)
    c.setLineWidth(1.1)
    c.circle(cx, cy, seal_r, stroke=1, fill=0)
    c.circle(cx, cy, seal_r + 3.2, stroke=1, fill=0)
    if os.path.exists(LOGO):
        size = seal_r * 1.52
        c.drawImage(LOGO, cx - size / 2, cy - size / 2, size, size,
                    mask="auto", preserveAspectRatio=True)

    # title stack
    c.setFillColor(B.GOLD_LIGHT)
    c.setFont(B.FONT_SEMI, 8.2)
    c.drawCentredString(cx, cy - seal_r - 30, "BLOCKCHAIN BULLHORN", charSpace=3.4)

    c.setFillColor(B.BG)
    c.setFont(B.FONT_BOLD, 33)
    c.drawCentredString(cx, cy - seal_r - 68, "The Crypto")
    c.setFillColor(B.GOLD)
    c.setFont(B.FONT_BOLD, 54)
    c.drawCentredString(cx, cy - seal_r - 122, "Cheat Guide")
    c.setFillColor(B.GOLD_LIGHT)
    c.setFont(B.FONT_SERIF_IT, 14)
    c.drawCentredString(cx, cy - seal_r - 146, "Solo edition  ·  2026")

    # rule
    c.setStrokeColor(B.GOLD)
    c.setLineWidth(1.4)
    c.line(cx - 26, cy - seal_r - 166, cx + 26, cy - seal_r - 166)

    c.setFillColor(B.BG)
    c.setFont(B.FONT_SERIF_IT, 12.4)
    c.drawCentredString(cx, cy - seal_r - 188,
                        "The reference you keep open while the chart is open.")

    # footer line
    c.setFillColor(B.Color(248 / 255, 241 / 255, 224 / 255, alpha=0.62))
    c.setFont(B.FONT_MED, 7.4)
    c.drawCentredString(cx, inset + 26, "EDUCATION  ·  NOT FINANCIAL ADVICE", charSpace=1.6)
    c.restoreState()


def draw_plain(c, g, book):
    _page_bg(c, g)


def draw_furniture(c, g, book):
    """Running head, hairline, and folio — drawn at page end."""
    top = g.height - g.margin_top
    c.setFillColor(B.GOLD_DEEP)
    c.setFont(B.FONT_SEMI, 6.9)
    c.drawString(g.margin_side, top + 22, STATE["section"].upper(), charSpace=1.7)
    c.setFillColor(B.INK_DIM)
    c.setFont(B.FONT_MED, 6.9)
    c.drawRightString(g.width - g.margin_side, top + 22, book["running_head"].upper())
    c.setStrokeColor(B.LINE)
    c.setLineWidth(0.6)
    c.line(g.margin_side, top + 15, g.width - g.margin_side, top + 15)

    # folio
    footer_y = g.margin_bottom - 20
    c.setStrokeColor(B.LINE)
    c.line(g.margin_side, footer_y + 13, g.width - g.margin_side, footer_y + 13)
    c.setFillColor(B.INK_DIM)
    c.setFont(B.FONT, 7.2)
    c.drawString(g.margin_side, footer_y, book["footer"])
    num = c.getPageNumber() - book["front_pages"]
    if num >= 1:  # no folio on the contents page itself
        c.setFont(B.FONT_SEMI, 8.4)
        c.setFillColor(B.INK_SOFT)
        c.drawRightString(g.width - g.margin_side, footer_y - 0.6, str(num))


def draw_body(c, g, book):
    _page_bg(c, g)


KINDS = {"cover": draw_cover, "plain": draw_plain, "body": draw_body}


class Book(BaseDocTemplate):
    """Doc template that also feeds the contents page its page numbers."""

    def __init__(self, filename, geometry, book, **kw):
        BaseDocTemplate.__init__(
            self, filename, pagesize=(geometry.width, geometry.height),
            leftMargin=geometry.margin_side, rightMargin=geometry.margin_side,
            topMargin=geometry.margin_top, bottomMargin=geometry.margin_bottom,
            title=book["title"], author="Blockchain Bullhorn",
            subject=book["subject"], creator="Blockchain Bullhorn",
            **kw)
        self.book = book
        frame = Frame(geometry.margin_side, geometry.margin_bottom,
                      geometry.measure,
                      geometry.height - geometry.margin_top - geometry.margin_bottom,
                      id="body", leftPadding=0, rightPadding=0,
                      topPadding=0, bottomPadding=0)
        templates = []
        for kind, painter in KINDS.items():
            kw = dict(id=kind, frames=[frame],
                      onPage=lambda c, d, p=painter: p(c, geometry, book))
            if kind == "body":
                # furniture runs at page end: by then the section opener on this
                # page has drawn and STATE holds the right running head
                kw["onPageEnd"] = lambda c, d: draw_furniture(c, geometry, book)
            templates.append(PageTemplate(**kw))
        self.addPageTemplates(templates)

    def afterFlowable(self, flowable):
        key = getattr(flowable, "toc_key", None)
        if key:
            blocks.TOC[key] = max(self.page - self.book["front_pages"], 1)


# ---------------------------------------------------------------------- build --
def build(geometry, book, out_path, dry_run=False):
    register_fonts()
    st = B.styles(geometry)
    if dry_run:
        return C.story(geometry, st, book)

    # pass 1: empty contents, records the folio of each section opener
    blocks.reset_state()
    tmp = out_path + ".pass1"
    Book(tmp, geometry, book).multiBuild(C.story(geometry, st, book))
    pages = dict(blocks.TOC)
    if os.path.exists(tmp):
        os.remove(tmp)

    # pass 2: same document, now with the numbers filled in
    blocks.reset_state()
    blocks.TOC.update(pages)
    doc = Book(out_path, geometry, book)
    doc.multiBuild(C.story(geometry, st, book))
    return doc


def main(argv=None):
    ap = argparse.ArgumentParser(description="Build the Blockchain Bullhorn ebooks.")
    ap.add_argument("--only", default="all", choices=["all"] + list(C.JOBS))
    ap.add_argument("--size", default="all", choices=["all", "a4", "letter"])
    ap.add_argument("--dry-run", action="store_true", help="parse only, write nothing")
    args = ap.parse_args(argv)

    os.makedirs(OUT_DIR, exist_ok=True)
    jobs = C.JOBS if args.only == "all" else {args.only: C.JOBS[args.only]}
    sizes = B.SIZES if args.size == "all" else {args.size: B.SIZES[args.size]}

    made = []
    for key, book in jobs.items():
        for size_name, geometry in sizes.items():
            out = os.path.join(OUT_DIR, "%s-%s.pdf" % (book["slug"], size_name))
            build(geometry, book, out, dry_run=args.dry_run)
            if not args.dry_run:
                made.append((out, os.path.getsize(out)))
                print("  ✔ %s  (%s, %.0f kB)" % (os.path.basename(out), size_name,
                                                 os.path.getsize(out) / 1024))
    if args.dry_run:
        print("dry run ok — nothing written")
    return made


if __name__ == "__main__":
    main()
