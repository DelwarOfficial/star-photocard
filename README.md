# Star News Photocard Generator

Create editable Star News article and custom cards, preview the final layout, and export a 1080 x 1350 PNG in the browser.

## Features

- Seven portrait templates: five article layouts and two custom layouts, each with normal and advertisement artwork.
- Article headline, category and approved photo imported from Star News. Text and photos remain editable; edits cancel pending imports.
- Today's date in Asia/Dhaka, auto-filled after hydration using Bengali month names and numerals, without a leading zero. The card date is editable and does not adopt the article's publication date.
- Self-hosted StarNews SemiBold 600 for editable card text. Headline sizes range from 30 to 120px, defaulting to 75px. Paired `*asterisks*` mark emphasis; automatic highlighting applies when no pair is supplied, using the template's highlight color.
- One fitting policy for every normal/ad card: use its measured vertical band before shrinking, preserve horizontal bounds, and block unresolved overflow.
- Cropped (`cover`) photos by default, bounded pan/zoom, and **Show whole photo (no crop)** for contained, letterboxed images. Whole-photo mode ignores zoom and keeps the entire photo visible.
- Category presets/custom text and optional photo credits. Manual category overrides survive imports; the article category can be restored.
- PNG Download, Copy and Share use a frozen copy of the actual preview card DOM. Fonts, wrapping, image positions and layer stacking follow the preview; editor zoom, animation and focus outlines are excluded.
- Optional ad creative in a 1080 x 165 strip. Keyboard shortcuts start enabled and can be disabled with the checkbox.

The stack is Astro SSR on Cloudflare Workers, a React editor island, TypeScript, html2canvas, Wrangler, Vitest/Miniflare and Playwright. Assets are self-hosted; this is a Workers application, not Cloudflare Pages.

## Quickstart

Requires Git, Node.js **22.12.0+** and npm **9.6.5+**. Local development does not require a Cloudflare account. On Windows PowerShell, use `npm.cmd` and `npx.cmd` if execution policy blocks the corresponding commands.

```sh
git clone https://github.com/DelwarOfficial/star-photocard.git
cd star-photocard
npm ci
```

Create the local signing secret below **only for initial setup**: this command overwrites `.dev.vars`. The file is ignored by Git; [`.dev.vars.example`](.dev.vars.example) documents the required variable.

```sh
node -e "require('node:fs').writeFileSync('.dev.vars', 'IMAGE_TOKEN_SECRET=' + require('node:crypto').randomBytes(32).toString('hex') + '\n')"
npm run dev
```

Open **http://localhost:4321**, or the address printed by Astro.

1. Select an article template, paste an HTTPS Star News article URL and click **Generate**.
2. Edit the headline, date and category; optionally upload a replacement photo. Use **Fit headline** when export is blocked by overflow.
3. Click **Download PNG**. The result is **1080 x 1350**, the same 4:5 dimensions used by layout and artwork.

For an offline creation flow, select **Just In**, upload a photo and enter a headline; or select **Breaking News** and enter a headline. Custom cards bypass article extraction. Clipboard copy requires a supported browser and secure context. An optional ad upload enables ad mode; switch it off to return to normal artwork.

## Commands

Run from the repository root. Publishing commands change remote Workers; the other commands run locally.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Astro development server, normally port 4321 |
| `npm run check` | Astro/TypeScript diagnostics |
| `npm test` | Vitest unit and Workers integration tests |
| `npm run test:watch` | Vitest watch mode |
| `npm run lint` | ESLint; warnings fail the command |
| `npm run build` | Astro check, then default-environment build |
| `npm run preview` | Build, then local Wrangler server, normally port 8787 |
| `npm run test:e2e` | Playwright; build and start a local Worker on port 8788 |
| `npm run cf-typegen` | Regenerate Worker binding/runtime types |
| `npm run build:staging` | Select staging before build and validate generated configuration |
| `npm run build:production` | Select production before build and validate generated configuration |
| `npm run deploy:staging` | Build, validate and publish staging |
| `npm run deploy:production` | Build, validate and publish production |
| `npm run deploy` | Build and publish the default Worker; use named scripts for staging/production |

## Templates and rendering rules

The source of truth is [`src/config/templates.ts`](src/config/templates.ts). Layout, artwork and PNG export are all **1080 x 1350**, at scale 1. All seven cards have a QR location; visibility is user-controlled.

| Template ID / label | Mode | Photo | Editable category pill | QR | Meta rows |
| --- | --- | --- | --- | --- | --- |
| `common-card` / Photo on top | Article | Upper window | Yes | Yes | 3 |
| `common-card-without-details` / Photo on top (no category) | Article | Upper window | No | Yes | 2 |
| `common-card-bottom` / Photo at bottom | Article | Lower window | Yes | Yes | 3 |
| `special-card-top` / Full photo, headline on top | Article | Full card | No | Yes | 3 |
| `special-card-bottom` / Full photo, headline at bottom | Article | Full card | No | Yes | 3 |
| `just-in` / Just In | Custom | Upload required | No; label is baked in | Yes | 2 |
| `breaking-news` / Breaking News | Custom | None | No; lettering is baked in | Yes | 2 |

Three-row meta stacks contain the site address, editable date and baked comment-link label; two-row stacks contain the site address and date. Ad mode selects a separate artwork, adjusts the registry's photo/text/footer geometry, and reserves rows 1185-1349 for an uploaded creative. The creative is contained and centered over a dark matte. Ad mode does not change PNG dimensions.

Article QR codes use the canonical article URL's short section/numeric-ID route where recognized: `https://starnews.com.bd/country/25819/long-slug.html` becomes `https://starnews.com.bd/country/25819`. Other routes retain their full URL except the fragment. Before an import, and on custom cards, the target is `https://starnews.com.bd`.

Category extraction tries `article:section`, JSON-LD `articleSection`, then a validated menu/section anchor. Only the two layouts with an editable pill display it. Categories and photo credits are capped at 40 Unicode code points.

An approved article photo is downloaded to a browser Blob URL and reused for export; a local upload replaces it. No approved photo, rejected candidates or missing signing configuration produce the bundled [demo photo](public/photos/Star-news-file-image.webp). A subsequent download/decode failure keeps the new article text/category/QR, leaves the photo missing and blocks photo-card export until an image is supplied. Just In always requires a local upload. Photos and ad uploads accept JPEG, PNG, WebP or GIF up to 8 MiB; PNG output is static.

[`global.css`](src/styles/global.css) registers `StarBangla` and `StarEnglish` with `StarNews-SemiBold-V1.5` (600), `StarNews-Bold-V1.5` (700) and `StarNews-Black-V1.5` (900). Each has `.woff2` and `.woff` assets in `public/fonts/`; editable card text uses 600. Editor controls use system fonts. The favicon is [`public/photos/favicon.png`](public/photos/favicon.png).

## Workflow

### Architecture

The editor owns card state and the live preview. The Worker imports approved content; export stays in the browser. Optional sharing uploads the same PNG only after the user chooses a destination and submits it.

```mermaid
flowchart TB
    U[User] --> P[Astro page and document shell]
    P --> E[React editor island]
    Assets[Self-hosted artwork, fonts and demo photo] --> P
    E -->|Validated URL request| A[Article API]
    A --> AL[Article rate limiter]
    AL --> AP[Body cap and server URL validation]
    AP --> AC[Metadata cache lookup]
    AC -->|Miss: bounded HTML fetch| N[Allowed Star News source]
    N -->|HTML| X[Metadata extraction]
    X --> V[Image candidate validation and HMAC signing]
    V -->|Store metadata| AC
    V --> M[Metadata response with optional signed image link]
    AC -->|Hit| M
    M --> E
    E -->|Signed image request| I[Image API]
    I --> IL[Image rate limiter]
    IL --> IV[Token and URL verification]
    IV --> IC[Image cache lookup]
    IC -->|Miss: bounded image fetch| N
    N -->|Image bytes| BV[Size, MIME and signature validation]
    BV -->|Store bytes| IC
    BV --> B[Browser Blob URL]
    IC -->|Hit: validated bytes| B
    B --> E
    Upload[Local photo and optional ad creative] --> E
    T[Template registry and normal/ad geometry] --> C[Card state]
    E --> C
    C --> Preview[Live preview]
    Preview --> F[Frozen preview DOM snapshot]
    F --> Ready[Asset and font readiness, bounds checks]
    Ready --> H[html2canvas]
    H --> PNG[PNG Blob]
    PNG --> D[Download]
    PNG --> Copy[Clipboard copy]
    PNG --> S[Optional Share panel]
    S --> SA[Sharing API: feature, origin and session checks]
    SA --> SL[Sharing action limiter: ARTICLE_RATE_LIMITER]
    SL <--> KV[Encrypted OAuth sessions in SHARE_SESSIONS]
    SL --> Provider[Configured Facebook or pilot YouTube provider]
    S --> Manual[YouTube manual PNG and caption handoff]
```

Article and image caches are separate Workers Cache API stores. Their lookups follow request limiting and relevant validation. Sharing reuses `ARTICLE_RATE_LIMITER` with distinct provider/action keys; it does not pass through article extraction. Static assets are served through the Worker's `ASSETS` binding. Security middleware applies response headers.

### Article or custom card to PNG

The sequence includes successful imports and recoverable missing-photo paths. Export is blocked when content cannot safely render; no renderer substitutes another photo for a failed approved image.

```mermaid
sequenceDiagram
    actor U as User
    participant E as React editor and card state
    participant A as Article API
    participant N as Allowed Star News source
    participant I as Signed image API
    participant P as Live preview
    participant R as Preview-based PNG renderer
    participant S as Optional sharing API
    participant O as Configured provider

    U->>E: Choose template
    alt Custom card
        U->>E: Enter headline, upload required Just In photo
        E->>E: Bypass article extraction
    else Article card
        U->>E: Submit article URL
        E->>E: Validate URL and start cancellable request
        E->>A: POST URL as JSON
        A->>A: Rate limit, cap JSON body, validate URL
        alt Invalid or limited request
            A-->>E: Structured error, retain current card
        else Allowed request
            A->>A: Check metadata cache
            opt Cache miss
                A->>N: Bounded HTML fetch, revalidate redirects
                N-->>A: HTML
                A->>A: Extract headline, category, canonical URL and image candidates
                A->>N: Probe candidate headers and image signatures within budget
                N-->>A: Candidate result
                A->>A: Sign approved image if configured, cache metadata
            end
            A-->>E: Metadata and optional signed image link
            alt Approved photo available
                E->>I: GET signed image reference
                I->>I: Rate limit, verify token and URL, check image cache
                opt Image cache miss
                    I->>N: Bounded image fetch, revalidate redirects
                    N-->>I: Image bytes
                    I->>I: Validate size, MIME and signature, cache bytes
                end
                alt Image download and decoding succeed
                    I-->>E: Validated image bytes
                    E->>E: Decode and retain browser Blob URL
                else Image request or decoding fails
                    E->>E: Keep new article details, mark photo missing, warn
                end
            else No approved image or signing unavailable
                E->>E: Use bundled demo photo
            end
        end
    end
    E->>P: Render editable state with registry geometry
    opt Ad creative supplied and ad mode enabled
        U->>E: Upload creative
        E->>P: Resolve ad artwork, adjusted geometry and creative layer
    end
    U->>E: Edit text, image, crop, date, QR or category, fit headline
    E->>P: Use available safe height before shrinking
    U->>E: Download, Copy or Share
    alt Headline oversized or required photo missing
        E-->>U: Block export and show corrective feedback
    else Card ready
        E->>P: Clone current card DOM
        P-->>E: Frozen card layout and layer stack
        E->>R: Frozen DOM and card state
        R->>R: Wait for assets/fonts, remove editor scale/animation, recheck bounds
        R->>R: Render validated snapshot with html2canvas
        alt Asset, bounds or rendering failure
            R-->>E: Explicit rendering error
            E-->>U: Corrective feedback, no PNG delivery
        else PNG ready
            R-->>E: Native-size PNG Blob
            alt Download or Copy requested
                E-->>U: Download PNG or copy to supported clipboard
            else Share requested
                alt YouTube manual handoff
                    E-->>U: Download PNG, copy caption and open YouTube
                else Provider sharing configured and connected
                    E->>S: PNG, destination and optional caption
                    S->>S: Check feature, origin, rate limit, encrypted session and PNG
                    S->>O: Recheck publishing access and submit
                    O-->>S: Publish result
                    S-->>E: Result or actionable error
                end
            end
        end
    end
```

Download, Copy and Share call the same renderer. Its frozen preview DOM preserves wrapping, crop, fonts, QR and ad stacking. Each template/ad variant retains measured bounds; a shared fitting policy does not mean identical vertical coordinates for different artwork.

## Configuration

[`wrangler.jsonc`](wrangler.jsonc) defines runtime bindings, feature flags and non-secret values. Local secrets belong in `.dev.vars`; deployed secrets must be set separately for each environment. Do not commit credentials.

| Variable | Current requirement/default |
| --- | --- |
| `IMAGE_TOKEN_SECRET` | Random secret of at least 32 characters; missing/short values disable article-image signing |
| `ARTICLE_CACHE_TTL_SECONDS` | `300`; positive integer up to 86400, capped at the 600-second image-token lifetime |
| `IMAGE_CACHE_TTL_SECONDS` | `900`; positive integer up to 86400 |
| `SITE_PASSWORD` | Optional secret. When set, the editor and its APIs ask for this one shared password (HTTP Basic auth, any user name). Unset means open. Provider callbacks and static files such as `/data-deletion/` stay public. Currently unset (off) in staging and production; turn it back on with `npx wrangler secret put SITE_PASSWORD --name starphotocard` |
| `SHARE_FACEBOOK` | String `true` enables Facebook routes/UI; currently false by default, true in staging/production |
| `SHARE_FACEBOOK_PREVIEW` | String `true` exposes Facebook setup UI even when publishing is disabled; enabled in production |
| `SHARE_YOUTUBE` | String `true` exposes YouTube UI; currently false by default, true in staging/production |
| `SHARE_YOUTUBE_PILOT` | Gates the YouTube OAuth/publishing route; currently false in every environment, so the UI provides manual handoff |
| `SHARE_SESSION_KEY` | Separate 32-512-character secret for encrypted provider sessions |
| `FB_APP_ID`, `FB_APP_SECRET` | Facebook application credentials; secret must be 16-512 characters |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google OAuth credentials for pilot sharing; secret must be 16-512 characters |
| `FB_REDIRECT_URI`, `GOOGLE_REDIRECT_URI` | Must exactly match this editor origin plus `/api/facebook/callback` or `/api/youtube/callback`; production requires HTTPS |
| `CLOUDFLARE_ENV` | Build-time selection: unset for default, or `staging` / `production`; named scripts set it automatically |
| `PLAYWRIGHT_BASE_URL` | Optional existing browser-test server; unset lets Playwright build/start its own Worker |

Invalid cache TTLs fall back to the code defaults. Image tokens expire after 600 seconds with a 30-second verification allowance. Default local callback values use `http://127.0.0.1:8788`; for local OAuth on another port, configure and register the exact callback on that origin. Both named environments currently have an empty Google callback; enabling the pilot alone is insufficient.

| Binding | Purpose |
| --- | --- |
| `ASSETS` | Worker static assets; the Astro-generated build config resolves the output directory |
| `ARTICLE_RATE_LIMITER` | 10 requests per 60 seconds per article client key; also used for distinct sharing action keys |
| `IMAGE_RATE_LIMITER` | 60 requests per 60 seconds per image client key |
| `SHARE_SESSIONS` | Separate KV namespace per named environment; encrypted provider sessions. Not bound in the default environment |

| Environment | Worker name | Article / image limiter namespaces |
| --- | --- | --- |
| Default | `star-news-photocard` | `1001` / `2001` |
| Staging | `star-news-photocard-staging` | `1002` / `2002` |
| Production | `starphotocard` | `1003` / `2003` |

Sharing also requires provider credentials, approved permissions and a matching registered callback. Facebook publishes to Pages; YouTube direct publishing is an optional pilot path. Provider onboarding notes and source links are in [share-providers.md](docs/research/share-providers.md). The code's feature flags do not establish that a live provider account is configured or approved. Sharing accepts a native-size PNG up to 4 MiB and a caption up to 1500 characters; disconnect deletes the application's stored connection.

## Deployment

Use a Cloudflare account with access to the intended Workers. Authenticate, build staging, set its image secret, then publish:

```sh
npx wrangler login
npm run build:staging
npx wrangler secret put IMAGE_TOKEN_SECRET --env staging
npm run deploy:staging
```

Verify article import, image delivery, editing and PNG output on staging. Configure provider secrets and callbacks separately if sharing is required. After validation, use a different production image secret:

```sh
npm run build:production
npx wrangler secret put IMAGE_TOKEN_SECRET --env production
npm run deploy:production
```

The named deploy scripts rebuild before publishing. [`scripts/environment.mjs`](scripts/environment.mjs) sets `CLOUDFLARE_ENV` **before** Astro check/build, then validates `dist/server/wrangler.json` against the expected Worker name and both named limiter namespaces. Never reuse a default build by selecting staging only at publish time. These checks do not validate provider secrets or approvals.

Configuration uses compatibility date `2026-09-04`, `nodejs_compat` and observability with query-string redaction. Astro-managed sessions and image transforms are disabled; sharing uses its explicit KV binding. Regenerate binding types with `npm run cf-typegen` after changing Wrangler bindings. An external Workers Builds setup can target a different Worker; confirm that target before changing remote secrets. CI validates changes and does not deploy them.

## Testing

```sh
npm run check
npm test
npm run lint
npm run build
npx playwright install --with-deps chromium
npm run test:e2e
```

Vitest covers domain logic and provider/security behavior, plus actual route handlers and Workers Cache API in Miniflare with mocked outbound traffic. Playwright runs desktop Chromium and Pixel 7 emulation against `127.0.0.1:8788`. It covers template/ad layouts, shared fitting, preview/export layer parity, uploads/crop, QR targets, cancellation, hydration, favicon and sharing flows.

Most browser routes/providers are mocked. `tests/e2e/live-article.spec.ts` uses a real Star News article and skips with a reason when upstream is unreachable. `tests/e2e/hydration.spec.ts` is a regression test, not a temporary diagnostic. A desktop-only sharing-layout test is intentionally skipped in mobile emulation. Passing mocked tests does not verify real provider publishing or production credentials.

CI runs checks, lint, Vitest and build, then Playwright with generated throwaway signing/session secrets on pushes to `main` and pull requests. Failure reports are in `playwright-report/` and `test-results/`; CI uploads the HTML report. These generated directories are ignored by Git.

## Project structure

```text
src/components/editor/  React editor, controls, template picker and Share panel
src/config/             Central template/ad registry and fitting bands
src/layouts/            Astro document shell and favicon
src/pages/              Entry, data-deletion page and article/image/provider API routes
src/lib/article/        URL policy and inert metadata extraction
src/lib/card/           State, geometry/styles, fitting bounds and preview-based PNG renderer
src/lib/security/       Bounded fetch, image signing, caches, request limits and environment helper
src/lib/share/          Sharing availability, encrypted sessions and provider integrations
src/lib/text/           Dhaka date formatting
src/lib/i18n/           Editor and API copy
src/styles/             Local fonts, tokens and responsive layout
public/templates/       Normal/ad artwork and picker thumbnails
public/fonts/           StarNews WOFF2/WOFF faces
public/photos/          Demo photo and favicon
scripts/                Environment validation and thumbnail generation
tests/                 Unit, Miniflare integration and Playwright regressions
```

## Security notes

- Search indexing is disabled with `noindex, nofollow, noimageindex` metadata and `X-Robots-Tag` response headers, including static assets via `public/_headers`. `public/robots.txt` permits crawling so compliant search engines can read those directives. This is an indexing policy, separate from the optional site password.
- Article/image requests permit only HTTPS on `starnews.com.bd` and `www.starnews.com.bd`, without credentials and on port 443. Every redirect is revalidated; at most three are followed. There is no portable connected-IP/DNS-pinning guarantee in Workers.
- Article JSON is streamed with an 8 KiB cap; limiting precedes parsing. HTML reads are capped at 2 MiB; a truncated response is accepted only after a complete `head`. HTML has a 15-second overall deadline and a 10-second per-hop timeout. Photo discovery probes at most four candidates within a shared 10-second budget and 5-second per-hop timeouts.
- Image delivery independently validates HMAC-SHA-256 tokens, URL policy, MIME/signatures and an 8 MiB streamed limit, using a 10-second per-hop timeout. Cached images are reached only after token/URL verification. Hashed cache keys preserve URL path/query case.
- Limiter denial returns 429; missing/failing limiter bindings return 503. Rate limiting is abuse protection, not exact accounting. The same validation applies on cache hits where relevant.
- Middleware sets CSP, `nosniff`, same-origin framing, no-referrer and restrictive permissions. CSP permits inline scripts/styles for Astro hydration and the editor; it is not nonce-only.
- Local uploads stay in the browser unless the user explicitly submits the exported PNG to sharing. Provider sessions are AES-GCM encrypted in KV. Sharing checks origin, OAuth state/session, upload type/dimensions/size and publishing access. Ambiguous publish errors ask users to inspect the destination before retrying.

## Troubleshooting

| Symptom | Check / action |
| --- | --- |
| Demo photo or signing warning | Set a valid `IMAGE_TOKEN_SECRET` in the correct environment and restart local dev. Cached metadata can retain a fallback until TTL expiry. |
| Article details load but photo is empty | Download/decode of an approved photo failed. Generate again or upload a supported photo; export stays blocked until resolved. |
| Category absent | Choose a preset/custom category on Photo on top or Photo at bottom. Other layouts do not render an editable category pill. |
| Export disabled | Enter a headline, finish generation, supply the required photo and use Fit headline or edit/reposition overflowing text. |
| Copy blocked | Use Download PNG; clipboard copy requires supported APIs, a secure context and permission. |
| API returns 429 / 503 | Wait for the rate window / check the selected environment's limiter bindings and Worker logs. |
| URL rejected | Use an absolute HTTPS URL on an allowed host, with no credentials or non-default port. Redirects must obey the same rules. |
| Ad toggle asks for a file | Expected: choose a supported creative before ad mode can turn on. |
| Share connection unavailable | Check feature flags, provider secrets, `SHARE_SESSION_KEY`, KV binding, permissions and exact callback origin. The YouTube pilot is off by default. |
| PNG too large to share | Sharing caps PNG uploads at 4 MiB; try a simpler photo or use Download for manual posting. |
| Playwright cannot start | Run `npm run build` to expose errors, check port 8788, install Chromium and create `.dev.vars`. |
| Wrong deployment target | Use named build/deploy scripts and inspect their validation output; confirm any external Workers Builds target separately. |
| Windows `npm ci` reports EBUSY | Stop workspace dev servers holding dependencies open, install, then restart them. |

## License and contributing

No project-level license file is included; `package.json` marks the project private. That does not grant redistribution rights for the code, branding, fonts or artwork.

Keep geometry in the registry, preserve the common fitting policy and preview-DOM export contract, and add regression coverage for behavioral changes. Run the checks above, keep secrets/generated output out of commits, and describe validation in pull requests. Built by [Delwar Hossain](https://delwarhossain.net).
