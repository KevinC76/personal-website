# Project index

Where everything is. Read this first, open only the files you need, and update it whenever a file or folder is added, moved, renamed or deleted.

## Find it by task

- **Change text, projects or images on the live site:** not in the code. Use `/admin` (draft, preview, publish). How it works: `README.md`, section "Mengelola konten".
- **Add a field to the content:** `src/lib/content/schema.ts` (rules), `src/lib/content/seed.json` (default), then `npm run seed:generate`. Show it in `src/components/public/Portfolio.tsx`. Deploy before saving content that uses it.
- **Page layout and sections:** `src/components/public/Portfolio.tsx`
- **Colours, paper look, CSS animation:** `src/app/paper.css` (theme), `src/app/globals.css` (base and admin), `DESIGN.md` (rules)
- **Opening animation:** `PaperIntro.ts` (3D scene and timing), `PaperTear.ts` (torn shapes), `PagePrint.ts` (what is printed on the paper), `Motion.tsx` (when it plays, skip, fallback), `paper-pull-back` and `paper-shard-land` in `paper.css` (version without WebGL)
- **Page-turn animation:** `Motion.tsx` and `newspaper-turn-*` in `paper.css`
- **Ink change while scrolling:** `PaperSheets.ts` (when it plays, finishing, links and focus), `PaperInk.ts` (how the ink looks), `.sheet-*` and `.ink-layer` in `paper.css` (how pages hold still; `--sheet-turn` is the scroll distance), `Sheet` in `Portfolio.tsx` (what is one page)
- **Contact form or email:** `ContactForm.tsx`, `src/lib/letter.ts` (Web3Forms or own mailer), `src/app/api/contact/route.ts`, `src/lib/contact*.ts`
- **Login or admin access:** `src/proxy.ts`, `src/lib/supabase/admin.ts`, `src/lib/admin-path.ts`, `src/lib/auth-cookies.ts`
- **Images missing on the live site:** uploaded images live in Supabase Storage. Check that the Supabase project is not paused before looking at the code.
- **Database, security rules:** `supabase/migrations/`
- **Analytics (PostHog):** `src/instrumentation-client.ts` (browser), `src/lib/posthog-server.ts` (server), `src/lib/posthog-logs.ts` (server logs), `/ingest` proxy in `next.config.ts`, with cookies removed in `src/proxy.ts`. Error reports: `src/instrumentation.ts` (server), `global-error.tsx` and the `error.tsx` pages (browser)
- **Setup, deploy, recovery:** `README.md`

## Root

- `README.md`: setup, Supabase, Vercel, content workflow, tests, recovery (Indonesian)
- `CLAUDE.md`, `AGENTS.md`: instructions for coding agents
- `DESIGN.md`: design system, "The Digital Broadsheet"
- `index.md`: this file
- `package.json`, `package-lock.json`: scripts and dependencies
- `next.config.ts`: allowed image hosts, security headers, content security policy, PostHog proxy
- `posthog.json`: which PostHog project this folder sends to
- `playwright.config.ts`: browser tests, desktop and mobile
- `eslint.config.mjs`, `tsconfig.json`, `postcss.config.mjs`, `tailwind.config.ts`: tool settings
- `.env.example`: environment variables to fill in. The real values are in `.env.local`, which is never committed.
- `.gitignore`, `.vercelignore`: files kept out of Git and out of deploys

## `.github/workflows/`

- `ci.yml`: lint, types, tests, build and browser tests on every pull request
- `deploy-pages.yml`: manual redirect from the old GitHub Pages address

## `src/app/`: routes and styles

- `layout.tsx`: root HTML and fonts
- `global-error.tsx`: error page for failures in the root layout
- `globals.css`, `paper.css`: base styles; newspaper theme and animation
- `(public)/page.tsx`, `(public)/about/page.tsx`, `(public)/projects/page.tsx`: the three public pages
- `(public)/layout.tsx`, `template.tsx`, `error.tsx`: motion wrapper, page entrance, error page
- `admin/login/page.tsx`: Google sign-in
- `admin/(protected)/page.tsx`: the editor page
- `admin/(protected)/preview/page.tsx`: private preview of the saved draft
- `admin/(protected)/layout.tsx`: admin check for the pages inside
- `admin/actions.ts`: sign in and out, save draft, publish, upload and delete images
- `admin/layout.tsx`, `admin/error.tsx`: admin shell and error page
- `api/contact/route.ts`: receives the contact form and sends the email
- `auth/callback/route.ts`: finishes Google sign-in
- `opengraph-image.tsx`, `robots.ts`, `sitemap.ts`, `favicon.ico`: sharing image, search engines, icon
- `fonts/`: Newsreader and Work Sans, with their licences

## `src/components/`

- `public/Portfolio.tsx`: every public section, including project stories and repository links
- `public/Motion.tsx`: intro and page-turn controller, `PaperLink`, arrow
- `public/PaperIntro.ts`: 3D opening. Torn pieces land on the headline while the camera zooms out.
- `public/PagePrint.ts`: prints the visible page, or one page at any scroll position, for the opening and the ink
- `public/PaperTear.ts`: the nine torn shapes, shared by the 3D and CSS versions
- `public/PaperMagic.ts`: gold dust on links, buttons and photos
- `public/PaperScroll.ts`: ink reveal and photo drift while scrolling
- `public/PaperSheets.ts`: each section is one page; its ink leaves and the next page's ink gathers while scrolling
- `public/PaperInk.ts`: the WebGL drawing of that ink, loaded after the page
- `public/EditorialImage.tsx`: image with a text fallback when it fails to load
- `public/ContactForm.tsx`: letter form and its send animation
- `public/TrackedLink.tsx`: outbound link that records a PostHog event (CV, project and social links)
- `admin/Editor.tsx`: the whole CMS editor, and `IdentifyAdmin` (tells PostHog which admin is signed in)

## `src/lib/`

- `config.ts`: owner email, bucket names, site URL, Supabase settings
- `posthog-server.ts`: PostHog client for server code
- `posthog-logs.ts`: sends chosen server log lines to PostHog Logs
- `content/schema.ts`: shape and validation of all content
- `content/seed.json`, `content/defaults.ts`: starting content, also used for demo and tests
- `content/public.ts`: loads published content, cached for one hour
- `content/private.ts`: loads the draft, admin only
- `content/metadata.ts`: SEO metadata and structured data
- `media.ts`: checks uploads and converts them to WebP
- `letter.ts`: sends the contact form, to Web3Forms or to `/api/contact`
- `contact.ts`, `contact-rules.ts`, `contact-limit.ts`: form validation, rate rules, database limiter
- `admin-path.ts`: which paths need an admin
- `auth-cookies.ts`: caps the lifetime of sign-in cookies
- `supabase/server.ts`, `browser.ts`, `admin.ts`: Supabase clients and the admin check

`src/proxy.ts` refreshes sessions, guards `/admin` and `/auth`, and keeps cookies out of `/ingest`. `src/instrumentation-client.ts` starts PostHog in the browser and keeps session recording off on `/admin`. `src/instrumentation.ts` reports server errors to PostHog.

## `supabase/`

- `migrations/202611090001_portfolio.sql`: tables, access rules, draft, publish and media functions
- `migrations/202611090002_revision_conflicts.sql`: edit conflicts return 409
- `migrations/202612090001_contact_rate_limit.sql`: contact form rate limit
- `seed.sql`: generated from `seed.json`. Do not edit by hand. It never overwrites existing content.
- `bootstrap-admin.sql`: makes the owner's Google account the admin

## `public/`

- `hero-optimized.jpg`: default portrait. The live portrait is in Supabase Storage.
- `project/Project1-optimized.jpg`, `project/hexframe.webp`, `project/mypal.webp`, `project/multi-links.webp`: project images
- `hero.jpeg`, `project/Project1.png`: large originals, not deployed
- `file.svg`, `globe.svg`, `next.svg`, `vercel.svg`, `window.svg`: Next.js starter icons
- `.nojekyll`: for GitHub Pages

## `scripts/`

- `generate-seed.mjs`: builds `supabase/seed.sql` (`npm run seed:generate`)
- `measure-motion.mjs`: loading and idle cost of the animation
- `measure-paper-frames.mjs`: frame rate of the intro and page turn
- `build-pages-redirect.mjs`: pages for the old GitHub Pages address

## `tests/`

- `content.test.ts`: content rules, repository links, images, torn shapes
- `database.test.ts`: database access rules, publishing, media, rate limit
- `security.test.ts`: admin paths, client IP, contact limits, cookies
- `letter.test.ts`: where the contact form is sent, and its error messages
- `e2e/public.spec.ts`: public pages, projects, metadata, locked admin
- `e2e/motion.spec.ts`: intro and page turns
- `e2e/sheets.spec.ts`: ink change while scrolling, keyboard focus, direct links, fallbacks
- `e2e/correspondence.spec.ts`: contact form and gold dust
- `e2e/actions.spec.ts`, `e2e/security.spec.ts`: anonymous access and security headers

## `docs/`

- `VALIDATION.md`: test results and performance history, newest first
- `security/artex-2026-12-09.md`: security findings and their fixes
- `performance.json`, `motion-performance.json`, `tactile-performance.json`, `paper-continuity-frames.json`: raw measurements

## Generated, not in Git

`.next/`, `out/`, `node_modules/`, `test-results/`, `artifacts/` (screenshots and recordings). Skip these when searching.

## Next to this repo

The parent folder also holds `hexframe/` (its own repo), `legacy-redirect/` (redirect for the old site) and `backups/` (saved copies of the live content).
