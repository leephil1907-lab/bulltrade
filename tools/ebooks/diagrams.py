"""
Vector diagrams.

Drawn with the canvas rather than generated as bitmaps: they stay sharp at any
zoom, weigh nothing in the file, and every number shown is one the book actually
works out. Colours come from the site palette (green = up, red = down).

All diagrams are schematics and are labelled as such — no invented price history.
"""
from reportlab.platypus import Flowable

from . import brand as B

LABEL = 7.6      # label type size
TICK = 0.6       # hairline weight


def _card(c, w, h, pad=0, fill=None, radius=6):
    c.setFillColor(fill or B.CARD)
    c.setStrokeColor(B.LINE)
    c.setLineWidth(TICK)
    c.roundRect(0, 0, w, h, radius, stroke=1, fill=1)


def _dash(c, x1, y1, x2, y2, color, width=0.6, dash=(2, 3)):
    c.saveState()
    c.setStrokeColor(color)
    c.setLineWidth(width)
    c.setDash(dash[0], dash[1])
    c.line(x1, y1, x2, y2)
    c.restoreState()


def _label(c, text, x, y, size=LABEL, color=None, font=None, align="left"):
    c.setFont(font or B.FONT_MED, size)
    c.setFillColor(color or B.INK_SOFT)
    if align == "right":
        c.drawRightString(x, y, text)
    elif align == "center":
        c.drawCentredString(x, y, text)
    else:
        c.drawString(x, y, text)


class CandleAnatomy(Flowable):
    """High / close / open / low on a bullish and a bearish candle."""

    def __init__(self, st, width=None, height=196):
        super().__init__()
        self.st = st
        self._w = width
        self.height = height

    def wrap(self, aw, ah):
        self._outer = self._w or aw
        return (self._outer, self.height)

    def draw(self):
        c = self.canv
        w, h = self._outer, self.height
        _card(c, w, h)
        panel_w = w / 2
        self._candle(c, 0, panel_w, B.GREEN, bullish=True,
                     caption="BULLISH — close above open", cap_color=B.GREEN_DEEP)
        self._candle(c, panel_w, panel_w, B.RED, bullish=False,
                     caption="BEARISH — close below open", cap_color=B.RED)

    def _candle(self, c, x0, pw, color, bullish, caption, cap_color):
        top = self.height
        left_labels = x0 + 12
        candle_cx = x0 + pw - 34

        # vertical positions inside the panel
        y_high = top - 34
        y_close = top - 66
        y_open = top - 118
        y_low = top - 152
        if not bullish:            # a down candle opens high and closes low
            y_open, y_close = y_close, y_open

        body_top = max(y_open, y_close)
        body_bot = min(y_open, y_close)
        body_w = 22
        c.saveState()
        # wick
        c.setStrokeColor(color)
        c.setLineWidth(1.6)
        c.line(candle_cx, y_low, candle_cx, y_high)
        # body
        c.setFillColor(color)
        c.rect(candle_cx - body_w / 2, body_bot, body_w, body_top - body_bot, stroke=0, fill=1)
        c.restoreState()

        # guides + labels
        for y, text in ((y_high, "HIGH"), (y_close, "CLOSE"), (y_open, "OPEN"), (y_low, "LOW")):
            _dash(c, left_labels + 34, y, candle_cx - body_w / 2 - 3, y, B.LINE)
            _label(c, text, left_labels, y - 2.6, size=LABEL, color=B.INK_DIM)

        _label(c, caption, x0 + 12, 12, size=LABEL - 0.4, color=cap_color, font=B.FONT_SEMI)


class CandlePatterns(Flowable):
    """Three readings of body-versus-wick, side by side."""

    def __init__(self, st, width=None, height=150):
        super().__init__()
        self.st = st
        self._w = width
        self.height = height

    def wrap(self, aw, ah):
        self._outer = self._w or aw
        return (self._outer, self.height)

    def draw(self):
        c = self.canv
        w, h = self._outer, self.height
        _card(c, w, h)
        panel = w / 3
        specs = [
            ("STRONG BODY", "Conviction. Little fight\neither side of the range.", dict(body=0.62, wick=0.16, top_bias=False)),
            ("LONG WICKS", "Indecision. Price was\nrejected both ways.", dict(body=0.16, wick=0.62, top_bias=False)),
            ("CLOSE NEAR HIGH", "Buyers finished in\ncontrol of the session.", dict(body=0.46, wick=0.34, top_bias=True)),
        ]
        for i, (title, note, spec) in enumerate(specs):
            x0 = i * panel
            cx = x0 + 30
            avail = h - 58
            body_h = avail * spec["body"]
            wick_extra = avail * spec["wick"]
            if spec["top_bias"]:
                top = h - 30
                bot = top - body_h
                low = bot - wick_extra * 0.55
                high = top + wick_extra * 0.45
            else:
                mid = h - 34 - avail / 2
                top, bot = mid + body_h / 2, mid - body_h / 2
                high, low = top + wick_extra, bot - wick_extra
            c.setStrokeColor(B.GREEN)
            c.setLineWidth(1.6)
            c.line(cx, low, cx, high)
            c.setFillColor(B.GREEN)
            c.rect(cx - 9, bot, 18, top - bot, stroke=0, fill=1)

            _label(c, title, x0 + 48, h - 40, size=LABEL, color=B.GOLD_DEEP, font=B.FONT_SEMI)
            c.setFont(B.FONT, LABEL - 0.6)
            c.setFillColor(B.INK_SOFT)
            for j, line in enumerate(note.split("\n")):
                c.drawString(x0 + 48, h - 56 - j * 10.5, line)


class StructureMap(Flowable):
    """
    A schematic of trend, support, resistance and a break-and-retest.
    Deliberately labelled 'schematic' — it teaches the geometry, it is not a
    real price series and must never be passed off as one.
    """

    def __init__(self, st, width=None, height=188):
        super().__init__()
        self.st = st
        self._w = width
        self.height = height

    def wrap(self, aw, ah):
        self._outer = self._w or aw
        return (self._outer, self.height)

    def _arrow(self, c, x1, y, x2, color):
        c.setStrokeColor(color)
        c.setLineWidth(0.8)
        c.line(x1, y, x2 - 3, y)
        p = c.beginPath()
        p.moveTo(x2, y)
        p.lineTo(x2 - 4, y + 2)
        p.lineTo(x2 - 4, y - 2)
        p.close()
        c.setFillColor(color)
        c.drawPath(p, stroke=0, fill=1)

    def draw(self):
        c = self.canv
        w, h = self._outer, self.height
        _card(c, w, h)

        pad_l, pad_r, pad_t, pad_b = 18, 22, 22, 40
        plot_w = w - pad_l - pad_r
        plot_h = h - pad_t - pad_b
        x0, y0 = pad_l, pad_b

        # grid
        for i in range(1, 4):
            yy = y0 + plot_h * i / 4
            _dash(c, x0, yy, x0 + plot_w, yy, B.LINE_SOFT, dash=(1, 4))

        # support 0.30, resistance 0.72 — the path stays above support until the break
        sup_y = y0 + 0.30 * plot_h
        res_y = y0 + 0.72 * plot_h
        _dash(c, x0, sup_y, x0 + plot_w, sup_y, B.INK_DIM, width=1.0, dash=(5, 3))
        _dash(c, x0, res_y, x0 + 0.68 * plot_w, res_y, B.GOLD_DEEP, width=1.1, dash=(5, 3))

        # 0.30 = support, 0.72 = resistance. First swing low touches support,
        # the pullback after it holds higher, then resistance is tested twice,
        # broken, and retested from above.
        pts_norm = [
            (0.02, 0.36), (0.09, 0.50), (0.16, 0.40), (0.23, 0.58), (0.30, 0.31),
            (0.38, 0.64), (0.45, 0.38), (0.53, 0.71), (0.60, 0.62), (0.68, 0.80),
            (0.75, 0.90), (0.82, 0.76), (0.90, 0.88),
        ]
        pts = [(x0 + px * plot_w, y0 + py * plot_h) for px, py in pts_norm]

        # retest band sits on the broken resistance level
        c.saveState()
        c.setFillColor(B.Color(211 / 255, 168 / 255, 119 / 255, alpha=0.22))
        c.rect(x0 + 0.70 * plot_w, res_y - 7, 0.20 * plot_w, 14, stroke=0, fill=1)
        c.restoreState()

        c.setStrokeColor(B.GREEN)
        c.setLineWidth(2.1)
        c.setLineJoin(1)
        path = c.beginPath()
        path.moveTo(*pts[0])
        for pt in pts[1:]:
            path.lineTo(*pt)
        c.drawPath(path, stroke=1, fill=0)

        # swing markers: highs gold, lows dim
        for idx in (3, 5, 7):     # swing highs: rising
            c.setFillColor(B.GOLD_DEEP)
            c.circle(pts[idx][0], pts[idx][1], 2.3, stroke=0, fill=1)
        for idx in (4, 6):        # swing lows: rising, above support
            c.setFillColor(B.INK_DIM)
            c.circle(pts[idx][0], pts[idx][1], 2.3, stroke=0, fill=1)

        _label(c, "RESISTANCE", x0 + 1, res_y + 6, size=LABEL - 0.6,
               color=B.GOLD_DEEP, font=B.FONT_SEMI)
        _label(c, "becomes support once it breaks — the retest zone",
               x0 + 1, res_y - 13, size=LABEL - 1.4, color=B.INK_DIM)
        _label(c, "SUPPORT", x0 + 1, sup_y - 12, size=LABEL - 0.6,
               color=B.INK_DIM, font=B.FONT_SEMI)
        _label(c, "BREAK", pts[9][0], pts[9][1] + 12, size=LABEL - 0.6,
               color=B.GREEN_DEEP, font=B.FONT_SEMI, align="center")

        # axis: label then a drawn arrow (the font has no reliable arrow glyph)
        _label(c, "TIME", x0, y0 - 22, size=LABEL - 1, color=B.INK_DIM)
        self._arrow(c, x0 + 26, y0 - 18, x0 + 64, B.INK_DIM)
        _label(c, "Schematic — teaches the shape, not a price series.",
               x0 + plot_w, y0 - 22, size=LABEL - 1.2, color=B.INK_DIM, align="right")


class RiskCurve(Flowable):
    """Equity path for 1% vs 5% risk after the same ten losing trades."""

    def __init__(self, st, width=None, height=180):
        super().__init__()
        self.st = st
        self._w = width
        self.height = height

    def wrap(self, aw, ah):
        self._outer = self._w or aw
        return (self._outer, self.height)

    def draw(self):
        c = self.canv
        w, h = self._outer, self.height
        _card(c, w, h)
        x0, y0 = 34, 34
        plot_w, plot_h = w - 60, h - 66

        def curve(risk, color, label, width_pt=2.0):
            pts = []
            equity = 1.0
            for i in range(11):
                pts.append((x0 + plot_w * i / 10, y0 + plot_h * (equity - 0.45) / 0.62))
                equity *= (1 - risk)
            c.setStrokeColor(color)
            c.setLineWidth(width_pt)
            path = c.beginPath()
            path.moveTo(*pts[0])
            for pt in pts[1:]:
                path.lineTo(*pt)
            c.drawPath(path, stroke=1, fill=0)
            _label(c, label, pts[-1][0] + 4, pts[-1][1] - 3, size=LABEL - 0.6,
                   color=color, font=B.FONT_SEMI, align="right" if False else "left")

        # frame + 50% line
        _dash(c, x0, y0 + plot_h * (0.5 - 0.45) / 0.62, x0 + plot_w, y0 + plot_h * (0.5 - 0.45) / 0.62,
              B.LINE, dash=(2, 3))
        _label(c, "50% of starting equity", x0 + 2, y0 + plot_h * (0.5 - 0.45) / 0.62 + 4,
               size=LABEL - 1.2, color=B.INK_DIM)
        _label(c, "START", x0, y0 - 12, size=LABEL - 1, color=B.INK_DIM)
        _label(c, "10 LOSING TRADES", x0 + plot_w, y0 - 12, size=LABEL - 1,
               color=B.INK_DIM, align="right")

        curve(0.01, B.GREEN_DEEP, "1% risk")
        curve(0.05, B.INK_DIM, "5% risk")
        curve(0.10, B.RED, "10% risk")
