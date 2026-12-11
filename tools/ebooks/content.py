"""
The book's actual writing and layout.

Scope of this build: front matter plus sections 1 and 2 of The Crypto Cheat Guide
(Solo) 2026 — enough to judge the design and the voice before the remaining five
sections are written into the same structure.

Voice rules: plain English, no hype, no invented numbers, no promises of profit.
Every claim has to survive a reader asking "how would I check that?".
"""
from reportlab.lib.units import mm
from reportlab.platypus import (Flowable, KeepTogether, NextPageTemplate,
                                PageBreak, Paragraph, Spacer)

from . import brand as B
from . import diagrams as D
from . import blocks as K
from .blocks import (Bullets, Callout, CheckList, DataTable, HairLine, KpiStrip,
                     PullQuote, Rule, SectionOpener, SetSection, spacer)

FOOTER = "The Crypto Cheat Guide · Solo edition 2026"
SUPPORT = "blockchainbullhornfaqs@gmail.com"
EDITION = "Version 1.0 · December 2026"


def p(text, st, style="body"):
    return Paragraph(text, st[style])


# ------------------------------------------------------------------ contents --
class Contents(Flowable):
    """Dot-leader contents, filled from the first pass of the build."""

    def __init__(self, entries, st, width=None, note=""):
        super().__init__()
        self.entries = entries      # [(key, number, title, sub)]
        self.st = st
        self._width = width
        self._note = Paragraph(note, st["small"]) if note else None

    def wrap(self, aw, ah):
        self._outer = self._width or aw
        row_h = 30
        note_h = 0
        if self._note:
            note_h = self._note.wrap(self._outer, ah)[1] + 12
        self.height = row_h * len(self.entries) + note_h
        self._row_h = row_h
        return (self._outer, self.height)

    def draw(self):
        c = self.canv
        y = self.height
        for key, number, title, sub in self.entries:
            y -= self._row_h
            page = self.page_for(key)
            c.setFont(B.FONT_SEMI, 8)
            c.setFillColor(B.GOLD_DEEP)
            c.drawString(0, y + 12, number, charSpace=1.4)

            c.setFont(B.FONT_SEMI, 11.4)
            c.setFillColor(B.INK)
            c.drawString(30, y + 11, title)
            tw = c.stringWidth(title, B.FONT_SEMI, 11.4)

            c.setFont(B.FONT, 8.2)
            c.setFillColor(B.INK_DIM)
            c.drawString(30, y - 1, sub)

            # dot leader + folio
            c.setFillColor(B.INK_DIM)
            c.setFont(B.FONT_MED, 9.4)
            folio = str(page) if page else "—"
            fw = c.stringWidth(folio, B.FONT_MED, 9.4)
            x1, x2 = 30 + tw + 8, self._outer - fw - 8
            c.setFont(B.FONT, 8)
            dots = "· " * int(max(x2 - x1, 0) / 6.2)
            c.setFillColor(B.tint(B.GOLD, 0.30))
            c.drawString(x1, y + 11, dots)
            c.setFillColor(B.INK_SOFT)
            c.setFont(B.FONT_MED, 9.4)
            c.drawRightString(self._outer, y + 11, folio)

            if y >= self._row_h:
                c.setStrokeColor(B.LINE_SOFT)
                c.setLineWidth(0.5)
                c.line(0, y - 6, self._outer, y - 6)

        if self._note:
            self._note.drawOn(c, 0, 0)

    def page_for(self, key):
        from .blocks import TOC
        return TOC.get(key)


# ------------------------------------------------------------------- writing --
def front_matter(g, st, book):
    s = []
    # ---- cover -------------------------------------------------------------
    # Page 1 uses the default (cover) template and is painted entirely by the
    # page callback, so it only needs a token flowable to exist.
    s += [Spacer(1, 2), NextPageTemplate("plain"), PageBreak()]

    # ---- inside cover ------------------------------------------------------
    s += [SetSection("About this edition")]
    s += [spacer(14),
          p("THE CRYPTO CHEAT GUIDE", st, "micro"),
          spacer(2),
          Paragraph("The Crypto Cheat Guide 4.0", st["opener_title"]),
          spacer(6),
          p("A working reference for reading a chart, sizing a trade and staying out of "
            "the mistakes that cost beginners their first account.", st, "lede"),
          spacer(10), HairLine(), spacer(10)]

    s += [p("Written by Calvin Hill", st, "small"),
          p("Published by Blockchain Bullhorn", st, "small"),
          p(EDITION + " · Solo edition", st, "small"),
          spacer(10)]

    s += [p("What this book is", st, "h4"),
          p("Nine sections, one skill each. Every section ends with a drill you can do in "
            "ten minutes on a live chart, and a short list of what to look at before you "
            "put money at risk. It is written to be opened while a chart is open — short "
            "paragraphs, worked numbers, nothing to memorise.", st)]
    s += [spacer(8), p("What this book is not", st, "h4"),
          p("Not advice, not a signal service, and not a promise of profit. Nothing here "
            "tells you what to buy or when to sell. Trading involves a real risk of losing "
            "money, and the examples in these pages are worked illustrations rather than "
            "forecasts of any market.", st)]
    s += [spacer(8), p("A note on the numbers", st, "h4"),
          p("Where a figure appears — a fee, a margin requirement, a liquidation distance — "
            "the arithmetic is shown so you can check it against your own account. Nothing "
            "is rounded to look better than it is.", st)]
    s += [spacer(14), HairLine(), spacer(8),
          p("Support and corrections: " + SUPPORT, st, "small"),
          p("© 2026 Blockchain Bullhorn. Licensed to one reader; please don't redistribute.",
            st, "small"),
          spacer(30), HairLine(), spacer(10),
          p("Blockchain Bullhorn", st, "micro"),
          p("Education, market tools and a written system for people who would rather learn "
            "the mechanics than follow a call.", st, "small"),
          NextPageTemplate("body"), PageBreak()]

    # ---- contents ----------------------------------------------------------
    s += [SetSection("Contents"), spacer(4),
          Paragraph("What is inside", st["opener_title"]), spacer(8),
          Rule(), spacer(6),
          Contents([
              ("01", "01", "Reading a candle", "Four prices, one shape — and what each part is telling you"),
              ("02", "02", "Structure in four lines", "Trends, support and resistance, and what a break really means"),
          ], st, width=g.measure,
              note="Sections 03–07 — order types, leverage maths, risk per trade, the two "
                   "positions you should never take, and the safety checklist — follow in "
                   "the full edition."),
          spacer(18)]
    s += [Callout("How to use this guide", [
        p("Read one section, then do its drill on a chart you have never looked at. "
          "A section you have read but not practised will not survive contact with a live "
          "position.", st, "callout_body"),
        p("Come back to the reference card before every session. It is designed to be "
          "printed and left beside the screen.", st, "callout_body"),
    ], st)]
    s += [spacer(14), KpiStrip([
        ("9", "sections in the full edition"),
        ("7", "drills to work through"),
        ("1", "reference card to keep close"),
    ], st, width=g.measure)]
    s += [spacer(14), p("Three passes, not one", st, "h4")]
    s += [Bullets([
        "<b>First pass — read it through.</b> No chart, no note-taking. You are learning the "
        "vocabulary, not the trade.",
        "<b>Second pass — do the drill.</b> One section a day, on a market you do not already "
        "have a position in.",
        "<b>Third pass — keep the card.</b> The reference card at the back is the only page "
        "you need beside the screen after the first week.",
    ], st)]
    s += [spacer(18), p("How to read a page", st, "h4")]
    s += [Bullets([
        "<b>A gold-spined card</b> is a rule worth remembering — the kind of thing to "
        "re-read the moment you are about to break it.",
        "<b>A tile with a number</b> is a fact worth knowing exactly, not approximately.",
        "<b>An open square</b> is a drill. Nothing in this guide counts as finished until "
        "you have done it on a live chart.",
    ], st)]
    s += [NextPageTemplate("dark"), PageBreak()]
    return s


def foreword(g, st, book):
    """One dark page in Calvin's own voice, before the teaching starts."""
    s = [SetSection("From Calvin"), spacer(10)]
    s += [p("FROM CALVIN HILL", st, "micro_light"), spacer(6)]
    s += [Paragraph("Why this guide exists", st["opener_title_light"]), spacer(8), Rule(),
          spacer(10)]

    s += [p("Most people do not lose money in crypto because they are stupid. They lose it "
            "because nobody sat them down and explained, in plain language, what they were "
            "actually looking at.", st, "lede_light"), spacer(12)]

    s += [p("I built Blockchain Bullhorn to be that explanation. This guide is the written "
            "version of how I teach: short sections, one idea at a time, nothing you have "
            "to memorise, and a drill at the end of every section so the idea leaves the "
            "page and lands in your hands.", st, "body_light")]
    s += [spacer(10)]
    s += [p("Three promises about what is inside.", st, "body_light")]
    s += [spacer(8)]
    s += [Bullets([
        "<b>No signals.</b> I will never tell you what to buy. You will be able to read a "
        "chart and decide for yourself, which is the only version of this that lasts.",
        "<b>No magic indicators.</b> Candles, structure, levels, risk. The boring things "
        "that still work because they describe what people actually did.",
        "<b>No pretending it is easy.</b> This is a skill. Skills cost time, and the market "
        "charges tuition whether you are ready or not.",
    ], st, style="body_light")]
    s += [spacer(12)]
    s += [p("What I ask of you: read one section a day, do the drill on a chart you do not "
            "already have a position in, and answer one question before every entry — "
            "<i>where am I wrong?</i> If you cannot answer it, the trade is not ready.",
            st, "body_light")]
    s += [spacer(12)]
    s += [p("I have been on the wrong side of a leveraged position more than once. Every "
            "rule in this book exists because I broke it first. That is the only "
            "qualification I have, and honestly, it is the one that matters.", st, "body_light")]
    s += [spacer(18), HairLine()]
    s += [spacer(8)]
    s += [p("Calvin Hill", st, "quote_light")]
    s += [p("Founder, Blockchain Bullhorn", st, "small_light"), spacer(6)]
    s += [p("Blockchain Bullhorn · " + SUPPORT, st, "small_light")]
    s += [spacer(118), HairLine(dash=None),
          spacer(10),
          Paragraph("BLOCKCHAIN BULLHORN", st["micro_light"]),
          p("Grab the Bull by the Horns", st, "small_light")]
    s += [NextPageTemplate("body"), PageBreak()]
    return s


def section_one(g, st, book):
    s = [SetSection("Section 01 · Reading a candle")]
    opener = SectionOpener("01", "Basics · section 01 · 6 minute read",
                           "Reading a candle",
                           "A candle is four prices wearing one shape. Almost every mistake "
                           "in chart reading starts by forgetting that.", st, width=g.measure)
    opener.toc_key = "01"
    s += [opener, spacer(16)]

    s += [p("The four prices", st, "h3")]
    s += [p("<b>Open</b> is where price sat when the period began. <b>High</b> is the furthest "
            "it travelled up, <b>Low</b> the furthest down, and <b>Close</b> is where it "
            "finished. Those four numbers are collected for every period — a minute, an hour, "
            "a day — and drawn as a single shape so a screen can hold hundreds of them.", st)]
    s += [spacer(5),
          p("The thick part is the <b>body</b>: open to close. The thin lines are <b>wicks</b>: "
            "the extremes that price reached but did not hold. A green body means the period "
            "closed above where it opened; a red body means it closed below.", st)]
    s += [spacer(10), KeepTogether([D.CandleAnatomy(st, width=g.measure), spacer(5),
          p("Fig 1.1 — The same four prices, two moods. The wick records what price tried; "
            "the body records what it kept.", st, "caption")])]
    s += [spacer(12), p("Why the close carries the most weight", st, "h3")]
    s += [p("A high is a price somebody paid once. A close is the price the market agreed to "
            "carry into the next period. That is why a chart that pokes above a level and "
            "closes back underneath it is treated so differently from one that closes above "
            "it: the first was an attempt, the second was an agreement.", st)]
    s += [spacer(10), KpiStrip([
        ("4", "prices in every candle"),
        ("2", "parts: body and wick"),
        ("1", "close that actually counts"),
    ], st, width=g.measure)]
    s += [spacer(20)]
    return s


def section_one_b(g, st, book):
    s = [SetSection("Section 01 · Reading a candle")]
    s += [p("What the body is saying", st, "h3")]
    s += [p("You do not need forty named patterns. Three readings of body and wick cover "
            "almost everything a single candle can tell you.", st)]
    s += [spacer(10), KeepTogether([D.CandlePatterns(st, width=g.measure), spacer(5),
          p("Fig 1.2 — Body size measures conviction; wick length measures rejection.",
            st, "caption")])]
    s += [spacer(10)]
    s += [Bullets([
        "<b>Strong body, short wicks.</b> One side won the period outright. Worth noting, "
        "but a strong candle into a wall of resistance is a strong candle against a wall.",
        "<b>Small body, long wicks.</b> Price was pushed both ways and neither side kept it. "
        "This is the shape that precedes a lot of reversals — and a lot of false ones.",
        "<b>Close near the high.</b> Buyers finished the period in control. The next period "
        "opens with them still holding the pen.",
    ], st)]
    s += [spacer(12)]
    s += [Callout("The candle is not a signal", [
        p("A green candle is not a buy. It is one sentence about the last period, and "
          "sentences only mean something in a paragraph. That paragraph is structure — "
          "and it is the next section.", st, "callout_body"),
    ], st)]
    s += [spacer(14), p("Reading in context", st, "h3")]
    s += [p("The same candle means opposite things in two places. A long green body that "
            "closes above a level that has rejected price three times is a different event "
            "from an identical candle in the middle of nowhere. Before you act on a candle, "
            "ask where it closed <i>relative to the nearest level</i> — not how big it was.",
            st)]
    s += [spacer(10), PullQuote("The wick is the market's argument. The close is its "
                                "verdict.", st, width=g.measure)]
    s += [spacer(16), p("What a candle cannot tell you", st, "h3")]
    s += [KeepTogether([p("Four things are outside the shape, and all four change what the "
                          "shape means:", st), spacer(8), Bullets([
        "<b>Volume.</b> A large body on thin volume is one participant moving the price, not "
        "a market agreeing with it.",
        "<b>Timeframe.</b> The same pattern is noise on a one-minute chart and structure on a "
        "daily one. Decide which timeframe you are trading, then read only that one.",
        "<b>What is nearby.</b> A candle has no idea there is a level forty points above it. "
        "You do, which is why you look before you act.",
        "<b>What caused it.</b> News, an exchange outage, a liquidation cascade. The candle "
        "records the result; the cause decides whether it repeats.",
    ], st)])]
    s += [spacer(20)]
    return s


def section_one_c(g, st, book):
    s = [SetSection("Section 01 · Reading a candle")]
    s += [p("Do this now", st, "h3"),
          p("Ten minutes, any chart, no position open. The point is to build the habit of "
            "reading before you act, not to find a trade.", st, "small"), spacer(10)]
    s += [CheckList([
        "Pick a market you already follow and set the chart to one candle per day.",
        "Find the last three candles with a body larger than the ten before them. Note what "
        "happened in the following two candles.",
        "Find a candle with a wick at least twice its body. Mark the level that rejected it.",
        "For each of the six candles above, write one line: what did it close relative to "
        "the candle before it?",
        "Close the chart. If you cannot remember which of the candles closed above the "
        "previous high, the exercise was not finished.",
    ], st)]
    s += [spacer(14), HairLine(), spacer(10)]
    s += [p("Before you size a trade", st, "h4")]
    s += [p("Five questions, in this order. If any answer is \"I don't know\", the trade "
            "is not ready — nothing about it improves by being taken sooner.", st)]
    s += [spacer(8)]
    s += [p("1 — Where did the last candle close, relative to the five before it?<br/>"
            "2 — Was the high held, or rejected?<br/>"
            "3 — Is the body large because of real participation, or is the session simply "
            "thin?<br/>"
            "4 — Where is the nearest level: above me or below me?<br/>"
            "5 — If I am wrong, exactly where am I out?", st)]
    s += [spacer(12), Callout("One habit worth more than any indicator", [
        p("Write the answer to question five before you enter. A trade without a stated "
          "exit is not a trade plan, it is a hope with a position attached.",
          st, "callout_body"),
    ], st, accent=B.GREEN)]
    s += [PageBreak()]
    return s


def section_two(g, st, book):
    s = [SetSection("Section 02 · Structure in four lines")]
    opener = SectionOpener("02", "Market cycles · section 02 · 7 minute read",
                           "Structure in four lines",
                           "Structure is the skeleton of a chart: higher highs and higher "
                           "lows, or lower highs and lower lows. Everything else is flesh.",
                           st, width=g.measure)
    opener.toc_key = "02"
    s += [opener, spacer(14)]

    s += [p("Four words do all the work", st, "h3")]
    s += [p("A swing high is a peak with lower highs either side of it; a swing low is a "
            "trough with higher lows either side. Compare each new swing with the one before "
            "it and you get one of four states. That is the entire method.", st)]
    s += [spacer(10)]
    s += [DataTable(
        ["What you see", "What it means", "What it changes"],
        [["Higher high + higher low", "Buyers are paying up and defending higher ground",
          "Uptrend — look for longs, not shorts"],
         ["Lower high + lower low", "Sellers are accepting lower prices",
          "Downtrend — longs are fighting the tape"],
         ["Higher high, lower low", "Both sides have been caught out; the range is wide",
          "Range — edges matter more than direction"],
         ["Flat highs, flat lows", "Nobody is committed enough to move it",
          "Wait. Thin structure is where overtrading starts"]],
        st, col_widths=[g.measure * 0.30, g.measure * 0.40, g.measure * 0.30])]
    s += [spacer(6), p("Table 2.1 — The four states of structure, and what each one asks "
                       "you to do.", st, "caption")]
    s += [spacer(20)]
    return s


def section_two_b(g, st, book):
    s = [SetSection("Section 02 · Structure in four lines")]
    s += [p("Drawing the two lines that matter", st, "h3")]
    s += [p("Support is a price where buyers have previously stepped in hard enough to stop "
            "a fall. Resistance is the mirror: a price where sellers have stopped a rise. "
            "Both are just records of orders that were resting there before — which is why "
            "they tend to matter again.", st)]
    s += [spacer(12)]
    s += [KpiStrip([
        ("2", "touches draw a line"),
        ("3", "touches make it worth respecting"),
        ("1", "close beyond it to call a break"),
    ], st, width=g.measure)]
    s += [spacer(14), KeepTogether([D.StructureMap(st, width=g.measure), spacer(5),
          p("Fig 2.1 — A rising sequence, a break of resistance, and the retest that "
            "confirms it.", st, "caption")])]
    s += [spacer(18), p("Two touches draw a line. The third is the test.", st, "h3")]
    s += [p("Any two points can be joined by a line, which is why a line drawn from one touch "
            "is a guess. Wait for a second touch before you treat a level as real, and treat "
            "the third as the moment the level is being tested rather than discovered. A "
            "fourth touch is usually where it breaks — each test consumes some of the orders "
            "that made it hold.", st)]
    s += [spacer(10), Callout("Draw levels before the session, not during it", [
        p("A level drawn while price is approaching it is drawn to agree with the position "
          "you already want. Mark the three levels that matter on a quiet chart, then leave "
          "them alone until the session ends.", st, "callout_body"),
    ], st)]
    s += [spacer(20)]
    return s


def section_two_c(g, st, book):
    s = [SetSection("Section 02 · Structure in four lines")]
    s += [p("Break, or fakeout?", st, "h3")]
    s += [p("A break is a <b>close</b> beyond the level, followed by a period that does not "
            "immediately reclaim it. A fakeout is a wick through the level and a close back "
            "on the original side — often in the same candle.", st)]
    s += [spacer(4),
          p("The retest is the part beginners skip. After a resistance level breaks, price "
            "often returns to it from above, and the level behaves as support. That second "
            "visit is where risk can be defined tightly: the entry is close to the level, so "
            "the stop can sit just beyond it, and the distance between entry and invalidation "
            "stays small.", st)]
    s += [spacer(10)]
    s += [Bullets([
        "<b>Close beyond, not wick beyond.</b> Wicks are attempts; closes are agreements.",
        "<b>One close is evidence, two is confirmation.</b> The second close is what turns a "
        "probe into a change of structure.",
        "<b>If price re-enters the old range and closes there,</b> the break failed. That is "
        "information, not humiliation — treat it as a level that has flipped back.",
        "<b>Structure on a higher timeframe outranks structure on a lower one.</b> A "
        "five-minute breakout against a daily downtrend is a small trade at best.",
    ], st)]
    s += [spacer(12), PullQuote("Trade the level, not the story about the level.", st,
                                width=g.measure)]
    s += [spacer(14), HairLine(), spacer(10)]
    s += [p("Do this now", st, "h3")]
    s += [CheckList([
        "On a daily chart, mark the last three swing highs and three swing lows. Number them "
        "in the order they happened.",
        "Write the sequence: are the highs rising or falling? And the lows?",
        "Draw one support and one resistance line, using at least two touches each.",
        "Find the most recent close that broke one of your lines. Did price retest it? Did "
        "the retest hold?",
        "Now switch to a four-hour chart and repeat. If the structure disagrees with the "
        "daily, the daily wins.",
    ], st)]
    s += [PageBreak()]
    return s


def closing(g, st, book):
    s = [SetSection("What comes next")]
    s += [spacer(20),
          Paragraph("The rest of the guide", st["opener_title"]), spacer(8), Rule(), spacer(8)]
    s += [p("This preview contains the first two sections in full. The complete Solo edition "
            "continues with five more, each written the same way — one skill, one drill, and a "
            "short list of what to check before you risk money:", st)]
    s += [spacer(10)]
    s += [Bullets([
        "<b>03 · Order types.</b> Market, limit, stop, take-profit. What each one actually "
        "asks the book to do, and when a limit order is the difference between a fill and a "
        "chase.",
        "<b>04 · Leverage arithmetic.</b> Margin, notional and liquidation distance, worked "
        "through line by line, so the number on the screen stops being a surprise.",
        "<b>05 · Risk per trade.</b> Position sizing from the stop distance rather than from "
        "the amount you want to make, with the table that makes the 1% rule obvious.",
        "<b>06 · The two positions you should never take.</b> Revenge trades and trades "
        "without a stop — how they are built, and the habits that replace them.",
        "<b>07 · The safety checklist.</b> Wallet hygiene, seed-phrase discipline and the "
        "seven scam patterns that account for most losses that have nothing to do with "
        "trading at all.",
    ], st)]
    s += [spacer(14), HairLine(), spacer(10)]
    s += [Callout("About the charts in this book", [
        p("Every diagram is drawn schematically to teach a shape. They are not price "
          "histories, and no figure in this book is a forecast. Where a worked example uses "
          "numbers, the arithmetic is shown so you can check it.", st, "callout_body"),
    ], st)]
    s += [spacer(14),
          p("Blockchain Bullhorn · " + SUPPORT, st, "small"),
          spacer(2),
          p("This is a pre-release preview: sections 01 and 02 of the Solo edition 2026.",
            st, "caption")]
    return s


def story(g, st, book):
    s = []
    s += front_matter(g, st, book)
    s += foreword(g, st, book)
    s += section_one(g, st, book)
    s += section_one_b(g, st, book)
    s += section_one_c(g, st, book)
    s += section_two(g, st, book)
    s += section_two_b(g, st, book)
    s += section_two_c(g, st, book)
    s += closing(g, st, book)
    return s


JOBS = {
    "preview": {
        "slug": "cheat-guide-2026-preview",
        "title": "The Crypto Cheat Guide 4.0 — Solo edition 2026 (preview)",
        "subject": "Reading a candle, structure, support and resistance — sections 1–2",
        "running_head": "The Crypto Cheat Guide",
        "footer": FOOTER,
        "author": "Calvin Hill",
        "front_pages": 4,   # cover, inside cover, contents, foreword
    }
}
