"""
The product family: The Crypto Cheat Guide 4.0.

The cover follows the art direction of the product line — near-black green field,
gold and vivid green, sticker-weight display type with a dark outline, sunburst
and halftone texture, the real Blockchain Bullhorn logo, and the author credit
("By Calvin Hill") that appears on every cover in the range.

Everything is vector except the logo asset, which is the site's own logo.png.
"""
import os

from reportlab.lib.units import mm

from . import brand as B

# product-family accents (sampled from the 4.0 cover and the quickstart checklist)
DEEP = B.HexColor("#04100a")
DEEP_2 = B.HexColor("#0b2114")
GREEN_HI = B.HexColor("#22c55e")
GREEN_LO = B.HexColor("#0e7a37")
AMBER_HI = B.HexColor("#f7c948")
AMBER = B.HexColor("#f0a91d")
AMBER_LO = B.HexColor("#c07f10")
WHITE = B.HexColor("#ffffff")


def _sticker(c, x, y, text, font, size, fill, stroke, width, center=False,
             tracking=0.0):
    """
    Heavy display text with the dark outline the covers use.

    The outline is drawn as eight offset copies rather than a stroked text mode:
    font-embedded stroking in the PDF renderer used here is unreliable (it
    filled the counters and doubled the glyphs), and eight fills are both
    predictable and cheap.
    """
    import math
    tw = _text_width(c, text, font, size, tracking)
    if center:
        x -= tw / 2

    r = max(width / 2.0, 0.6)
    c.saveState()
    c.setFont(font, size)
    c.setFillColor(stroke)
    for i in range(8):
        a = math.pi * 2 * i / 8
        c.drawString(x + r * math.cos(a), y + r * math.sin(a), text, charSpace=tracking)
    c.setFillColor(fill)
    c.drawString(x, y, text, charSpace=tracking)
    c.restoreState()
    return tw


def _text_width(c, text, font, size, tracking=0.0):
    return c.stringWidth(text, font, size) + tracking * max(len(text) - 1, 0)


def _sunburst(c, cx, cy, radius, rays=26, color=None, alpha=0.05):
    c.saveState()
    c.setFillColor(B.Color(color.red if color else 0.13,
                           color.green if color else 0.45,
                           color.blue if color else 0.25, alpha=alpha))
    import math
    for i in range(rays):
        a0 = (2 * math.pi * i) / rays
        a1 = a0 + (2 * math.pi / rays) / 2
        p = c.beginPath()
        p.moveTo(cx, cy)
        p.lineTo(cx + radius * math.cos(a0), cy + radius * math.sin(a0))
        p.lineTo(cx + radius * math.cos(a1), cy + radius * math.sin(a1))
        p.close()
        c.drawPath(p, stroke=0, fill=1)
    c.restoreState()


def _halftone(c, x0, y0, cols, rows, step, r, color, alpha=0.10):
    c.saveState()
    c.setFillColor(B.Color(color.red, color.green, color.blue, alpha=alpha))
    for i in range(cols):
        for j in range(rows):
            # fade the dots out towards the top-left
            k = 1 - (i / max(cols - 1, 1)) * 0.55 - (j / max(rows - 1, 1)) * 0.35
            rr = r * max(k, 0.25)
            c.circle(x0 + i * step, y0 + j * step, rr, stroke=0, fill=1)
    c.restoreState()


def _check_disc(c, x, y, r=7.2):
    c.saveState()
    c.setFillColor(GREEN_HI)
    c.circle(x, y, r, stroke=0, fill=1)
    c.setStrokeColor(DEEP)
    c.setLineWidth(2.0)
    c.setLineCap(1)
    p = c.beginPath()
    p.moveTo(x - r * 0.42, y + r * 0.02)
    p.lineTo(x - r * 0.08, y - r * 0.36)
    p.lineTo(x + r * 0.48, y + r * 0.42)
    c.drawPath(p, stroke=1, fill=0)
    c.restoreState()


HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
SITE_LOGO = os.path.join(ROOT, "public", "assets", "img", "brand", "logo.png")


def draw_cover(c, g, book, logo_path=None):
    logo_path = logo_path or SITE_LOGO
    W, H = g.width, g.height
    cx = W / 2
    s = W / 595.28  # everything scales with the page

    c.saveState()
    # ---- field ------------------------------------------------------------
    c.linearGradient(0, H, 0, 0, (DEEP, DEEP_2, DEEP), (0, 0.55, 1), extend=True)

    # soft glow behind the title — many small steps, so no visible banding
    c.saveState()
    for i in range(14):
        c.setFillColor(B.Color(0.13, 0.72, 0.36, alpha=0.022))
        c.circle(cx, H * 0.42, (110 + i * 16) * s, stroke=0, fill=1)
    c.restoreState()

    # rising candles, the motif the product covers use for market cycles
    c.saveState()
    heights = [20, 33, 26, 46, 39, 57, 50, 70, 63, 82]
    step = W / (len(heights) + 2.4)
    base = H * 0.305
    for i, hh in enumerate(heights):
        x = step * (i + 1.2)
        c.setFillColor(B.Color(0.13, 0.72, 0.36, alpha=0.13))
        c.rect(x - 3.2 * s, base, 6.4 * s, hh * s, stroke=0, fill=1)
        c.setStrokeColor(B.Color(0.13, 0.72, 0.36, alpha=0.13))
        c.setLineWidth(1.0 * s)
        c.line(x, base - 6 * s, x, base + (hh + 9) * s)
    c.restoreState()

    _sunburst(c, cx, H * 0.18, max(W, H) * 0.95, rays=30,
              color=B.Color(0.13, 0.72, 0.36), alpha=0.045)
    _halftone(c, W * 0.60, H * 0.05, 16, 12, 9 * s, 2.1 * s, AMBER, alpha=0.13)

    # inner hairline frame
    c.setStrokeColor(B.Color(0.94, 0.66, 0.11, alpha=0.35))
    c.setLineWidth(0.8)
    c.rect(9 * mm, 9 * mm, W - 18 * mm, H - 18 * mm, stroke=1, fill=0)

    # ---- brand lock-up ----------------------------------------------------
    logo = logo_path if (logo_path and os.path.exists(logo_path)) else None
    logo_size = 21 * mm
    logo_y = H - 34 * mm
    if logo:
        # cream disc behind the mark so it reads on the dark field
        c.setFillColor(B.HexColor("#f6f2e6"))
        c.circle(cx, logo_y, logo_size * 0.62, stroke=0, fill=1)
        c.setStrokeColor(B.Color(0.94, 0.66, 0.11, alpha=0.75))
        c.setLineWidth(0.9)
        c.circle(cx, logo_y, logo_size * 0.62, stroke=1, fill=0)
        c.drawImage(logo, cx - logo_size / 2, logo_y - logo_size / 2,
                    logo_size, logo_size, mask="auto", preserveAspectRatio=True)

    c.setFillColor(AMBER_HI)
    c.setFont(B.FONT_SEMI, 7.4 * s)
    c.drawCentredString(cx, logo_y - logo_size * 0.72 - 8 * s,
                        "BLOCKCHAIN BULLHORN", charSpace=2.6 * s)

    c.setFillColor(GREEN_HI)
    c.setFont(B.FONT_SEMI, 6.8 * s)
    c.drawCentredString(cx, logo_y - logo_size * 0.72 - 21 * s,
                        "SMART CRYPTO EDUCATION", charSpace=3.0 * s)

    # ---- title -----------------------------------------------------------
    line1 = "THE CRYPTO"
    line2 = "CHEAT GUIDE"
    t1 = 40 * s
    t2 = 50 * s
    y1 = H * 0.60
    y2 = y1 - 52 * s
    _sticker(c, cx, y1, line1, B.FONT_BLACK, t1, WHITE, B.HexColor("#02150b"),
             5.5 * s, center=True, tracking=0.8 * s)

    # "4.0" badge sits to the right of the second line, as on the 4.0 cover
    badge_txt = "4.0"
    bl_w = _text_width(c, line2, B.FONT_BLACK, t2, 0.6 * s)
    badge_w = 40 * s
    badge_h = 30 * s
    total = bl_w + 10 * s + badge_w
    lx = cx - total / 2
    _sticker(c, lx, y2, line2, B.FONT_BLACK, t2, AMBER, B.HexColor("#02150b"),
             5.5 * s, tracking=0.6 * s)
    bx = lx + bl_w + 10 * s
    c.saveState()
    c.setFillColor(B.Color(0.03, 0.10, 0.06, alpha=0.9))
    c.setStrokeColor(GREEN_HI)
    c.setLineWidth(2.2 * s)
    c.roundRect(bx, y2 - 4 * s, badge_w, badge_h, 5 * s, stroke=1, fill=1)
    c.setFillColor(WHITE)
    c.setFont(B.FONT_BLACK, 22 * s)
    c.drawCentredString(bx + badge_w / 2, y2 + 4 * s, badge_txt)
    c.restoreState()

    # ---- promise line ----------------------------------------------------
    yp = y2 - 30 * s
    c.setFillColor(WHITE)
    c.setFont(B.FONT_MED, 10.6 * s)
    c.drawCentredString(cx, yp, "Understand Crypto. Protect Your Assets. Build With Confidence.")

    c.setStrokeColor(B.Color(0.94, 0.66, 0.11, alpha=0.55))
    c.setLineWidth(1.0)
    c.line(cx - 30 * s, yp - 12 * s, cx + 30 * s, yp - 12 * s)

    # ---- what is inside --------------------------------------------------
    bullets = [
        "Clear explanations & full-colour visuals",
        "Practical action plans & resource links",
        "Read on your phone, tablet or computer",
    ]
    by = yp - 40 * s
    bsize = 9.6 * s
    widest = max(_text_width(c, b, B.FONT_MED, bsize) for b in bullets)
    left = cx - (widest + 20 * s) / 2
    for i, b in enumerate(bullets):
        yy = by - i * 20 * s
        _check_disc(c, left + 7 * s, yy + 2.6 * s, 6.6 * s)
        c.setFillColor(B.HexColor("#e9f3ea"))
        c.setFont(B.FONT_MED, bsize)
        c.drawString(left + 20 * s, yy, b)

    # ---- author + pillars ------------------------------------------------
    c.setFillColor(AMBER)
    c.setFont(B.FONT_SEMI, 7.6 * s)
    c.drawCentredString(cx, H * 0.165, "WRITTEN BY", charSpace=3.2 * s)

    _sticker(c, cx, H * 0.126, "CALVIN HILL", B.FONT_BLACK, 24 * s, WHITE,
             B.HexColor("#02150b"), 4.0 * s, center=True, tracking=0.6 * s)

    c.setStrokeColor(B.Color(0.94, 0.66, 0.11, alpha=0.45))
    c.setLineWidth(0.8)
    c.line(28 * mm, H * 0.105, W - 28 * mm, H * 0.105)

    c.setFillColor(GREEN_HI)
    c.setFont(B.FONT_SEMI, 7.0 * s)
    c.drawCentredString(cx, H * 0.083,
                        "BASICS  ·  SECURITY  ·  MARKET CYCLES  ·  STRATEGY",
                        charSpace=1.5 * s)

    c.setFillColor(B.HexColor("#8fae97"))
    c.setFont(B.FONT_MED, 6.4 * s)
    c.drawCentredString(cx, H * 0.060,
                        "SOLO EDITION 2026    ·    EDUCATION, NOT FINANCIAL ADVICE",
                        charSpace=1.2 * s)
    c.restoreState()
