"""Build the editable Word brochure (A4) from content.py.

Usage (repo root): python docs/brochure/scripts/build_docx.py
"""
from pathlib import Path

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Mm, Pt, RGBColor

import content as c

ROOT = Path(__file__).resolve().parent.parent
IMG = ROOT / "assets" / "pdf"
import sys

OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "dist" / "photocard-generator-brochure-bn.docx"
FONT = "Nirmala UI"
RED, INK, MUTED, DARK = "C51F2A", "171717", "5C5A55", "24272C"


# OOXML requires child elements in schema order; Word may refuse or "repair" files that break it.
ORDER = {
    "rPr": ["rStyle", "rFonts", "b", "bCs", "i", "iCs", "caps", "smallCaps", "strike", "dstrike", "outline", "shadow",
            "emboss", "imprint", "noProof", "snapToGrid", "vanish", "webHidden", "color", "spacing", "w", "kern",
            "position", "sz", "szCs", "highlight", "u", "effect", "bdr", "shd", "fitText", "vertAlign", "rtl", "cs",
            "em", "lang", "eastAsianLayout", "specVanish", "oMath"],
    "tblPr": ["tblStyle", "tblpPr", "tblOverlap", "bidiVisual", "tblStyleRowBandSize", "tblStyleColBandSize", "tblW",
              "jc", "tblCellSpacing", "tblInd", "tblBorders", "shd", "tblLayout", "tblCellMar", "tblLook"],
    "tcPr": ["cnfStyle", "tcW", "gridSpan", "hMerge", "vMerge", "tcBorders", "shd", "noWrap", "tcMar", "textDirection",
             "tcFitText", "vAlign", "hideMark"],
}


def tidy(root):
    for tag, order in ORDER.items():
        rank = {name: i for i, name in enumerate(order)}
        for parent in root.iter(qn(f"w:{tag}")):
            children = list(parent)
            # Keep the last of any duplicated element (later settings win).
            seen = {}
            for child in children:
                seen[child.tag] = child
            for child in children:
                parent.remove(child)
            for child in sorted(seen.values(), key=lambda el: rank.get(el.tag.split("}")[1], 99)):
                parent.append(child)


def style_run(run, size=10.5, bold=False, color=INK):
    """Bengali is a complex script: Word picks the cs font and szCs size, so set both."""
    run.font.name = FONT
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = RGBColor.from_string(color)
    rpr = run._element.get_or_add_rPr()
    fonts = rpr.find(qn("w:rFonts"))
    for attr in ("w:ascii", "w:hAnsi", "w:cs", "w:eastAsia"):
        fonts.set(qn(attr), FONT)
    for tag, val in (("w:szCs", str(int(size * 2))), ("w:bCs", None)):
        if tag == "w:bCs" and not bold:
            continue
        el = OxmlElement(tag)
        if val:
            el.set(qn("w:val"), val)
        rpr.append(el)
    lang = OxmlElement("w:lang")
    lang.set(qn("w:val"), "en-US")
    lang.set(qn("w:bidi"), "bn-BD")
    rpr.append(lang)
    return run


def para(doc_or_cell, text="", size=10.5, bold=False, color=INK, after=4, align=None, line=1.25):
    p = doc_or_cell.add_paragraph()
    p.paragraph_format.space_after = Pt(after)
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.line_spacing = line
    if align:
        p.alignment = align
    if text:
        style_run(p.add_run(text), size, bold, color)
    return p


def shade(cell, hex_color):
    tcpr = cell._element.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), hex_color)
    tcpr.append(shd)


def cell_margins(table, mm=2):
    tblpr = table._element.tblPr
    mar = OxmlElement("w:tblCellMar")
    for side in ("top", "left", "bottom", "right"):
        el = OxmlElement(f"w:{side}")
        el.set(qn("w:w"), str(int(mm * 56.7)))
        el.set(qn("w:type"), "dxa")
        mar.append(el)
    tblpr.append(mar)


def borders(table, color="D8D2C6"):
    tblpr = table._element.tblPr
    b = OxmlElement("w:tblBorders")
    for side in ("top", "left", "bottom", "right", "insideH", "insideV"):
        el = OxmlElement(f"w:{side}")
        el.set(qn("w:val"), "single")
        el.set(qn("w:sz"), "4")
        el.set(qn("w:color"), color)
        b.append(el)
    tblpr.append(b)


def first_para(cell, text, size=10, bold=False, color=INK, after=2):
    p = cell.paragraphs[0]
    p.paragraph_format.space_after = Pt(after)
    p.paragraph_format.line_spacing = 1.2
    style_run(p.add_run(text), size, bold, color)
    return p


NEW_PAGE = [False]


def heading(doc, kicker, title, lead=None):
    # Start sections with page_break_before, so a full page never leaves an empty break paragraph behind.
    k = para(doc, "✦ " + kicker, 9.5, True, RED, after=2)
    k.paragraph_format.page_break_before = NEW_PAGE[0]
    NEW_PAGE[0] = False
    para(doc, title, 20, True, INK, after=6, line=1.1)
    if lead:
        para(doc, lead, 11, False, "333333", after=8)


def page_break(doc):
    NEW_PAGE[0] = True


def image(doc_or_cell, name, width_mm, caption=None):
    p = doc_or_cell.add_paragraph() if not hasattr(doc_or_cell, "paragraphs") or doc_or_cell.paragraphs[0].text else doc_or_cell.paragraphs[0]
    p.paragraph_format.space_after = Pt(2)
    p.add_run().add_picture(str(IMG / f"{name}.jpg"), width=Mm(width_mm))
    if caption:
        para(doc_or_cell, caption, 8.5, False, MUTED, after=6)


def table(doc, rows, widths, header=None, size=9.5):
    t = doc.add_table(rows=0, cols=len(widths))
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    borders(t)
    cell_margins(t, 1.8)
    if header:
        cells = t.add_row().cells
        for cell, text in zip(cells, header):
            shade(cell, DARK)
            first_para(cell, text, size, True, "FFFFFF")
    for i, row in enumerate(rows):
        cells = t.add_row().cells
        for j, (cell, value) in enumerate(zip(cells, row)):
            if i % 2:
                shade(cell, "FAF7F0")
            if callable(value):
                value(cell)
            else:
                first_para(cell, value, size, j == 0)
    for row in t.rows:
        for cell, w in zip(row.cells, widths):
            cell.width = Mm(w)
    return t


def status_pill(key):
    label, fg, bg, _ = c.STATUS[key]

    def fill(cell):
        shade(cell, bg)
        first_para(cell, label, 9, True, fg)

    return fill


doc = Document()
section = doc.sections[0]
section.page_width, section.page_height = Mm(210), Mm(297)
for side in ("left_margin", "right_margin"):
    setattr(section, side, Mm(18))
section.top_margin, section.bottom_margin = Mm(16), Mm(16)
normal = doc.styles["Normal"]
normal.font.name = FONT
normal.element.rPr.rFonts.set(qn("w:cs"), FONT)

# Footer: product name and page number.
footer = section.footer.paragraphs[0]
style_run(footer.add_run(f"{c.PRODUCT} · পরিচিতি পুস্তিকা · পৃষ্ঠা "), 8.5, False, MUTED)
fld = footer.add_run()
for kind, text in (("begin", None), (None, "PAGE"), ("end", None)):
    if kind:
        el = OxmlElement("w:fldChar")
        el.set(qn("w:fldCharType"), kind)
    else:
        el = OxmlElement("w:instrText")
        el.text = text
    fld._element.append(el)
style_run(fld, 8.5, True, INK)

# Cover
para(doc, "✦ " + c.TAGLINE, 11, True, RED, after=10)
para(doc, c.PRODUCT, 34, True, INK, after=6, line=1.05)
para(doc, c.VALUE, 13.5, False, "333333", after=8)
para(doc, "  ·  ".join(c.CHIPS), 10.5, True, RED, after=10)
image(doc, "screens-desktop-editor", 174, "ডেস্কটপে এডিটর: বাঁয়ে নিয়ন্ত্রণ, মাঝে লাইভ প্রিভিউ, ডানে শেয়ার প্যানেল।")
grid = doc.add_table(rows=1, cols=3)
for cell, (name, cap) in zip(grid.rows[0].cells, [("cards-common-card", "Photo on top"), ("cards-just-in", "Just In"), ("cards-breaking-news", "Breaking News")]):
    image(cell, name, 52, f"নমুনা · {cap}")
para(doc, c.DEMO_NOTE, 8.5, False, MUTED, after=0)
page_break(doc)

# Overview
heading(doc, "পরিচিতি", "এক নজরে ফটোকার্ড জেনারেটর", c.OVERVIEW)
para(doc, "কারা ব্যবহার করবেন", 12.5, True, after=4)
table(doc, [(a, b) for a, b in c.WHO], [50, 124])
para(doc, "", after=4)
para(doc, "প্রতিদিনের যে কাজগুলো সহজ হয়", 12.5, True, after=4)
table(doc, c.PROBLEMS, [87, 87], header=["সাধারণ সমস্যা", "টুলটি কীভাবে সাহায্য করে"])
para(doc, "", after=4)
note = table(doc, [(f"জেনে রাখুন: {c.GOOD_TO_KNOW}",)], [174])
shade(note.rows[0].cells[0], "F5F1E8")
para(doc, "", after=4)
facts = doc.add_table(rows=1, cols=4)
for cell, (big, small) in zip(facts.rows[0].cells, c.FACTS):
    first_para(cell, big, 17, True, RED, after=0)
    para(cell, small, 9, False, MUTED, after=0)
page_break(doc)

# Features
heading(doc, "ফিচার ও সুবিধা", "কী কী করা যায়, আর তাতে আপনার লাভ",
        "প্রতিটি সারিতে আগে ফিচার, তারপর সুবিধা → ব্যবহারকারীর লাভ। এখানের সবকিছু বর্তমান অ্যাপে যাচাই করা।")
rows = [(f + (f"  [{s}]" if s else ""), f"{b} → {g}।") for f, b, g, s in c.FEATURES]
table(doc, rows, [44, 130], header=["ফিচার", "সুবিধা → ব্যবহারকারীর লাভ"], size=9.8)
page_break(doc)

# Workflow
heading(doc, "কাজের ধাপ", "চার ধাপে একটি কার্ড", "বাঁ পাশে নিয়ন্ত্রণ, মাঝখানে লাইভ প্রিভিউ। প্রতিটি পরিবর্তন সঙ্গে সঙ্গে প্রিভিউতে দেখা যায়।")
layout = doc.add_table(rows=1, cols=2)
left, right = layout.rows[0].cells
left.width, right.width = Mm(118), Mm(56)
for i, (title, text) in enumerate(c.STEPS, start=1):
    p = left.paragraphs[0] if i == 1 else left.add_paragraph()
    p.paragraph_format.space_after = Pt(1)
    style_run(p.add_run(f"{'১২৩৪'[i - 1]}. {title}"), 12, True, INK)
    para(left, text, 10, after=8)
image(right, "screens-mobile-top", 52, "নমুনা · মোবাইলেও একই এডিটর; ডাউনলোড আর কপির বোতাম নিচে স্থির থাকে।")
two = doc.add_table(rows=1, cols=2)
image(two.rows[0].cells[0], "screens-template-picker", 84, "ধাপ ১: টেমপ্লেট মেনু, সংবাদ আর কাস্টম কার্ড আলাদা দলে।")
image(two.rows[0].cells[1], "screens-details", 84, "Details অংশ: তারিখ, বিভাগ আর ছবির ট্যাগ।")
page_break(doc)

# Templates
heading(doc, "টেমপ্লেট", "৭টি তৈরি ডিজাইন", "প্রতিটি ছবি অ্যাপ থেকে সরাসরি ডাউনলোড করা আসল এক্সপোর্ট, শুধু লেখা আর ছবি নমুনা।")
tg = doc.add_table(rows=2, cols=4)
for idx, (name, label, kind, desc) in enumerate(c.TEMPLATES):
    cell = tg.rows[idx // 4].cells[idx % 4]
    image(cell, name, 40)
    p = para(cell, "", after=0)
    style_run(p.add_run(label), 9, True)
    para(cell, f"নমুনা · {kind} · {desc}", 8.5, False, MUTED, after=8)
para(doc, "", after=2)
note = table(doc, [(f"কোনটি কখন? {c.WHICH_TEMPLATE}",)], [174])
shade(note.rows[0].cells[0], "F5F1E8")
page_break(doc)

# Customization
heading(doc, "কাস্টমাইজেশন", "যা যা বদলানো যায়", "টেমপ্লেটের ব্র্যান্ড অংশ একই থাকে। খবরের অংশগুলো আপনি নিজের মতো সাজাতে পারেন।")
table(doc, c.CONTROLS, [40, 134], header=["অংশ", "কী করা যায়"], size=9.8)
para(doc, "", after=4)
note = table(doc, [(c.SHORTCUTS,)], [174])
shade(note.rows[0].cells[0], "F5F1E8")
para(doc, "", after=4)
pair = doc.add_table(rows=1, cols=2)
image(pair.rows[0].cells[0], "screens-layout", 25, "Layout অংশ: QR, বিজ্ঞাপন স্ট্রিপ আর লেয়ার সরানো।")
image(pair.rows[0].cells[1], "cards-common-card-ad", 42, "নমুনা · বিজ্ঞাপন স্ট্রিপসহ এক্সপোর্ট।")
page_break(doc)

# Export and sharing
heading(doc, "প্রিভিউ, এক্সপোর্ট ও শেয়ার", "যেমন দেখবেন, তেমনই পাবেন", c.EXPORT_INTRO)
table(doc, c.EXPORT, [44, 130], header=["এক্সপোর্ট", "বিবরণ"])
para(doc, "", after=4)
para(doc, "শেয়ার: কোনটি কোন অবস্থায়", 12.5, True, after=4)
table(doc, [(f, d, status_pill(k)) for f, d, k in c.SHARING], [50, 94, 30], header=["ফিচার", "বিবরণ", "অবস্থা"], size=9.3)
para(doc, c.SHARE_NOTE, 8.5, False, MUTED, after=6)
para(doc, "চিহ্নের অর্থ: " + " · ".join(f"{v[0]} = {v[3]}" for v in c.STATUS.values()), 8.5, False, MUTED)
page_break(doc)

# Use cases, FAQ, CTA
heading(doc, "ব্যবহারের ক্ষেত্র", "কোথায় কাজে লাগে")
ug = doc.add_table(rows=1, cols=4)
for cell, (name, title, text) in zip(ug.rows[0].cells, c.USES):
    image(cell, name, 38)
    p = para(cell, "", after=0)
    style_run(p.add_run(title), 10.5, True)
    para(cell, text, 9, False, MUTED, after=0)
para(doc, "ছবিগুলো নমুনা কনটেন্টে তৈরি আসল এক্সপোর্ট।", 8.5, False, MUTED, after=8)
para(doc, "✦ প্রশ্নোত্তর", 9.5, True, RED, after=4)
for q, a in c.FAQ:
    para(doc, q, 11, True, after=1)
    para(doc, a, 10, after=6)
cta = doc.add_table(rows=1, cols=2)
borders(cta, RED)
cell_margins(cta, 3)
l, r = cta.rows[0].cells
shade(l, RED)
first_para(l, c.CTA_TITLE, 15, True, "FFFFFF", after=3)
para(l, c.CTA_BODY, 10, False, "FFFFFF", after=0)
first_para(r, "যোগাযোগ", 11, True, after=2)
para(r, c.CONTACT, 10, False, MUTED, after=0)
l.width, r.width = Mm(110), Mm(64)

core = doc.core_properties
core.title = f"{c.PRODUCT} — পরিচিতি পুস্তিকা"
core.subject = "বাংলা পরিচিতি পুস্তিকা"
core.author = ""
OUT.parent.mkdir(exist_ok=True)
tidy(doc.element.body)
for part in (section.footer,):
    tidy(part._element)
doc.save(OUT)
print("wrote", OUT)
