# Changelog

All notable changes to TL-Finance are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project aims to
adhere to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

The detailed historical log for v0.1–v0.8 lives in
[`docs/release/CHANGELOG.md`](docs/release/CHANGELOG.md).

## [Unreleased]

## [0.9.6] - 2026-12-06 — "Security hardening, dependency refresh & household invitations"

Redeploy note: this release adds required configuration. A production start
now refuses to boot until `TOTP_ENCRYPTION_KEY`, `AUDIT_IP_HASH_SECRET` and
`INSTANCE_ADMIN_EMAIL` are set to real values (no template placeholders, at
least 32 characters for secrets, no value reused between secrets), and
`PLATFORM_BACKUP_ENCRYPTION_KEY` is set whenever S3 backups are configured.
Set `TRUSTED_PROXY_HOPS` to the number of reverse proxies in front of the app
(default 1, `0` for none). Platform backups written by earlier releases cannot
be restored by this one.

### Security

- **Startup configuration check.** `src/instrumentation.ts` validates the
  runtime configuration in production and exits with a list of problems rather
  than running with missing, short, placeholder or reused secrets
  (`src/lib/security/secrets.ts`). `TL_FINANCE_ALLOW_INSECURE_SECRETS=true`
  exists for local development only. Secrets no longer fall back to another
  secret or to a built-in default; recovery codes are keyed from
  `TOTP_ENCRYPTION_KEY`.
- **Instance administrator.** In production only the account matching
  `INSTANCE_ADMIN_EMAIL` becomes administrator; the "first user wins" rule now
  applies outside production only. Destructive administrator actions (database
  reset, user and role changes, password and two-factor resets, platform
  backup, household membership, tier changes) require a sign-in within the last
  15 minutes.
- **Household membership by invitation.** Adding a member no longer attaches an
  existing account to a household directly. It creates a `HouseholdInvitation`
  that the invited person, with a verified email, accepts or declines from
  Settings or onboarding. Only the owner can invite an administrator.
  Invitations expire, can be revoked, and are rate-limited and audited.
- **Client address behind proxies.** The client IP used for rate limiting and
  audit hashing is taken from `X-Forwarded-For` counting `TRUSTED_PROXY_HOPS`
  entries from the right, so a client-supplied header can no longer pick its
  own rate-limit bucket.
- **Sign-in and lockout.** Failed attempts are counted atomically in the
  database and decay after 24 hours; an attacker can no longer lock a victim
  out of a device the victim has already used; unknown and known accounts do
  the same password work; passwords are capped at bcrypt's 72 bytes instead of
  being silently truncated.
- **Two-factor.** TOTP challenges, time steps and recovery codes are claimed
  atomically (no replay under concurrency), enrolment requires the current
  password, enrol/activate/disable are rate-limited and audited, stored secrets
  are bound to their user, and changing two-factor state revokes other
  sessions.
- **Email flows.** Password-reset and verification tokens are claimed
  atomically. Request endpoints answer identically and immediately whether or
  not the address exists (mail is sent after the response), signup with
  verification enabled returns the same response for new and existing
  addresses, and each address has its own request budget.
- **Request limits.** JSON bodies are capped (256 KB by default, larger only
  where an upload needs it) and rejected with 413. Statement imports are
  bounded in file size, row count, PDF pages and text length, the PDF parsers'
  regular expressions are bounded, and import endpoints are rate-limited.
  Household and user import payloads have array limits.
- **CSRF.** Six `DELETE` handlers that relied on the cookie's `SameSite`
  attribute alone now check the request origin, and
  `scripts/check-api-security.mjs` verifies every unsafe handler individually
  instead of once per file.
- **Content Security Policy.** Scripts are allowed by per-request nonce with
  `'strict-dynamic'` (`src/proxy.ts`) instead of `'unsafe-inline'`. API
  responses carry `default-src 'none'` and `Cache-Control: no-store`.
- **Platform backups are encrypted before upload.** Snapshots are compressed
  and sealed with AES-256-GCM under `PLATFORM_BACKUP_ENCRYPTION_KEY`
  (`.json.enc`), and now include two-factor state, recovery codes, known
  devices, invitations and all Optimize tables, so a restore no longer
  silently drops them. The restore script decrypts, validates and restores
  every table.
- **Smaller items.** `/api/health` no longer reports the version; audit CSV
  export neutralises spreadsheet formulas; member updates are scoped to the
  household in the write itself; database reset also clears Optimize data,
  invitations and pending two-factor challenges.

### Added

- **De-risk glide path on wealth plans (#70).** Saved plans and ad-hoc
  projection and drawdown requests accept an optional schedule that lowers the
  real return assumption from a start age and rate to an end age and rate,
  linearly or in steps. Drawdown switches to month-by-month simulation while a
  schedule is active so fixed-horizon and fixed-expense results stay
  consistent with it.

### Changed

- **Dependencies brought current.** Next.js 16.5, React 19.3, Prisma 7.10,
  Zod 4.6, Vitest 5.1, nodemailer 10.6, Tailwind 4.3 and the rest of the tree;
  Node 26.14.0 and npm 12.2.3 in the image and CI; PostgreSQL 16.16. TypeScript
  stays on 6.0 and ESLint on 9 because `eslint-config-next` does not yet accept
  the next majors, and Prisma stays on the stable 7 line (8 is a release
  candidate). `npm audit` reports no known vulnerabilities, and the
  `.trivyignore` exception for CVE-2026-12151 is removed because the base image
  now ships the fix. This replaces the open Dependabot pull requests.
- **CI.** Workflow expressions are passed to scripts through `env` rather than
  interpolated into shell.

- **Sprint 1: paid plans off the surface, real-terms toggle.**
  Every household is now served the Optimize tier regardless of its stored
  entitlement (`resolveEffectiveTier` in `capabilities.ts`, the single call
  site is `requireAuthenticatedContext`): no more locked Analyze/Optimize
  pages, no upgrade badges, no admin tier-assignment form. The
  `TierEntitlement` model, the entitlement lookup, `hasCapability`, and the
  `/api/admin/tiers` API are unchanged, so restoring tiering later is a
  one-line revert. `LockedTierPage` and the `TierAssignForm` UI component are
  removed as dead code.
  Pillar 3a and retirement-readiness gain an optional `assumedInflationRate`
  input (a new shared `real-terms.ts` deflator: `real = nominal /
  (1+rate)^years`); when given, each additionally reports its projected
  figures in today's purchasing power alongside the unchanged nominal ones.
  Scoped deliberately to the two calculators that project a nominal amount
  forward to a fixed retirement horizon with no persistence involved:
  `wealth-projection.ts`/`drawdown.ts` already assume real returns
  permanently (no toggle needed), AHV is a current-year calculation with no
  horizon, and pension-vehicle projections are persisted entities that would
  need a migration to carry a per-vehicle rate — left for a later sprint,
  along with goals, debt payoff, and balance forecasts, whose horizons or
  semantics don't fit the same one-shot deflation. Golden-tested
  (`real-terms.test.ts`, `pillar3a.test.ts` — new — and additions to
  `retirement.test.ts`); pillar3a.ts had no prior tests, now does.

- **Releases can be cut from the Actions UI or API.** `ci.yml` gains a
  `workflow_dispatch` trigger with a `version` input. Run on `main`, it runs
  `verify`, then a new `tag` job creates the annotated `vX.Y.Z` tag and a
  GitHub Release (notes taken from that version's `CHANGELOG.md` section,
  marked pre-release for `-alpha/-beta/-rc`), then `publish` ships the images
  in the same run. The job refuses a version that does not match `VERSION`,
  an existing tag, or a branch other than `main`. Hand-pushed tags publish
  exactly as before. Dispatch runs get their own concurrency group so they
  never cancel a running nightly.

- **Six-sprint plan to 1.0.0.** `docs/strategy/ROADMAP.md` now carries the
  agreed plan: one PR and one tagged release per weekly sprint (v0.9.5,
  v0.10.0 to v0.14.0, then 1.0.0 on 2026-10-28 as a public self-host
  release). Paid plans leave the product surface in sprint 1; the entitlement
  code stays. `TL-Project.MD` and the E2E checklist header follow the plan.

## [0.9.5] - 2026-09-18 — "Security capstone, Investec & dependency refresh"

### Security

- **September dependency CVE sweep (#137).** Evaluated every open Dependabot
  PR against `npm audit`/GHSA advisories and applied the ones that closed a
  real vulnerability, beyond what the individual Dependabot PRs offered:
  - `next` 16.3.1 → 16.3.5 (GHSA-p293-qw3h-jr36, unauthenticated RCE on
    Windows-hosted servers; GHSA-2xp9-vwfh-vxw4, unauthenticated RCE in the
    Image Optimization API for AVIF — both Critical). The open Dependabot PR
    only targeted 16.3.3, the minimum patched version; went to the latest
    16.3.x patch instead.
  - `nodemailer` 9.0.5 → 9.1.1 (GHSA-8m3c-c648-2xjj, GHSA-wmmp-3585-3rmp,
    GHSA-2x7j-588g-ccc2 quadratic-time `addressparser` DoS, GHSA-cc9r-2j5m-2m83
    — High/Moderate). The open Dependabot PR only targeted 9.0.6, which
    predates all four fixes.
  - `overrides.fast-uri` 3.1.5 → 3.1.7 and `overrides.js-yaml` 4.3.1 → 4.3.2:
    the versions pinned by the prior CVE sweep (#110) sat at the top of the
    still-vulnerable range for four newer High advisories (SSRF/host-confusion
    in `fast-uri` via `ajv`; unbounded merge-key CPU use in `js-yaml` via
    `eslint`'s `@eslint/eslintrc`).
  - Added `overrides.mysql2` pinned to 3.24.4 (was 3.15.3, bundled
    transitively by `prisma`'s dev CLI for MySQL-driver support, which this
    Postgres-only app never loads) to clear GHSA-3f6p-5ww8-9rcr (auth-plugin
    downgrade leaking plaintext credentials) and GHSA-rgwj-5xj2-c3m3
    (decompression-bomb DoS), both High.
  - Left the other open Dependabot PRs (`lucide-react`, `@types/node`,
    `@aws-sdk/client-s3`, `unpdf`, `pg`/`@types/pg`, routine `prisma`/
    `@prisma/client`/`eslint-config-next` patch bumps, and the
    `node:26.7.0-alpine` → `26.8-alpine` base image bump) untouched: none of
    them close a flagged advisory (`npm audit`: 0 vulnerabilities after this
    sweep, down from 1 Critical / 5 High / 1 Moderate).

### Added

- **Investec CCM statement parser (#86).** `investec-ccm` parses the Investec
  Corporate Cash Manager "Account statement / Tax invoice" PDF
  (production-ready: two sanitized fixtures from eight real statements, all
  eight reconciling opening→closing through the running-balance chain, which
  is also how row signs are derived — the printed Debit/Credit columns
  collapse in PDF text extraction). Detection sniffs Investec's
  statement-generator marker in the PDF's uncompressed metadata so two PDF
  parsers never tie in the registry (FNB keeps its blanket 0.6 claim).
  Password-protected PDFs (Investec's emailed default) now fail with an
  actionable message instead of PDF.js's raw "No password given".

### Security

- **Container CVE remediation (#110).** Cleared the Trivy gate's 1 Critical
  (node-tar gzip-bomb DoS, CVE-2026-59873) and 12 High findings on the nightly
  images. npm `overrides` now force patched transitive versions
  (`brace-expansion`, `deepmerge-ts` 8, `fast-uri`, `find-my-way`, `js-yaml`
  4.3.1, `nanoid`); the Dockerfile pins build-stage npm at 11.19.0 and strips
  the bundled package managers (npm/corepack/yarn) from the runner and
  migrator layers — those images only ever run `node`/the prisma binary, so
  the managers' vendored dependencies (node-tar & co.) no longer ship or feed
  CVE scans. `npm audit`: 0 critical / 0 high remaining.

### Added

- **Goal and wealth-plan purpose (#41).** `FinancialGoal` and `WealthPlan`
  configs gain an optional `purpose` (`GoalPurpose` enum — retirement, house
  deposit, education, wealth building, other). Descriptive only: no Optimize
  calculation reads it today, it just records *why* a goal or plan exists.
  Additive migration `20260725082331_goal_purpose` on `FinancialGoal`; the
  `WealthPlan` side lives in the existing Zod-validated `config` Json, so no
  migration is needed there.
- **Security — TOTP two-factor authentication (v0.9.7 capstone, gate 1a).**
  RFC 6238 TOTP implemented dependency-free on Node `crypto` (HMAC-SHA1, 6
  digits, 30 s steps) and golden-tested against the published RFC 4226/6238
  vectors. Secrets are encrypted at rest (AES-256-GCM, versioned payload, new
  required `TOTP_ENCRYPTION_KEY` env var) — the first reversible-encryption
  use in the app; passwords and one-time tokens stay hashed. Enrollment is
  two-phase (`/api/auth/totp/enroll` shows the secret + otpauth URI once;
  `/activate` proves possession before anything is enforced) and returns ten
  one-time recovery codes, stored sha256-hashed. Sign-in with TOTP active
  returns a short-lived challenge instead of a session; the
  `/api/auth/totp/challenge` route accepts a TOTP or recovery code, feeds
  failures into the same escalating account lockout as wrong passwords, and
  persists the accepted time-step so a captured code can never replay.
  Disabling requires password + a current code; administrators get a
  "Reset 2FA" recovery path mirroring account unlock (`auth.totp.admin_reset`).
  All TOTP actions join the security-event review surface. Additive migration
  `20260718000000_v0_9_7_totp_and_devices`.
- **Security — new-device sign-in alert emails (v0.9.7 capstone, gate 1b).**
  Devices are identified by a long-lived random httpOnly cookie stored only
  hashed (no fingerprinting); a successful sign-in from an unknown device
  records it and emails the account (existing SMTP path, best-effort — mail
  failure never blocks sign-in) with time, device, and the
  password-reset-revokes-all-sessions instruction. The account's first-ever
  device is recorded silently so the post-signup sign-in doesn't train users
  to ignore the alert. Audited as `auth.new_device`.

### Changed

- **Dependency refresh (sprint 0).** Folded the open Dependabot PRs (#127,
  #129 to #136) into one verified bump and took each to its latest stable
  release within the current major: `@prisma/client`, `prisma` and
  `@prisma/adapter-pg` 7.10.0; `eslint-config-next` 16.3.5 (matching `next`);
  `pg` 8.23.0 and `@types/pg` 8.23.1; `lucide-react` 1.46.0; `@types/node`
  26.6.1; `unpdf` 1.8.1; `@aws-sdk/client-s3` 3.1133.0. Node runtime
  `26.7.0-alpine` → `26.8.2-alpine` in the Dockerfile, and the CI runner to
  26.8.2 to match. Lockfile regenerated with the declared npm 11.19.0. The
  `next` (#126) and `nodemailer` (#128) Dependabot PRs were already superseded
  by #138. `prisma` 8 (release candidate) and `nodemailer` 10 are majors and
  were not taken. `npm audit`: 0 vulnerabilities; full gate green.
- **Documentation cleanup.** Historical roadmap prose, the improvement-roadmap
  proposal, the daily briefings, the v0.1 and v0.3/v0.4 status reports,
  `BUILD_PROMPT.md` and `MIGRATION.md` are folded into a short
  `docs/strategy/HISTORY.md` (timeline plus superseded plans).
  `docs/strategy/ROADMAP.md` is reduced to an inventory of open work pending a
  new plan. `AGENTS.md` is trimmed to rules only (no release tables, status
  prose, code-layout tree or required-documents list; every rule is kept).
  `TL-Project.MD`, `docs/README.md`, `CLAUDE.md` and the README intro are
  rewritten to match. No behaviour change.
- **Docker image hardening (#98).** The migrator image now installs with
  `npm ci --omit=dev` (the `prisma` CLI moved from devDependencies to
  `dependencies`, where it truthfully belongs as the migrator's runtime
  tool; the runner is standalone-traced and unaffected) — previously the
  credential-holding migrate image shipped the entire dev toolchain. The
  runner stage now derives from `base`, deduplicating the OS-patch layer
  and telemetry env so they cannot drift. Added static OCI identity labels
  (CI already injects revision/source/version at publish), a comment
  documenting the deliberate root-owned `public` vs chowned `.next`
  ownership split, and a DEPLOYMENT.md note that bare `docker run` users
  should pass `--init` (the shipped `compose.yaml` already sets
  `init: true`).

- **Docs — v1 plan realignment (2026-07-18).** `1.0.0-alpha.1` defined as a
  public self-host alpha, and the remaining milestones renumbered so milestone
  numbers equal release tags: v0.9.5 unified planning dashboard → v0.9.6
  future planning (#70, #41, inflation toggle, holdings imports pending real
  fixtures) → v0.9.7 RC (TOTP 2FA + login alerts, self-host + user guides,
  E2E checklist + restore rehearsal) → alpha. New
  `docs/operations/E2E_CHECKLIST.md` manual release-gate checklist; loose ends
  filed as issues #82–#88 under `post-v1` / `blocked-on-fixtures`.

## [0.9.4] - 2026-07-16 — "South Africa: FNB import"

### Added

- **Analyze — South Africa (FNB) groundwork (v0.9.5, partial).** ZAR was
  already a supported currency and the FX-matching/allocation code was
  already currency-agnostic — confirmed with new golden tests rather than
  assumed, no code changes needed there. Added a new `za` country profile
  (`countryProfile` enum + a South African starter category preset: medical
  aid, UIF, rates and levies, retirement annuity, tax-free savings account),
  wired into household creation, the onboarding form, and backup
  import/export validation. Added dependency-free OFX 1.x SGML / OFX 2.x XML
  reading (`src/lib/statements/ofx.ts`) as shared infrastructure, mirroring
  `csv.ts`'s conventions — a single tag/value tokenizer handles both dialects
  uniformly. When this groundwork was written the FNB parser itself was still
  blocked on real sanitized fixtures (AGENTS.md requires at least two before
  production-ready status); real statements arrived the same day and the
  parser shipped separately — see the FNB parser entry below. `ofx.ts`
  implements the public OFX spec's transaction shape against hand-crafted,
  spec-shaped test data — explicitly not sanitized real bank exports — and
  stays unwired from the parser registry until an institution's OFX dialect
  is validated against a real export.
- **Analyze — FNB Private Clients Current Account statement parser (v0.9.5).**
  Reads FNB's real emailed "Tax Invoice/Statement" PDF format, ZAR only. Adds
  `unpdf` as a documented exception to the locked, otherwise dependency-free
  statement-ingestion stack (see AGENTS.md Stack) — every other parser reads
  plain text; there is no dependency-free way to read a PDF's content stream.
  The PDF-extraction step (`pdf.ts`) is a thin wrapper; all real parsing logic
  is a pure, fixture-tested function (`parseFnbCurrentAccountText`) operating
  on already-extracted text, same architecture as the OFX reader. Verified
  against two real statements one month apart (sanitized for the committed
  fixtures — name/address/account number fabricated, transaction shape and
  amounts real): every row's running balance reconciles exactly against the
  printed Opening/Closing Balance and the "Turnover for Statement Period"
  credit/debit counts, satisfying AGENTS.md's two-real-fixture rule. Handles
  format quirks confirmed from the real files: dates are "DD Mon" with the
  year resolved from the printed statement period (not guessed), amounts are
  a bare number for a debit vs. a "Cr" suffix for a credit (never a minus
  sign), and the trailing monthly-fee row's description is dropped by PDF
  text extraction in both real files (a "#"-glyph encoding quirk) and is
  filled in as "Monthly Account Fee" rather than left blank. Also adds a
  second, dependency-free FNB parser for the "ACCOUNT TRANSACTION HISTORY"
  CSV export from FNB online banking (year-first `YYYY/MM/DD` dates — a new
  `normalizeDate` pattern — and an already-signed amount column, no Cr/Dr
  suffix; a metadata preamble precedes the real header row). Fully
  functional and registered, but catalogued `productionReady: false` since
  only one real sanitized fixture was available (this export only covers
  whatever window is pulled, observed as one month) — AGENTS.md's
  two-real-fixture rule holds it back from the advertised picker list until
  a second sample confirms the format across exports. The PDF statement is
  the primary source; this CSV is a supplementary, more-current-but-shorter
  window.

## [0.9.3] - 2026-07-16 — "Budget workspace & Analyze hardening"

### Added

- **Analyze — Revolut + UBS hardening (v0.9.4).** Expanded golden coverage
  onto two fixtures that existed but were never exercised by tests:
  `revolut-2.csv` (a EUR wallet with an exchange credit, a transfer, and a
  positive refund — real multi-currency and refund coverage) and
  `ubs-card-2.csv` (a "Payment received" credit row). Added a fixture-driven
  FX-match golden test: real parser output for a Revolut CHF exchange debit
  and its matching EUR exchange credit (added to `revolut-2.csv`, mirroring
  how Revolut's actual export produces a same-day `EXCHANGE` row on both
  currency wallets) is run through `findTransferCandidates`, not synthetic
  in-memory rows. The `unsupported_statement` error is now actionable: a new
  `detectStatementParserAttempts`/`UnsupportedStatementError` carries every
  registered parser's confidence and rejection reason, surfaced as "Tried:
  ubs-account (UBS): not semicolon-delimited; …" instead of a generic
  message, and distinguishes an ambiguous tie from no match at all.
  Review-queue UX: transactions can now be split across multiple categories
  (the backend already supported it; the UI never exposed it), the list is
  paginated (25/page with a total count) instead of a hardcoded 100-row cap,
  bulk select/allocate/ignore works across a page, and the import preview's
  warning list can be expanded past 25 or exported as CSV.
- **Budget — money-flow graph visualization & flow polish (v0.9.3).** The
  money-flow graph gained zoom (buttons, drag-to-pan, and keyboard +/-/arrow
  controls, clamped 100%-300%), print (`print:hidden` chrome so only the
  legend and graph show), and SVG export (always exports the full untouched
  graph regardless of current zoom/pan). Legend entries are now clickable to
  isolate a route (dims the rest). The accessible tabular alternative for the
  full/pure-budget views moved from a static, always-full-data table on the
  dashboard into the graph component itself, so it now always matches the
  active view mode and filters instead of ignoring them. Reconciliation and
  allocation messaging states the ±5 tolerance explicitly instead of implying
  it. The spend/savings analysis panel was split into reusable cards
  (`SpendByCategoryCard`, `GuidelineCard`, `SavingsOpportunitiesCard`,
  `InsightsCard`) shared between the full `/budget` panel and a new
  server-rendered `BudgetInsightsSummaryCard` (savings rate, essential ratio,
  top insight) on the Monthly-plan dashboard — no extra client round-trip; a
  new `loadBudgetAnalysis` loader is shared by both the dashboard and the
  `/api/budget/analysis` route. An entitlement-gated `AdherenceCrossLinkCard`
  points Budget users at Analyze's planned-vs-actual adherence without
  duplicating that computation (adherence stays an Analyze-owned concept).
- **Budget — coherent, navigable workspace and a first-class Categories page
  (v0.9.2, part 2).** New `BudgetSubNav` cross-links the six Budget-tier
  pages (Monthly plan, Income, Accounts, Transfers, Categories, Budget
  items), rendered on every one of them so they read as one workspace
  instead of disconnected sidebar routes. Category management (previously
  only reachable from Settings, alongside unrelated household/backup/member
  concerns) moved to its own `/categories` page, completing the roadmap's
  stated income → accounts → transfers → categories → items sequence;
  Settings links to the new location for anyone who bookmarked the old spot.
  No data model changes — same `/api/categories` endpoints, same
  `CategoryCreateForm`/`CategoryActions` components, just relocated into the
  Budget IA.
- **Optimize — Net worth comfort threshold.** `computeNetWorth` reports
  `comfortThreshold`: 0.01% of net worth (floored at zero when net worth is
  negative), the point below which a price difference is financially
  negligible against total wealth and not worth spending mental energy
  comparing. Surfaced as a new metric on the Optimize Net worth panel via
  `formatWhole`.
- **Budget — consistent empty/loading/error states and whole-amount display
  (v0.9.2, part 1).** New `EmptyState` primitive wired into `DataTable`, so
  the income/accounts/transfers/budget-item lists show helpful copy instead
  of a blank table at zero rows. Route-level `loading.tsx` skeletons and a
  shared `error.tsx` boundary (with a "Try again" action) now exist for the
  Budget dashboard and the four Budget-tier pages. Every Budget-tier money
  display (dashboard, income, transfers, budget items, the budget analysis
  panel) now uses `formatWhole` (round-to-nearest-5) instead of 2-decimal or
  ad hoc formatting, matching the "zero-cent" budgeting rule. Fixed
  `TransferCreateForm`, the one create form missing `<label>` elements
  (relied on placeholder text only).
- **Budget — Provisions and per-account in/out totals in the money-flow graph.**
  A non-monthly expense (quarterly/yearly/selected-months) is now treated as a
  provision — an annual bill saved monthly — and its flows render with a short
  dash distinct from the transfer dash. Account nodes show an "in X · out Y"
  line, a tooltip stating whether the account is fully allocated (within the
  ±5 tolerance) or has an unallocated remainder, and an amber dot when a
  remainder exists.
  `MoneyFlowResult` gains `accountTotals` plus totals splits
  (`expenseProvisions`, `savings`, `investments`, `retirement`). The budget
  analysis reports `provisionsMonthly` and the saving/investing/retirement
  split, surfaced as new cards on the Budget page.
- **Optimize — Wealth planner engines (module groundwork).** Two new pure,
  golden-tested engines: `src/lib/optimize/wealth-projection.ts` (compound
  growth in real terms with a contribution schedule — base monthly, absolute
  step changes, annual lump sums, start-of-month one-time injections — yearly
  pay-ins/growth split, lever-vs-baseline comparison, and a
  growth-covers-contribution marker) and `src/lib/optimize/drawdown.ts`
  (retirement drawdown: fixed-horizon annuity draw, endowment draw `V·i`,
  fixed-expense depletion age with a truthful `sustainable` flag, and yearly
  balance curves). Shared `WealthPlan` config schema (`wealthPlanConfigSchema`,
  version 1) documented in `src/lib/optimize/schemas.ts`.
- **Optimize — Wealth planner persistence + API.** New `WealthPlan` model
  (additive migration `20260711000000_v0_9_1_wealth_plans`; household-scoped,
  soft-deleted, audited, `config` Json validated against
  `wealthPlanConfigSchema` v1) and routes: `POST /api/optimize/wealth/projection`
  and `POST /api/optimize/wealth/drawdown` (stateless calculations), plus
  `GET/POST /api/optimize/wealth/plans` and `PUT/DELETE
  /api/optimize/wealth/plans/{id}` for saved plan configurations.
- **Optimize — Wealth planner tab (first Recharts consumer).** New "Wealth
  planner" tab: one shared plan configuration drives the wealth-over-time
  chart (ordinal per-rate blue ramp), the pay-ins vs internal-growth stacked
  areas with the growth-covers-contribution marker, the lever comparison with
  deltas at the horizon, and the drawdown value curves plus the monthly-draw
  rate × horizon table. Chart series colors are new `--chart-*` tokens,
  validated for lightness band, chroma, CVD separation, and surface contrast
  against the card surface; every chart ships a stacked legend block (no
  overlapping end labels), an empty state, and a tabular alternative.

### Changed

- Dependency refresh (Dependabot, CI-green): lucide-react 1.21.0 → 1.22.0,
  recharts 3.8.1 → 3.9.0, postcss 8.5.15 → 8.5.16.

### Removed

- Deleted an orphaned duplicate of `TL-Project.MD` that had been committed under
  a FUSE placeholder filename (`.fuse_hidden…`).

## [0.9.0] - 2026-06-26 — "Resilience & goals" (final pass before public Alpha)

### Added

- **Optimize — Financial goals / sinking funds (Phase D, D2).** New
  `FinancialGoal` model (additive migration `20260626120000_v0_9_0_financial_goals`)
  and a deterministic, golden-tested engine (`src/lib/optimize/goals.ts`) that
  computes, per goal: amount remaining, the monthly contribution required to
  reach the target by the target date, progress, and an on-track / ahead /
  behind / reached / unreachable / open-ended status against the saver's planned
  contribution. Aggregates targets, saved and required-monthly across goals in
  the household base currency (excludes currencies with no reporting rate).
  CRUD API at `/api/optimize/goals` (+ `/[id]`), household-scoped, audited,
  soft-deleted.
- **Budget — Spend & savings analysis.** New deterministic, golden-tested engine
  (`src/lib/budget/analysis.ts`) and `/api/budget/analysis` route: top spend
  categories, spend by group, essential vs discretionary ratio, savings rate, a
  50/30/20 needs/wants/savings comparison, realistic savings opportunities (a 15%
  trim on discretionary categories above 5% of income), a zero-based balance
  check, and plain-language insights.
- **Budget — Visualizations.** Added charts to make the budget easier to read at
  a glance (category breakdown, essential vs discretionary, 50/30/20, and goal
  progress).
- **Whole-amount budgeting.** `src/lib/money/rounding.ts`: round-to-nearest-5
  helpers and a `formatWhole` zero-cent currency formatter, applied across
  analysis and display. Stored money stays exact `Decimal(18,4)`.
- Standard repository files: top-level `VERSION`, `LICENSE.md`
  (Techlotse Source-Available), root `CHANGELOG.md`, and a `CLAUDE.md` pointer to
  `AGENTS.md`.
- README badges: release version, CI build status, and the Trivy security gate.

### Changed

- **Reconciliation tolerance.** Money-flow reconciliation and adherence now treat
  a residual within ±5 whole units as rounding noise rather than a discrepancy —
  the budget balances to zero at the dollar, not the cent, level
  (`RECONCILIATION_TOLERANCE`).
- **Docker image** optimized for size and build performance (smaller runner
  layers, production-only dependencies, cache-friendly layer ordering).
- **CI Trivy security gate** now updates a single open vulnerability issue in
  place (and closes it when a scan is clean) instead of opening a new issue on
  every run.
- `version:check` now also asserts the top-level `VERSION` file matches
  `package.json`.

### Notes

- This is the final pass before the public Alpha. The `MIGRATION.md` rename to the
  `1.0.0-alpha.1` alpha release channel remains a deliberate follow-up step.
