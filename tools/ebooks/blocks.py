"""
Reusable page furniture: the pieces that make a book page look like a page of
this website — hairline rules, gold-spined callouts, KPI tiles, data tables,
checklists, pull quotes and section openers.

Each block is a reportlab Flowable so it paginates normally: a callout never
splits across pages, and a table keeps its header with its first rows.
"""
from reportlab.lib.units import mm
from reportlab.platypus import Flowable, Paragraph, Spacer, Table, TableStyle
from reportlab.platypus.flowables import HRFlowable

from . import brand as B

# The running head reads this: whichever SetSection last drew wins.
STATE = {"section": "The Crypto Cheat Guide", "number": ""}

# Filled by the first build pass: {"01": 4, ...} — printed page numbers for the
# contents page. reportlab can do this with TableOfContents, but a plain dict we
# fill ourselves keeps the contents page in full control of its own design.
TOC = {}


def reset_state():
    STATE["section"] = "The Crypto Cheat Guide"
    STATE["number"] = ""
    TOC.clear()


class HairLine(HRFlowable):
    def __init__(self, width=None, thickness=0.6, color=None, space_before=6,
                 space_after=6, dash=None):
        super().__init__(width=width or "100%", thickness=thickness,
                         color=color or B.LINE, spaceBefore=space_before,
                         spaceAfter=space_after, dash=dash, hAlign="LEFT")


class Rule(Flowable):
    """Short gold rule — the bookmark under a kicker."""

    def __init__(self, width=38, thickness=2.2, color=None, space_before=4,
                 space_after=10):
        super().__init__()
        self._w, self._t = width, thickness
        self.color = color or B.GOLD
        self.width = width
        self.height = thickness + space_before + space_after
        self._sb, self._sa = space_before, space_after

    def wrap(self, aw, ah):
        return (self.width, self.height)

    def draw(self):
        c = self.canv
        c.setFillColor(self.color)
        c.rect(0, self._sa, self._w, self._t, stroke=0, fill=1)


class SetSection(Flowable):
    """Zero-height marker that updates the running head."""

    def __init__(self, label):
        super().__init__()
        self.label = label
        self.width = 0
        self.height = 0

    def wrap(self, aw, ah):
        return (0, 0)

    def draw(self):
        STATE["section"] = self.label


class Callout(Flowable):
    """White card with a gold spine — the print twin of the site's .exec-note."""

    def __init__(self, title, flowables, st, pad_x=13, pad_y=12, spine=3,
                 accent=None, width=None):
        super().__init__()
        self.title = title
        self.items = flowables
        self.st = st
        self.pad_x, self.pad_y, self.spine = pad_x, pad_y, spine
        self.accent = accent or B.GOLD
        self._width = width
        self._inner = []

    def wrap(self, aw, ah):
        self._outer = self._width or aw
        inner_w = self._outer - 2 * self.pad_x - self.spine
        y = 0
        self._inner = []
        if self.title:
            head = Paragraph(self.title.upper(), self.st["callout_title"])
            hh = head.wrap(inner_w, ah)[1]
            self._inner.append((head, hh, 7))
            y += hh + 7
        for i, f in enumerate(self.items):
            h = f.wrap(inner_w, ah)[1]
            gap = 8 if i else 0
            y += h + gap
            self._inner.append((f, h, gap))
        self.height = y + 2 * self.pad_y
        return (self._outer, self.height)

    def draw(self):
        c = self.canv
        w, h = self._outer, self.height
        c.saveState()
        c.setFillColor(B.CARD)
        c.setStrokeColor(B.LINE)
        c.setLineWidth(0.6)
        c.roundRect(0, 0, w, h, 6, stroke=1, fill=1)
        c.setFillColor(self.accent)
        c.rect(0, 0, self.spine, h, stroke=0, fill=1)
        c.restoreState()

        y = h - self.pad_y
        x = self.pad_x + self.spine
        for f, fh, gap in self._inner:
            y -= gap
            f.drawOn(c, x, y - fh)
            y -= fh


class KpiStrip(Flowable):
    """Three or four equal tiles: big value, small uppercase label."""

    def __init__(self, items, st, gap=8, pad=11, width=None):
        super().__init__()
        self.items = items  # [(value, label), ...]
        self.st = st
        self.gap, self.pad = gap, pad
        self._width = width

    def wrap(self, aw, ah):
        self._outer = self._width or aw
        n = len(self.items)
        tw = (self._outer - self.gap * (n - 1)) / n
        self._tiles = []
        tallest = 0
        for value, label in self.items:
            v = Paragraph(value, self.st["kpi_val"])
            l = Paragraph(label.upper(), self.st["kpi_lbl"])
            vh = v.wrap(tw - 2 * self.pad, ah)[1]
            lh = l.wrap(tw - 2 * self.pad, ah)[1]
            h = vh + 3 + lh + 2 * self.pad
            tallest = max(tallest, h)
            self._tiles.append((v, vh, l, lh, tw))
        self.height = tallest
        return (self._outer, self.height)

    def draw(self):
        c = self.canv
        x = 0
        for v, vh, l, lh, tw in self._tiles:
            c.setFillColor(B.CARD)
            c.setStrokeColor(B.LINE)
            c.setLineWidth(0.6)
            c.roundRect(x, 0, tw, self.height, 6, stroke=1, fill=1)
            top = self.height - self.pad
            v.drawOn(c, x + self.pad, top - vh)
            l.drawOn(c, x + self.pad, top - vh - 3 - lh)
            x += tw + self.gap


class CheckList(Flowable):
    """Gold open squares with wrapped text — the 'do this' blocks."""

    def __init__(self, items, st, gap=9, box=7.5, width=None):
        super().__init__()
        self.items = items
        self.st = st
        self.gap, self.box = gap, box
        self._width = width

    def wrap(self, aw, ah):
        self._outer = self._width or aw
        text_w = self._outer - self.box - 10
        self._rows = []
        total = 0
        for it in self.items:
            p = Paragraph(it, self.st["body"])
            ph = p.wrap(text_w, ah)[1]
            self._rows.append((p, ph))
            total += ph + self.gap
        self.height = max(total - self.gap, 0)
        return (self._outer, self.height)

    def draw(self):
        c = self.canv
        y = self.height
        for p, ph in self._rows:
            y -= ph
            c.setStrokeColor(B.GOLD_DEEP)
            c.setLineWidth(0.9)
            c.rect(0, y + ph - self.box - 1.5, self.box, self.box, stroke=1, fill=0)
            p.drawOn(c, self.box + 10, y)
            y -= self.gap


class Bullets(Flowable):
    """Gold dots, hanging indent — for reference lists."""

    def __init__(self, items, st, gap=7, dot=2.6, width=None, style="body"):
        super().__init__()
        self.items, self.st = items, st
        self.style_key = style
        self.gap, self.dot = gap, dot
        self._width = width

    def wrap(self, aw, ah):
        self._outer = self._width or aw
        text_w = self._outer - 13
        self._rows = []
        total = 0
        for it in self.items:
            p = Paragraph(it, self.st[self.style_key])
            ph = p.wrap(text_w, ah)[1]
            self._rows.append((p, ph))
            total += ph + self.gap
        self.height = max(total - self.gap, 0)
        return (self._outer, self.height)

    def draw(self):
        c = self.canv
        y = self.height
        for p, ph in self._rows:
            y -= ph
            c.setFillColor(B.GOLD)
            c.circle(3, y + ph - 7, self.dot, stroke=0, fill=1)
            p.drawOn(c, 13, y)
            y -= self.gap


class PullQuote(Flowable):
    """Serif italic line with a gold spine, for the one sentence worth keeping."""

    def __init__(self, text, st, width=None, pad=14):
        super().__init__()
        self.text = text
        self.st = st
        self._width = width
        self.pad = pad

    def wrap(self, aw, ah):
        self._outer = self._width or aw
        self._p = Paragraph(self.text, self.st["quote"])
        self._ph = self._p.wrap(self._outer - 22, ah)[1]
        self.height = self._ph + 2
        return (self._outer, self.height)

    def draw(self):
        c = self.canv
        c.setFillColor(B.GOLD)
        c.rect(0, 0, 2.4, self.height, stroke=0, fill=1)
        self._p.drawOn(c, 16, 0)


class DataTable(Table):
    """Hairline table with a cream header and generous row padding."""

    def __init__(self, headers, rows, st, col_widths, width=None, align_right=(),
                 zebra=True):
        data = [[Paragraph(h.upper(), st["cell_head"]) for h in headers]]
        for r in rows:
            data.append([Paragraph(str(cell), st["cell"]) for cell in r])
        super().__init__(data, colWidths=col_widths, hAlign="LEFT")
        cmds = [
            ("BACKGROUND", (0, 0), (-1, 0), B.BG_SOFT),
            ("LINEBELOW", (0, 0), (-1, 0), 0.8, B.GOLD),
            ("LINEBELOW", (0, 1), (-1, -1), 0.5, B.LINE),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("LEFTPADDING", (0, 0), (-1, -1), 8),
            ("RIGHTPADDING", (0, 0), (-1, -1), 8),
            ("TOPPADDING", (0, 0), (-1, -1), 7),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
        ]
        for col in align_right:
            cmds.append(("ALIGN", (col, 0), (col, -1), "RIGHT"))
        self.setStyle(TableStyle(cmds))


class SectionOpener(Flowable):
    """Ghosted section numeral, kicker, rule, title and lede."""

    def __init__(self, number, kicker, title, lede, st, width=None):
        super().__init__()
        self.number, self.kicker, self.title, self.lede = number, kicker, title, lede
        self.st = st
        self._width = width

    def wrap(self, aw, ah):
        self._outer = self._width or aw
        inner = self._outer - 118
        self._kicker = Paragraph(self.kicker.upper(), self.st["opener_kicker"])
        self._kicker.wrap(inner, ah)
        self._title = Paragraph(self.title, self.st["opener_title"])
        th = self._title.wrap(inner, ah)[1]
        self._lede = Paragraph(self.lede, self.st["lede"]) if self.lede else None
        lh = self._lede.wrap(inner, ah)[1] if self._lede else 0
        self._ghost_size = 132 * (self._outer / 483.0)
        self._th, self._lh = th, lh
        self.height = 20 + 12 + 30 + th + 14 + lh
        return (self._outer, self.height)

    def draw(self):
        c = self.canv
        top = self.height
        # ghost numeral, right-aligned in the margin of the measure
        c.saveState()
        c.setFont(B.FONT_BOLD, self._ghost_size)
        c.setFillColor(B.tint(B.GOLD, 0.80))
        tw = c.stringWidth(self.number, B.FONT_BOLD, self._ghost_size)
        c.drawString(self._outer - tw, top - self._ghost_size * 0.80, self.number)
        c.restoreState()

        y = top - 12
        self._kicker.drawOn(c, 0, y - 10)
        y -= 20
        c.setFillColor(B.GOLD)
        c.rect(0, y - 2.2, 38, 2.2, stroke=0, fill=1)
        y -= 22
        self._title.drawOn(c, 0, y - self._th)
        y -= self._th + 14
        if self._lede:
            self._lede.drawOn(c, 0, y - self._lh)


def eyebrow(text, st, color=None):
    """Letterspaced uppercase label used above blocks."""
    p = Paragraph(text.upper(), st["micro"])
    return p


def spacer(h):
    return Spacer(1, h)


def mm_h(n):
    return Spacer(1, n * mm)
