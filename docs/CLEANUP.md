# Cleanup review and verification

Review date: 2026-12-08. The initial working tree was clean. No applicable AGENTS.md was found in the repository or its parent directories. No dependencies, template geometry, remote secrets or deployments were changed.

## Confirmed cleanup implemented

| Change | Evidence / reason |
| --- | --- |
| Remove old `templateSrc`, `photoSrc`, `qrDataUrl` export fields | `html2canvasRenderer.ts` renders `ExportSnapshot.cardElement`; the fields had no readers. Snapshot state and frozen preview DOM remain. |
| Remove `applyStyle` and its unitless-property table | Repository search found only the definition after the old manual export DOM builder was removed. React styles and preview-DOM export remain unchanged. |
| Remove word-count `titleFontSize` helper and four obsolete assertions | Only its old unit tests referenced it. Current behavior uses the registry's default, slider/dropdown and measured Fit headline. Tokenization/highlight tests and browser sizing/fitting regressions remain. |
| Reuse `workerEnv()` in article and image routes | The same caught dynamic import already exists in `imageSecret.ts` and is used by the page/provider routes. Exported handlers and all request/limiter/security checks remain. |
| Correct obsolete comments | Removed square-output and hydration-warning history; corrected the exact host policy, non-encrypted signed-token description, test default date, and explicit sharing KV explanation. |
| Rename `zz-diag.spec.ts` to `hydration.spec.ts` | The file asserts stable hydration, the date, favicon delivery and absence of browser errors. Its assertions are retained unchanged. |
| Rewrite README | Current scripts, seven templates, normal/ad geometry, 1080 x 1350 export, fonts, dates, QR policy, fallback/error paths, sharing bindings and production Worker name were checked against code. |
| Add verified Mermaid workflows | Architecture and sequence diagrams include caches, request limits, photo/custom/ad/error branches, preview snapshots and optional sharing. Both parse and render with Mermaid. |

## Checks actually run

- `npm run check`: zero errors, warnings or hints.
- `npm test`: 120 tests passed. The count decreased by the four assertions for the removed, unused word-count sizing helper; current behavior regressions remain.
- `npm run lint`: passed.
- `npm run build`: passed, including Astro check.
- `npm run test:e2e -- --workers=2`: 81 passed, one existing desktop-only sharing-layout test skipped in mobile emulation. The live article tests passed in both projects on this run.
- Browser tests compared preview/export layer geometry and styles and downloaded PNGs across all seven templates and both normal/ad variants; fitting, overflow, crop, QR, ad and mocked sharing coverage passed.
- `npm run build:staging` and `npm run build:production`: completed; scripts validated the generated Worker names and both limiter namespaces. A default build was run afterward.
- README local links, every package script name, normal/ad assets, font files, template counts, QR/pill/meta settings and dimensions were checked programmatically; no missing entries.
- Both Mermaid blocks were parsed and rendered in a temporary browser using Mermaid's CDN module; no repository dependency was added or updated.
- `git diff --check`: passed. The final diff was reviewed; the preview renderer and fitting geometry remain intact.

## Deferred / intentionally retained

- **Compatibility alias:** `isRtvHost` is explicitly deprecated and covered by a compatibility test in `tests/unit/article.test.ts`. It has no production callers here, but removal would delete an intentional compatibility contract. Retained.
- **Large editor component:** `PhotocardEditor.tsx` still owns interdependent controls, refs, drag handlers and export/share state. A broad component extraction would be an architectural refactor, outside this focused cleanup.
- **Thumbnail normalization:** `scripts/thumbnails.mjs` deliberately composites at 1600 x 2000 before resizing to 120 x 150. These intermediate dimensions are not card/export dimensions. Changing the pipeline requires separate asset-quality comparison; it was retained.
- **Staging prerender warning:** the staging build warned that generated `dist/server/.prerender/wrangler.json` has no `staging` environment. The build completed and the main generated Worker name/limiter checks passed. Investigating adapter-generated prerender configuration is deferred; no generated config or dependency was patched.
- **Historical plans/research:** retained as context, not treated as the source of current behavior. No document or test was deleted just because its name looked diagnostic or historical.

## Verification limits

No publishing, OAuth login, remote-secret writes or real provider posts were executed. Deployment command order was checked against scripts/configuration and environment builds, not by publishing. Provider tests mock outbound services; passing them does not verify live credentials or provider approvals. Mermaid rendering was verified locally in Chromium, not in GitHub's Markdown renderer. Local browser coverage is Chromium plus Pixel 7 emulation, not independent Safari/Firefox engines.
