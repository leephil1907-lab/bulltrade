"""
Design system for the Blockchain Bullhorn ebooks.

Everything here is lifted from the website so a printed page and a web page read
as the same brand: the cream field, deep-brown ink, gold rules, hairline
dividers, 6pt card radii, and the Inter/PT Serif pairing the site actually ships.

Two page sizes are supported from one source of truth (A4 and US Letter); the
geometry object computes margins, measure and type sizes from the page box.
"""
from dataclasses import dataclass

from reportlab.lib.colors import HexColor, Color
from reportlab.lib.enums import TA_LEFT, TA_CENTER
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm

# ---------------------------------------------------------------- palette ----
# Names and values mirror public/assets/css/main.css
INK = HexColor("#3f140c")          # --ink
INK_SOFT = HexColor("#6e5a4c")     # --ink-soft
INK_DIM = HexColor("#97836f")      # --ink-dim
BG = HexColor("#f8f1e0")           # --bg
BG_SOFT = HexColor("#f0e5cd")      # --bg-soft
CARD = HexColor("#ffffff")         # --card
GOLD = HexColor("#d3a877")         # --gold
GOLD_DEEP = HexColor("#a97d4b")    # --gold-deep
GOLD_LIGHT = HexColor("#e8c9a0")   # --gold-light
GREEN = HexColor("#1ba94b")        # --green
GREEN_DEEP = HexColor("#0f8a3c")   # --green-deep
RED = HexColor("#e0324b")          # --red
BROWN_800 = HexColor("#1d0f08")    # --brown-800 (cover field)
BROWN_600 = HexColor("#3f140c")    # --brown-600
LINE = Color(63 / 255, 20 / 255, 12 / 255, alpha=0.14)   # --line
LINE_SOFT = Color(63 / 255, 20 / 255, 12 / 255, alpha=0.08)

FONT = "Inter"
FONT_MED = "Inter-Med"
FONT_SEMI = "Inter-Semi"
FONT_BOLD = "Inter-Bold"
FONT_SERIF = "PTSerif"
FONT_SERIF_IT = "PTSerif-It"


def tint(color, amount):
    """Mix a colour towards the page cream — used for ghost numerals and fills."""
    return Color(
        color.red + (BG.red - color.red) * amount,
        color.green + (BG.green - color.green) * amount,
        color.blue + (BG.blue - color.blue) * amount,
        alpha=1,
    )


@dataclass(frozen=True)
class Geometry:
    name: str
    width: float
    height: float

    @property
    def margin_side(self):
        return 19 * mm

    @property
    def margin_top(self):
        return 21 * mm

    @property
    def margin_bottom(self):
        return 19 * mm

    @property
    def measure(self):
        """Text width in points."""
        return self.width - 2 * self.margin_side

    @property
    def scale(self):
        """Type scales very slightly with the measure so Letter isn't airy."""
        return 1.0 if self.width < 600 else 1.02


A4 = Geometry("a4", 210 * mm, 297 * mm)
LETTER = Geometry("letter", 8.5 * 72, 11 * 72)
SIZES = {"a4": A4, "letter": LETTER}


def styles(g: Geometry):
    """Paragraph styles for one page geometry."""
    s = g.scale
    base = dict(fontName=FONT, textColor=INK, alignment=TA_LEFT)

    def st(name, **kw):
        d = dict(base)
        d.update(kw)
        return ParagraphStyle(name, **d)

    return {
        "body": st("body", fontName=FONT, fontSize=10.2 * s, leading=16.4 * s),
        "body_first": st("body_first", fontName=FONT, fontSize=10.2 * s, leading=16.4 * s),
        "small": st("small", fontName=FONT, fontSize=8.6 * s, leading=12.8 * s,
                    textColor=INK_SOFT),
        "micro": st("micro", fontName=FONT_SEMI, fontSize=7.2 * s, leading=10 * s,
                    textColor=GOLD_DEEP),
        "lede": st("lede", fontName=FONT_SERIF_IT, fontSize=12.4 * s, leading=19 * s,
                   textColor=INK_SOFT),
        # keepWithNext stops a subheading being stranded at the foot of a page
        "h3": st("h3", fontName=FONT_SEMI, fontSize=13.4 * s, leading=18 * s,
                 keepWithNext=1, spaceAfter=4),
        "h4": st("h4", fontName=FONT_SEMI, fontSize=9.2 * s, leading=13 * s,
                 textColor=GOLD_DEEP, keepWithNext=1, spaceAfter=3),
        "quote": st("quote", fontName=FONT_SERIF_IT, fontSize=14.4 * s, leading=21 * s,
                    textColor=INK),
        "cell": st("cell", fontName=FONT, fontSize=9.2 * s, leading=13 * s),
        "cell_head": st("cell_head", fontName=FONT_SEMI, fontSize=7.6 * s, leading=11 * s,
                        textColor=INK_SOFT),
        "cell_num": st("cell_num", fontName=FONT_MED, fontSize=9.2 * s, leading=13 * s),
        "kpi_val": st("kpi_val", fontName=FONT_BOLD, fontSize=17 * s, leading=20 * s),
        "kpi_lbl": st("kpi_lbl", fontName=FONT_SEMI, fontSize=6.8 * s, leading=9.4 * s,
                      textColor=INK_DIM),
        "callout_title": st("callout_title", fontName=FONT_SEMI, fontSize=7.6 * s,
                            leading=11 * s, textColor=GOLD_DEEP),
        "callout_body": st("callout_body", fontName=FONT, fontSize=9.7 * s, leading=15 * s),
        "caption": st("caption", fontName=FONT, fontSize=8.2 * s, leading=12 * s,
                      textColor=INK_DIM),
        "num_ghost": st("num_ghost", fontName=FONT_BOLD, fontSize=118 * s, leading=118 * s,
                        textColor=tint(GOLD, 0.78)),
        "opener_title": st("opener_title", fontName=FONT_BOLD, fontSize=27 * s,
                           leading=31 * s),
        "opener_kicker": st("opener_kicker", fontName=FONT_SEMI, fontSize=8 * s,
                            leading=11 * s, textColor=GOLD_DEEP),
    }
