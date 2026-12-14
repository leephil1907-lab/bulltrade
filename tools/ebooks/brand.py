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
# Two families live in this repo and both are respected here:
#   * the website  — cream page, deep-brown ink, gold hairlines (main.css)
#   * the product  — dark green/charcoal cover, vivid green, amber, heavy display
#     type, as used by "The Crypto Cheat Guide 4.0" and the staff byline
# The interior below is the product family's paper: near-white page, charcoal ink,
# green and amber accents. Cover colours live further down.
INK = HexColor("#14120f")          # charcoal ink
INK_SOFT = HexColor("#4d483f")
INK_DIM = HexColor("#8d877b")
BG = HexColor("#fffdf9")           # paper
BG_SOFT = HexColor("#f2efe6")      # tinted panel
CARD = HexColor("#fbf9f4")
GOLD = HexColor("#e6a41c")         # --amber, the product's gold
GOLD_DEEP = HexColor("#a9740c")
GOLD_LIGHT = HexColor("#f6cf7c")
GREEN = HexColor("#17a34a")        # --green, vivid
GREEN_DEEP = HexColor("#0e7a37")
RED = HexColor("#d92d3f")
BROWN_800 = HexColor("#04100a")    # cover field
BROWN_600 = HexColor("#0b2114")    # cover field, lighter
LINE = Color(20 / 255, 18 / 255, 15 / 255, alpha=0.13)
LINE_SOFT = Color(20 / 255, 18 / 255, 15 / 255, alpha=0.07)

FONT = "Inter"
FONT_MED = "Inter-Med"
FONT_SEMI = "Inter-Semi"
FONT_BOLD = "Inter-Bold"
FONT_XBOLD = "Inter-XBold"
FONT_BLACK = "Inter-Black"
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
        # ---- light-on-dark variants, used by the dark foreword page ----
        "body_light": st("body_light", fontName=FONT, fontSize=10.4 * s, leading=16.8 * s,
                         textColor=HexColor("#f3efe4")),
        "small_light": st("small_light", fontName=FONT, fontSize=8.8 * s, leading=13 * s,
                          textColor=HexColor("#b9c6ba")),
        "lede_light": st("lede_light", fontName=FONT_SERIF_IT, fontSize=13 * s,
                         leading=20 * s, textColor=HexColor("#e9e2cf")),
        "micro_light": st("micro_light", fontName=FONT_SEMI, fontSize=7.4 * s, leading=10 * s,
                          textColor=GOLD_LIGHT),
        "quote_light": st("quote_light", fontName=FONT_SERIF_IT, fontSize=14.4 * s,
                          leading=21 * s, textColor=HexColor("#f7f2e6")),
        "num_ghost": st("num_ghost", fontName=FONT_BOLD, fontSize=118 * s, leading=118 * s,
                        textColor=tint(GOLD, 0.72)),
        "opener_title": st("opener_title", fontName=FONT_BOLD, fontSize=27 * s,
                           leading=31 * s),
        "opener_title_light": st("opener_title_light", fontName=FONT_BOLD,
                                 fontSize=27 * s, leading=31 * s,
                                 textColor=HexColor("#fbf7ec")),
        "opener_kicker": st("opener_kicker", fontName=FONT_SEMI, fontSize=8 * s,
                            leading=11 * s, textColor=GOLD_DEEP),
    }
