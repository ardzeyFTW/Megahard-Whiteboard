# Business Plan & Product Monetization Strategy

> **Product & Domain:** **Alpha Whiteboard** — a **ZeyLabs Tech** product hosted at `alpha.zeylabstech.com`. Prior to commercial checkout launch, complete the license transition from `PolyForm-Noncommercial-1.0.0` to a commercial or dual-licensing model (see Section 5).

---

## 1. Executive Summary

**Positioning:** *A fast, local-first infinite canvas that is free forever on your own device—with paid Cloud Sync & Live Collaboration for multi-device teams, and Enterprise PDF & Governance for organizations.*

Most online whiteboards (Miro, FigJam, Mural) lock users into mandatory accounts, per-seat SaaS fees, and cloud-only storage from day one. Our core differentiator is **radical local-first ownership**:

1. **Free Forever Local App:** Anyone can use the web app or Windows desktop app (`.exe`) with unlimited boards, zero account required, offline support, and full `.mh` / `.png` export.
2. **Limited Free Sharing:** Free users can try live collaboration with strict limits (up to **2 concurrent editors**, **3 viewers**, and self-hosted or ephemeral rooms) so they experience multiplayer without cannibalizing paid cloud plans.
3. **Monetize Multi-Device Cloud & Teams:** When users want **hosted multi-device cloud sync**, **instant team rooms** (no Cloudflare setup), or **Enterprise branded PDF exports**, they upgrade to a paid tier.

---

## 2. Pricing & Tier Structure

### Tier Comparison Matrix

| Feature | **Local (Free)** | **Cloud Pro** | **Enterprise** |
| :--- | :--- | :--- | :--- |
| **Price (Monthly)** | **$0** (forever) | **$8 / month** | **$24 / seat / month** (or custom) |
| **Price (Yearly — 2 Months Free)** | **$0** | **$80 / year** *(save $16 — 2 months free)* | **$240 / seat / year** *(2 months free)* |
| **Local Boards (Browser & Desktop `.exe`)** | Unlimited | Unlimited | Unlimited |
| **Offline Mode & `.mh` Backups** | Included | Included | Included |
| **PNG Image Export** | Included | Included | Included |
| **Live Sharing (Concurrent Editors)** | Limited (**up to 2 editors**, 3 viewers) | **Up to 10 editors**, 25 viewers | **Unlimited / Custom** |
| **Hosted Cloud Sync (Multi-Device)** | No (single-device local or BYO server) | **Included** (instant hosted rooms & sync) | **Included** (dedicated/isolated tenant) |
| **Cloud Room Persistence** | Ephemeral (1 hr grace, 7-day pickup) | Persistent cloud boards | Persistent + retention policies |
| **Formatted PDF Export (A4/Letter/Legal)** | No | Basic | **Full Enterprise PDF** |
| **Company Headers & Footers in PDF** | No | No | **Included** (custom company name, title, date, page numbers) |
| **Repeating Diagonal Watermarks in PDF** | No | No | **Included** (custom text, opacity, angle) |
| **Commercial License & Priority Support** | Non-commercial / personal | Standard commercial | **Enterprise SLA, SSO & Custom Deployment** |

---

## 2.5 Beachhead Market: Educators, Tutors & Review Centers

Independent tutors, teachers, and **review centers** (e.g., board exam, nursing, engineering, CPA, bar, and university entrance review centers) are a natural primary market for this product:

1. **Built-in Teaching Workflow:**
   - **PDF Worksheet & Slide Import:** Instructors import lecture slides or problem sets directly onto the infinite canvas and solve them live with pressure-sensitive ink.
   - **Side-by-Side Student Scratchpad (View-Only Mode):** Students joining a live session get their own local scratchpad beside the instructor's board—they can follow along and take notes without altering the instructor's canvas or needing an account.
   - **Free for Students:** Students never hit a paywall or sign-up wall, removing friction for large review classes.
2. **Multi-Device Teaching (Cloud Pro — \$8/mo or \$80/yr):**
   - Instructors can draw on a tablet/stylus while projecting from a laptop, or run live online review sessions with up to 10 co-instructors/TAs and instant hosted rooms.
3. **Personalized / White-Label Review Center Edition (Enterprise — \$24/seat/mo or Custom):**
   - **Custom Branded App / Portal:** Deliver a personalized version tailored to the review center's identity (custom app name, logo, colors, and pre-loaded subject/syllabus templates).
   - **Protected PDF Handouts:** Export solved lecture boards as formatted PDFs (A4/Letter/Legal) stamped with the **review center's header, copyright footer, and repeating diagonal watermark** (e.g., `ACME REVIEW CENTER - DO NOT DISTRIBUTE`) to protect proprietary review materials from unauthorized sharing.
   - **Dedicated / Private Hosting:** Option for a dedicated collaboration server or custom domain (`board.reviewcenter.com`).

---

### Why This Pricing Works

- **Monthly vs. Yearly ("2 Months Free"):**
  - Monthly ($8/mo) lowers friction for individuals and small teams testing multi-device cloud sync.
  - Yearly ($80/yr = 10 × $8, giving **2 months free**) improves cash flow upfront and reduces churn.
- **Enterprise PDF & Branding Anchor:**
  - Consulting firms, engineering teams, legal/compliance groups, and educators frequently need to archive or send boards as **formal PDF deliverables** with **company headers/footers** and **repeating confidential watermarks**.
  - Keeping the local drawing experience free builds massive top-of-funnel adoption, while Enterprise PDF + Cloud Multi-Device converts organizations with real budgets.

---

## 3. Technical Architecture for Billing & Limits

### Current State vs. Target Commercial State

1. **Client-Side Plan & Entitlements (`src/plans.ts`):**
   - Defines `free`, `pro`, and `enterprise` tiers, pricing metadata, sharing limits (`maxEditors`, `maxViewers`), and feature flags (`cloudSync`, `pdfExport`).
   - Enforces free-tier sharing caps in `src/ui/collab.ts` so Free users cap at 2 editors by default unless upgraded.
2. **Hosted Cloud Sync (Phase 2 Backend):**
   - Currently, users can self-host a Cloudflare Worker (`server/`).
   - For **Cloud Pro**, we operate the managed Cloudflare Workers + Durable Objects cluster (`VITE_COLLAB_URL`), gated by a signed JWT / license token issued after Stripe or LemonSqueezy checkout.
   - Because Cloudflare Durable Objects use WebSocket Hibernation, idle rooms cost ~$0, keeping gross margins above **85–90%** even at $8/mo.
3. **Enterprise Branded PDF Export (`src/pdfExport.ts`):**
   - Generates standards-compliant PDF 1.4 documents client-side (zero server cost, works offline).
   - Supports **Page Formats** (`Auto`, `A4`, `Letter`, `Legal`, `16:9 Presentation`), **Orientation** (`Portrait`, `Landscape`), **Company Header & Footer** (company name, subtitle, date, page numbers), and **Repeating Watermark** (tiled diagonal vector text with configurable opacity & angle).

---

## 4. Unit Economics & Cost Estimates (Cloud Pro)

Assuming Cloudflare Workers Paid Plan ($5/mo base):
- **Durable Objects SQLite & WebSocket Hibernation:** ~$0.15 per million requests + $0.20/GB-month storage.
- **Average Pro User:** ~2–5 active boards/month, < 50 MB total assets, hibernated sockets when idle.
- **Estimated Infrastructure Cost per Pro User:** **~$0.15 – $0.40 / month**.
- **Payment Processing (Stripe / LemonSqueezy / Paddle):** ~$0.55 – $0.85 per $8 transaction (or ~5% on Merchant of Record).
- **Net Margin per Pro User:** **~$6.75+ / month (~84%+ gross margin)**.

---

## 5. Pre-Launch Legal, Licensing & Rebranding Checklist

Before accepting payments or marketing commercially, complete these steps:

1. **Product Rebrand (Required):**
   - Replace **"Megahard Whiteboard"** (parody name) with a distinct, trademark-cleared commercial brand name.
   - Update `package.json` (`name`, `build.appId`, `build.productName`, `build.nsis`), `site/index.html`, `src/version.ts`, and `.mh` file branding.
2. **License Change:**
   - Currently licensed under `PolyForm-Noncommercial-1.0.0`.
   - Transition to a **Commercial License** (or **Dual License**: source-available/AGPL or BSL for self-hosters + commercial license for paying Pro/Enterprise customers). Ensure all contributors (if any) have signed a CLA or own all copyright.
3. **Payment & Auth Integration:**
   - Integrate **Stripe Billing** or **LemonSqueezy / Paddle** (Merchant of Record handles global VAT/sales tax automatically).
   - Add lightweight magic-link or license-key activation (keeping local-only mode 100% account-free).
4. **Terms of Service & Privacy Policy:**
   - Publish clear ToS, Privacy Policy, and DPA (Data Processing Addendum) for Enterprise customers.
