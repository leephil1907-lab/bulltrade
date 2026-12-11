"""
Brand fonts for the ebooks.

The site ships Inter (variable) and PT Serif (static) as woff2. reportlab needs
plain TrueType outlines, so at build time we decompress the exact same files the
website serves and — for the variable Inter — cut static instances at the weights
the book uses. That way the PDF cannot drift to a "similar" typeface, and no
font is downloaded from a third party.

Cache lands in tools/ebooks/.fonts (gitignored, rebuilt on demand).
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
SRC = os.path.join(ROOT, "public", "assets", "fonts")
CACHE = os.path.join(HERE, ".fonts")

# (output name, source woff2, static instance weight or None)
FONTS = [
    ("Inter-Regular.ttf", "inter-var-latin.woff2", 400),
    ("Inter-Medium.ttf", "inter-var-latin.woff2", 500),
    ("Inter-SemiBold.ttf", "inter-var-latin.woff2", 600),
    ("Inter-Bold.ttf", "inter-var-latin.woff2", 700),
    # display weights for the cover: the product line is set in heavy, tight type
    ("Inter-ExtraBold.ttf", "inter-var-latin.woff2", 800),
    ("Inter-Black.ttf", "inter-var-latin.woff2", 900),
    ("PTSerif-Regular.ttf", "ptserif-400-normal-latin.woff2", None),
    ("PTSerif-Italic.ttf", "ptserif-400-italic-latin.woff2", None),
]


def _load_woff2(path):
    """woff2 -> TTFont, in memory."""
    from fontTools.ttLib import TTFont
    return TTFont(path)


def build(force=False):
    from fontTools.ttLib import TTFont
    from fontTools.varLib.instancer import instantiateVariableFont

    os.makedirs(CACHE, exist_ok=True)
    missing = [f for f in FONTS if not os.path.exists(os.path.join(CACHE, f[0]))]
    if not missing and not force:
        return CACHE

    # woff2 decoding needs brotli; decompress each distinct source once
    sources = {}
    for _, src, _w in FONTS:
        src_path = os.path.join(SRC, src)
        if not os.path.exists(src_path):
            sys.exit("missing brand font: " + src_path)
        if src not in sources:
            sources[src] = TTFont(src_path)

    for out, src, weight in FONTS:
        target = os.path.join(CACHE, out)
        if os.path.exists(target) and not force:
            continue
        # re-read per output: instancing mutates the font
        font = TTFont(os.path.join(SRC, src))
        if weight is not None:
            font = instantiateVariableFont(font, {"wght": weight}, inplace=True,
                                           updateFontNames=True)
        font.flavor = None  # strip woff2 wrapper -> plain TrueType
        font.save(target)
        print("  font ->", out)

    return CACHE


def register():
    """Register every face under the names the book's styles use."""
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont as RLFont

    cache = build()
    faces = {
        "Inter": "Inter-Regular.ttf",
        "Inter-Med": "Inter-Medium.ttf",
        "Inter-Semi": "Inter-SemiBold.ttf",
        "Inter-Bold": "Inter-Bold.ttf",
        "Inter-XBold": "Inter-ExtraBold.ttf",
        "Inter-Black": "Inter-Black.ttf",
        "PTSerif": "PTSerif-Regular.ttf",
        "PTSerif-It": "PTSerif-Italic.ttf",
    }
    registered = set(pdfmetrics.getRegisteredFontNames())
    for name, filename in faces.items():
        if name in registered:
            continue
        pdfmetrics.registerFont(RLFont(name, os.path.join(cache, filename)))
    return list(faces)


if __name__ == "__main__":
    cache = build(force="--force" in sys.argv)
    print("fonts ready in", cache)
