"""Build the editable PowerPoint deck (16:9) from content.py.

Usage (repo root): python docs/brochure/scripts/build_pptx.py
"""
from pathlib import Path

from PIL import Image
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.oxml.ns import qn
from pptx.util import Emu, Pt

import content as c

ROOT = Path(__file__).resolve().parent.parent
IMG = ROOT / "assets" / "pdf"
OUT = ROOT / "dist" / "photocard-generator-brochure-bn.pptx"
FONT = "Nirmala UI"
RED, INK, MUTED, DARK, PAPER, SURFACE, YELLOW, LINE = "C51F2A", "171717", "5C5A55", "24272C", "F5F1E8", "FFFDF8", "FFD100", "D8D2C6"
MM = 36000  # EMU per millimetre

prs = Presentation()
prs.slide_width, prs.slide_height = Emu(338.67 * MM), Emu(190.5 * MM)
W, H = 338.67, 190.5
BLANK = prs.slide_layouts[6]


def rgb(hex_color):
    return RGBColor.from_string(hex_color)


def font(run, size, bold=False, color=INK):
    """Set Latin and complex-script fonts; PowerPoint renders Bengali from the cs face."""
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = rgb(color)
    rpr = run._r.get_or_add_rPr()
    rpr.set("lang", "bn-BD")
    for tag in ("a:latin", "a:ea", "a:cs"):
        el = rpr.find(qn(tag))
        if el is None:
            el = rpr.makeelement(qn(tag), {})
            rpr.append(el)
        el.set("typeface", FONT)


def box(slide, x, y, w, h, fill=None, line=None, radius=False):
    shape = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE if radius else MSO_SHAPE.RECTANGLE, Emu(x * MM), Emu(y * MM), Emu(w * MM), Emu(h * MM))
    if radius:
        shape.adjustments[0] = 0.06
    if fill:
        shape.fill.solid()
        shape.fill.fore_color.rgb = rgb(fill)
    else:
        shape.fill.background()
    if line:
        shape.line.color.rgb = rgb(line)
        shape.line.width = Pt(0.75)
    else:
        shape.line.fill.background()
    shape.shadow.inherit = False
    return shape


def text(slide, x, y, w, h, paragraphs, anchor=MSO_ANCHOR.TOP, align=PP_ALIGN.LEFT, shape=None):
    """paragraphs: list of (text, size, bold, color) or lists of such runs."""
    tb = shape or slide.shapes.add_textbox(Emu(x * MM), Emu(y * MM), Emu(w * MM), Emu(h * MM))
    tf = tb.text_frame
    tf.word_wrap = True
    tf.vertical_anchor = anchor
    for side in ("margin_left", "margin_right", "margin_top", "margin_bottom"):
        setattr(tf, side, Emu(1.5 * MM))
    for i, item in enumerate(paragraphs):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.alignment = align
        p.line_spacing = 1.15
        runs = item if isinstance(item, list) else [item]
        for t, size, bold, color in runs:
            font(p.add_run() if t else p.add_run(), size, bold, color)
            p.runs[-1].text = t
        if len(runs) and runs[0][1] < 14:
            p.space_after = Pt(4)
    return tb


def picture(slide, name, x, y, w=None, h=None, border=True):
    path = IMG / f"{name}.jpg"
    iw, ih = Image.open(path).size
    if w and not h:
        h = w * ih / iw
    if h and not w:
        w = h * iw / ih
    pic = slide.shapes.add_picture(str(path), Emu(x * MM), Emu(y * MM), Emu(w * MM), Emu(h * MM))
    if border:
        pic.line.color.rgb = rgb(LINE)
        pic.line.width = Pt(0.75)
    return pic, w, h


def crop_top(slide, name, x, y, w, h):
    """Place an image filling w×h, cropped from the bottom (keeps the top of tall screenshots)."""
    path = IMG / f"{name}.jpg"
    iw, ih = Image.open(path).size
    pic, _, _ = picture(slide, name, x, y, w, w * ih / iw)
    full_h = w * ih / iw
    if full_h > h:
        pic.crop_bottom = 1 - h / full_h
        pic.height = Emu(h * MM)
    return pic


def demo_tag(slide, x, y):
    tag = box(slide, x, y, 13, 5, fill="171717", radius=True)
    text(slide, 0, 0, 0, 0, [("নমুনা", 8, True, "FFFFFF")], anchor=MSO_ANCHOR.MIDDLE, align=PP_ALIGN.CENTER, shape=tag)


def page(kicker, title, lead=None, number=None):
    slide = prs.slides.add_slide(BLANK)
    slide.background.fill.solid()
    slide.background.fill.fore_color.rgb = rgb(SURFACE)
    box(slide, 0, 0, W, 2.2, fill=RED)
    text(slide, 16, 9, 250, 7, [("✦ " + kicker, 11, True, RED)])
    text(slide, 16, 15, 300, 14, [(title, 26, True, INK)])
    if lead:
        text(slide, 16, 30, 300, 14, [(lead, 14, False, "333333")])
    text(slide, 16, H - 10, 200, 6, [(c.PRODUCT, 9, False, MUTED)])
    if number:
        text(slide, W - 36, H - 10, 20, 6, [(number, 10, True, INK)], align=PP_ALIGN.RIGHT)
    return slide


def table(slide, x, y, w, rows, widths, header=None, size=11, row_h=9, status_col=None):
    n = len(rows) + (1 if header else 0)
    shape = slide.shapes.add_table(n, len(widths), Emu(x * MM), Emu(y * MM), Emu(w * MM), Emu(row_h * n * MM))
    t = shape.table
    for i, wd in enumerate(widths):
        t.columns[i].width = Emu(wd * MM)
    all_rows = ([header] if header else []) + rows
    for r, row in enumerate(all_rows):
        t.rows[r].height = Emu(row_h * MM)
        for col, value in enumerate(row):
            cell = t.cell(r, col)
            cell.margin_left = cell.margin_right = Emu(2 * MM)
            cell.margin_top = cell.margin_bottom = Emu(1 * MM)
            cell.vertical_anchor = MSO_ANCHOR.MIDDLE
            is_header = header and r == 0
            fg, bg, bold = INK, ("FAF7F0" if r % 2 == 0 else "FFFFFF"), col == 0
            if is_header:
                fg, bg, bold = "FFFFFF", DARK, True
            elif status_col is not None and col == status_col:
                label, fg, bg, _ = c.STATUS[value]
                value, bold = label, True
            cell.fill.solid()
            cell.fill.fore_color.rgb = rgb(bg)
            tf = cell.text_frame
            tf.word_wrap = True
            p = tf.paragraphs[0]
            run = p.add_run()
            run.text = value
            font(run, size, bold, fg)
    return shape


# 1. Cover
s = prs.slides.add_slide(BLANK)
s.background.fill.solid()
s.background.fill.fore_color.rgb = rgb(DARK)
box(s, 0, 0, W, 3, fill=RED)
text(s, 16, 16, 150, 8, [("✦ " + c.TAGLINE, 13, True, RED)])
text(s, 16, 27, 145, 46, [("ফটোকার্ড", 44, True, "FFFFFF"), ("জেনারেটর", 44, True, YELLOW)])
text(s, 16, 80, 140, 30, [(c.VALUE, 16, False, "E9E6DF")])
for i, chip in enumerate(c.CHIPS):
    chip_box = box(s, 16 + (i % 2) * 68, 116 + (i // 2) * 12, 64, 9, line="8A8A8A", radius=True)
    text(s, 0, 0, 0, 0, [(chip, 12, False, "FFFFFF")], anchor=MSO_ANCHOR.MIDDLE, align=PP_ALIGN.CENTER, shape=chip_box)
text(s, 16, 168, 150, 8, [(c.DEMO_NOTE, 9, False, "C9C5BC")])
picture(s, "screens-desktop-editor", 168, 28, w=155)
_, cw, ch = picture(s, "cards-common-card", 268, 92, w=62, border=False)
demo_tag(s, 268 + cw - 15, 94)

# 2. Overview
s = page("পরিচিতি", "এক নজরে ফটোকার্ড জেনারেটর", c.OVERVIEW, "২")
text(s, 16, 54, 120, 8, [("কারা ব্যবহার করবেন", 15, True, INK)])
for i, (who, why) in enumerate(c.WHO):
    x = 16 + i * 77
    card = box(s, x, 64, 72, 30, fill="FFFFFF", line=LINE, radius=True)
    text(s, 0, 0, 0, 0, [(who, 15, True, INK), (why, 12.5, False, MUTED)], shape=card)
for i, (big, small) in enumerate(c.FACTS):
    x = 16 + i * 77
    box(s, x, 108, 72, 1.2, fill=RED)
    text(s, x, 111, 72, 30, [(big, 24, True, INK), (small, 11, False, MUTED)])
note = box(s, 16, 148, 306, 26, fill=PAPER, radius=True)
text(s, 0, 0, 0, 0, [[("জেনে রাখুন: ", 11, True, INK), (c.GOOD_TO_KNOW, 11, False, INK)]], anchor=MSO_ANCHOR.MIDDLE, shape=note)

# 3. Problems → solutions
s = page("পরিচিতি", "প্রতিদিনের যে কাজগুলো সহজ হয়", "বাঁয়ে সাধারণ সমস্যা, ডানে টুলটি কীভাবে সাহায্য করে।", "৩")
for i, (prob, sol) in enumerate(c.PROBLEMS):
    y = 48 + i * 25
    a = box(s, 16, y, 145, 21, fill="F4ECE9", radius=True)
    text(s, 0, 0, 0, 0, [(prob, 14, False, "5B2A26")], anchor=MSO_ANCHOR.MIDDLE, shape=a)
    text(s, 163, y + 4, 12, 12, [("→", 18, True, RED)], align=PP_ALIGN.CENTER)
    b = box(s, 177, y, 145, 21, fill="E9F3EC", radius=True)
    text(s, 0, 0, 0, 0, [(sol, 14, False, "1B4D2C")], anchor=MSO_ANCHOR.MIDDLE, shape=b)

# 4–5. Features, split over two slides.
for part, (rows, num) in enumerate(((c.FEATURES[:7], "৪"), (c.FEATURES[7:], "৫"))):
    s = page("ফিচার ও সুবিধা", "কী কী করা যায়, আর তাতে আপনার লাভ" + (" (২)" if part else ""),
             "প্রতিটি সারিতে সুবিধা → ব্যবহারকারীর লাভ। এখানের সবকিছু বর্তমান অ্যাপে যাচাই করা।", num)
    data = [(f + (f" ({st})" if st else ""), b, g) for f, b, g, st in rows]
    table(s, 16, 48, 306, data, [70, 130, 106], header=["ফিচার", "সুবিধা", "ব্যবহারকারীর লাভ"], size=12, row_h=16)

# 6. Steps
s = page("কাজের ধাপ", "চার ধাপে একটি কার্ড", "বাঁ পাশে নিয়ন্ত্রণ, মাঝখানে লাইভ প্রিভিউ। প্রতিটি পরিবর্তন সঙ্গে সঙ্গে প্রিভিউতে দেখা যায়।", "৬")
for i, (title, body) in enumerate(c.STEPS):
    x, y = 16 + (i % 2) * 118, 50 + (i // 2) * 62
    num = box(s, x, y, 12, 12, fill=YELLOW, radius=True)
    text(s, 0, 0, 0, 0, [("১২৩৪"[i], 18, True, INK)], anchor=MSO_ANCHOR.MIDDLE, align=PP_ALIGN.CENTER, shape=num)
    text(s, x + 15, y - 1, 98, 56, [(title, 17, True, INK), (body, 13, False, "333333")])
pic, mw, mh = picture(s, "screens-mobile-top", 262, 40, h=138)
demo_tag(s, 262 + mw - 15, 100)

# 7. Templates
s = page("টেমপ্লেট", "৭টি তৈরি ডিজাইন", "প্রতিটি ছবি অ্যাপ থেকে সরাসরি ডাউনলোড করা আসল এক্সপোর্ট, শুধু লেখা আর ছবি নমুনা।", "৭")
for i, (name, label, kind, desc) in enumerate(c.TEMPLATES):
    x = 16 + i * 38.6
    _, cw, ch = picture(s, name, x, 50, w=35)
    text(s, x - 1, 50 + ch + 1, 38, 32, [("নমুনা", 8, True, MUTED), (label, 10, True, INK), (kind, 9, True, "185F8D"), (desc, 9, False, MUTED)])
note = box(s, 16, 150, 306, 24, fill=PAPER, radius=True)
text(s, 0, 0, 0, 0, [[("কোনটি কখন? ", 11, True, INK), (c.WHICH_TEMPLATE, 11, False, INK)]], anchor=MSO_ANCHOR.MIDDLE, shape=note)

# 8. Customization
s = page("কাস্টমাইজেশন", "যা যা বদলানো যায়", "টেমপ্লেটের ব্র্যান্ড অংশ একই থাকে। খবরের অংশগুলো আপনি নিজের মতো সাজাতে পারেন।", "৮")
for i, (title, body) in enumerate(c.CONTROLS):
    x, y = 16 + (i % 4) * 63, 48 + (i // 4) * 54
    card = box(s, x, y, 60, 50, fill="FFFFFF", line=LINE, radius=True)
    text(s, 0, 0, 0, 0, [(title, 13.5, True, RED), (body, 10.5, False, INK)], shape=card)
note = box(s, 16, 158, 249, 16, fill=PAPER, radius=True)
text(s, 0, 0, 0, 0, [(c.SHORTCUTS, 10.5, False, INK)], anchor=MSO_ANCHOR.MIDDLE, shape=note)
crop_top(s, "screens-layout", 271, 48, 52, 126)

# 9. Export
s = page("প্রিভিউ ও এক্সপোর্ট", "যেমন দেখবেন, তেমনই পাবেন", c.EXPORT_INTRO, "৯")
table(s, 16, 50, 190, c.EXPORT, [55, 135], header=["এক্সপোর্ট", "বিবরণ"], size=13, row_h=17)
picture(s, "cards-special-card-bottom", 226, 46, h=126)
demo_tag(s, 226 + 126 * 0.8 - 15, 48)

# 10. Sharing
s = page("শেয়ার", "শেয়ার: কোনটি কোন অবস্থায়", None, "১০")
table(s, 16, 32, 250, [(f, d, k) for f, d, k in c.SHARING], [72, 140, 38], header=["ফিচার", "বিবরণ", "অবস্থা"], size=10.5, row_h=17, status_col=2)
text(s, 16, 158, 250, 14, [(c.SHARE_NOTE, 10, False, MUTED),
                           (" · ".join(f"{v[0]}: {v[3]}" for v in c.STATUS.values()), 9, False, MUTED)])
crop_top(s, "screens-share-panel", 276, 32, 46, 142)

# 11. Use cases
s = page("ব্যবহারের ক্ষেত্র", "কোথায় কাজে লাগে", "ছবিগুলো নমুনা কনটেন্টে তৈরি আসল এক্সপোর্ট।", "১১")
for i, (name, title, body) in enumerate(c.USES):
    x = 16 + i * 77
    card = box(s, x, 48, 72, 124, fill="FFFFFF", line=LINE, radius=True)
    picture(s, name, x + 6, 54, w=60)
    text(s, x + 3, 131, 66, 40, [(title, 16, True, INK), (body, 12.5, False, MUTED)])

# 12. FAQ
s = page("প্রশ্নোত্তর", "প্রায়ই যা জানতে চান", None, "১২")
for i, (q, a) in enumerate(c.FAQ):
    x, y = 16 + (i % 2) * 156, 36 + (i // 2) * 44
    text(s, x, y, 150, 40, [(q, 18, True, INK), (a, 14, False, "333333")])

# 13. Call to action
s = prs.slides.add_slide(BLANK)
s.background.fill.solid()
s.background.fill.fore_color.rgb = rgb(RED)
text(s, 20, 50, 190, 20, [(c.CTA_TITLE, 34, True, "FFFFFF")])
text(s, 20, 76, 180, 30, [(c.CTA_BODY, 16, False, "FFE9E9")])
contact = box(s, 220, 50, 100, 50, fill="FFFFFF", radius=True)
text(s, 0, 0, 0, 0, [("যোগাযোগ", 16, True, INK), (c.CONTACT, 13, False, MUTED)], anchor=MSO_ANCHOR.MIDDLE, shape=contact)
text(s, 20, 168, 300, 8, [(f"{c.PRODUCT} · {c.DEMO_NOTE}", 9, False, "FFE9E9")])

prs.core_properties.title = f"{c.PRODUCT} — পরিচিতি"
prs.core_properties.author = ""
OUT.parent.mkdir(exist_ok=True)
prs.save(OUT)
print("wrote", OUT, len(prs.slides), "slides")
