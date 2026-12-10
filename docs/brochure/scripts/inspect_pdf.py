"""Rasterise every PDF page for visual review and list embedded fonts.

Usage (repo root): python docs/brochure/scripts/inspect_pdf.py [out_dir]
"""
import sys
from pathlib import Path

import pypdfium2 as pdfium
from pypdf import PdfReader

PDF = Path(__file__).resolve().parent.parent / "dist" / "photocard-generator-brochure-bn.pdf"
out = Path(sys.argv[1]) if len(sys.argv) > 1 else PDF.parent / "pages"
out.mkdir(parents=True, exist_ok=True)

reader = PdfReader(PDF)
fonts = set()
for page in reader.pages:
    for font in (page.get("/Resources", {}).get("/Font") or {}).values():
        font = font.get_object()
        descriptor = (font.get("/DescendantFonts") or [font])[0].get_object().get("/FontDescriptor")
        embedded = bool(descriptor and any(k in descriptor.get_object() for k in ("/FontFile", "/FontFile2", "/FontFile3")))
        fonts.add((str(font.get("/BaseFont")), embedded))
print("pages:", len(reader.pages), "size(pt):", reader.pages[0].mediabox.width, reader.pages[0].mediabox.height)
for name, embedded in sorted(fonts):
    print("font", name, "embedded" if embedded else "NOT EMBEDDED")
print("page 2 text sample:", reader.pages[1].extract_text()[:160].replace("\n", " "))

doc = pdfium.PdfDocument(str(PDF))
for i in range(len(doc)):
    doc[i].render(scale=110 / 72).to_pil().save(out / f"page-{i + 1}.png")
print("rendered to", out)
