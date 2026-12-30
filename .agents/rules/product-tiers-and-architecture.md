# Product Tiers & Single-Codebase Architecture

## 1. One Unified Codebase & Build (No Separate Forks)
- Maintain **one single codebase and one release artifact** (one web app + one Windows `.exe` installer) across Free, Cloud Pro, and Enterprise.
- Do **not** split Free, Paid, or Review Center editions into separate branches or repositories.
- Drive all tier differences through `src/plans.ts` (`PlanId`: `'free' | 'pro' | 'enterprise'`) and build/runtime configuration (e.g., `VITE_COLLAB_URL`, branding/theme config for white-label review centers).

## 2. Tier Behavior Rules
- **Local (`free` — Open-Source / Self-Hosted):**
  - Unlimited local boards, offline mode, `.mh` backups, and PNG export.
  - **Self-hosted sharing remains available:** Show the Cloudflare Worker setup/change UI in Settings and Share dialog.
  - **Limited sharing:** Cap live sharing at `maxEditors: 2` and `maxViewers: 3`.
- **Cloud Pro (`pro` — \$8/mo or \$80/yr with 2 months free):**
  - Multi-device sync and managed ZeyLabs Cloud collaboration (`cloudSync: true`, up to `10` editors).
  - **Hide Cloudflare setup UI:** Because ZeyLabs Cloud manages streaming and room hosting automatically, hide the custom Cloudflare server configuration/change controls.
- **Enterprise / Review Centers (`enterprise` — \$24/seat/mo or \$240/seat/yr, or custom):**
  - Everything in Cloud Pro (`cloudSync: true`, Cloudflare setup hidden).
  - **Enterprise PDF Export (`src/pdfExport.ts`):** Formatted pages (`A4`, `Letter`, `Legal`, `16:9`, `Auto`), custom company headers/footers, and repeating diagonal watermarks.
  - **Personalized / White-Label Builds:** Apply custom center name, logo, colors, and templates via configuration rather than code forks.
