# Bengali product brochure

Sales brochure for the Photocard Generator in Bengali: PDF (A4, 8 pages), Word (A4, 8 pages) and PowerPoint (16:9, 13 slides).
The text names the product only ("ফটোকার্ড জেনারেটর"), not the newsroom brand; screenshots and cards still show the real app artwork.

| Path | What |
|---|---|
| `brochure.html` | Editable source of the PDF (HTML + CSS) |
| `scripts/content.py` | Text of the Word and PowerPoint versions; keep in step with `brochure.html` |
| `dist/photocard-generator-brochure-bn.docx` | Editable Word version |
| `dist/photocard-generator-brochure-bn.pptx` | Editable PowerPoint deck |
| `dist/photocard-generator-brochure-bn.pdf` | Rendered PDF |
| `assets/cards/` | Cards exported from the app with demo content (1080 × 1350 PNG) |
| `assets/screens/` | App screenshots (desktop, mobile, panels) |
| `assets/pdf/` | JPEG copies sized for the PDF (generated) |
| `VERIFICATION.md` | What was checked, and open limitations (Bengali) |

## Rebuild (from the repo root)

```powershell
node docs/brochure/scripts/capture.mjs                 # screenshots + cards from staging (optional: pass a base URL)
python docs/brochure/scripts/prepare_images.py         # print-sized JPEGs
node docs/brochure/scripts/render.mjs                  # HTML -> PDF, warns on overflow, missing fonts or broken images
python docs/brochure/scripts/inspect_pdf.py            # page PNGs in dist/pages + embedded-font list
python docs/brochure/scripts/build_docx.py             # Word version
python docs/brochure/scripts/build_pptx.py             # PowerPoint version
powershell -File docs/brochure/scripts/office_to_pdf.ps1 <outDir>   # export both through Word/PowerPoint to check layout
```

The capture script needs a deployment without `SITE_PASSWORD` (staging) or a local `wrangler dev`.
It uses demo content only and never connects a social account.

Requirements: Playwright's Chromium (`npx playwright install chromium`), Python with `pillow pypdfium2 pypdf python-docx python-pptx`, Microsoft Office for the layout check, and
Windows fonts *Nirmala UI* and *Segoe UI* (body text). Headings use the Star News fonts in `public/fonts`.
