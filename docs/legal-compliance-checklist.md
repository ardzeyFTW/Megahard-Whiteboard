# Legal & Compliance Launch Checklist — Alpha Whiteboard (ZeyLabs Tech)

> **Important Disclaimer:** The HTML legal documents in `site/` (`terms.html`, `privacy.html`, `refunds.html`, `dpa.html`) and this checklist are practical, structured templates aligned with Alpha Whiteboard's architecture—**not formal legal advice**. Before launching paid commercial billing or signing Enterprise contracts, have a qualified attorney in your jurisdiction review and finalize them.

---

## 1. Published Public Legal Pages (`alpha.zeylabstech.com`)

Payment processors (PayMongo, Stripe, LemonSqueezy, Paddle) and Enterprise/school procurement teams require publicly reachable legal URLs:

- **Terms of Service:** `https://alpha.zeylabstech.com/terms.html` ([site/terms.html](../site/terms.html))
- **Privacy Policy:** `https://alpha.zeylabstech.com/privacy.html` ([site/privacy.html](../site/privacy.html))
- **Refund & Cancellation Policy:** `https://alpha.zeylabstech.com/refunds.html` ([site/refunds.html](../site/refunds.html))
- **Data Processing Addendum (DPA) & Security:** `https://alpha.zeylabstech.com/dpa.html` ([site/dpa.html](../site/dpa.html))
- **Third-Party Open-Source Notices:** [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)

---

## 2. Business & Tax Registration (Philippines / Global)

Required before accepting recurring subscription revenue through PayMongo, Stripe, or a Merchant of Record:

- [ ] **Business Entity Registration:** Register **ZeyLabs Tech** (DTI Sole Proprietorship, or SEC One-Person Corporation / Domestic Corporation for stronger personal liability protection as you sign Enterprise/review-center contracts).
- [ ] **Tax Registration (BIR):** Register with the Bureau of Internal Revenue (Certificate of Registration / Form 2303), issue official electronic receipts/invoices for Cloud Pro and Enterprise payments, and track VAT / percentage tax thresholds.
- [ ] **Dedicated Business Bank Account / Payout Account:** Separate business income and expenses from personal funds.
- [ ] **International Tax Compliance (Optional):** If selling globally to EU/US customers, consider a Merchant of Record (e.g., Paddle or LemonSqueezy) to automate foreign VAT/sales tax remittance; for Philippine customers, PayMongo supports GCash, Maya, cards, and local banking.

---

## 3. Software Licensing & Dual-Licensing Transition

- **Current Repo License:** `LICENSE` currently uses `PolyForm-Noncommercial-1.0.0`.
- **Contributor Check:** Git history currently shows only `ardzeyFTW` / `Ralph Jonathan R. Calzada` as commit authors. Confirm that you own 100% of the copyright (including any external snippets or icons) before issuing commercial licenses.
- **Recommended Dual-Licensing Model:**
  1. Keep **`PolyForm-Noncommercial-1.0.0`** (in `LICENSE`) for free personal, educational, and non-commercial self-hosted use—with the copyright notice updated to `Copyright (c) 2026 ZeyLabs Tech / Alpha Whiteboard contributors` when you're ready.
  2. Offer a separate **Commercial License** (covered by your Terms of Service or Enterprise Master Services Agreement) for paying Cloud Pro, commercial business, and Enterprise / Review Center customers.
  3. Include [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md) with distributed builds so Apache-2.0 (`pdfjs-dist`) and MIT (`yjs`, `electron`, etc.) attributions remain compliant.
- **Optional Trademark Check:** Search IPOPHL (Philippines) and USPTO databases to ensure **"Alpha Whiteboard"** and **"ZeyLabs Tech"** don't conflict with active registered software trademarks before spending heavily on marketing.

---

## 4. Payment Processor Approval Checklist (PayMongo / Stripe)

Most merchant reviews check these exact items on `alpha.zeylabstech.com`:

- [ ] **Live HTTPS URLs** for Terms of Service, Privacy Policy, and Refund/Cancellation Policy linked in the footer.
- [ ] **Working Support Email (`support@zeylabstech.com`):** Your `zeylabstech.com` domain already has Cloudflare Email Routing MX records (`route1/2/3.mx.cloudflare.net`). Verify an active routing rule forwards `support@zeylabstech.com` to a monitored inbox.
- [ ] **Clear Pricing & Billing Cycle:** Local ($0 free forever), Cloud Pro ($8/mo or $80/yr with 2 months free), Enterprise ($24/seat/mo or custom).
- [ ] **Clear "Coming Soon" vs. Active Checkout:** Paid buttons currently display **Coming soon** until merchant verification and checkout integration are complete.
- [ ] **Business Contact / Physical Address:** Add your registered business address (or PO box/virtual office) to invoices, receipts, and Enterprise contracts (and to `terms.html` if required by your payment processor).

---

## 5. Privacy, Educators & Review Center Compliance

- **Philippine Data Privacy Act of 2012 (RA 10173):**
  - [ ] Designate a **Data Protection Officer (DPO)** (can be the founder initially) and keep `support@zeylabstech.com` or `privacy@zeylabstech.com` monitored for data-subject requests.
  - [ ] Evaluate whether **National Privacy Commission (NPC)** registration applies once you exceed employee/sensitive-data thresholds or regularly handle school/student personal data.
- **Schools, Tutors & Review Centers:**
  - [ ] Highlight that view-only students require **no account** and their scratchpad stays **local**.
  - [ ] For Enterprise/white-label review center contracts, attach the [DPA](../site/dpa.html) and specify **Customer responsibility** for copyright ownership of imported textbooks/exams/PDFs and watermarked handouts.
- **Incident Response:**
  - [ ] Maintain a simple runbook to revoke compromised room keys, notify affected customers within 72 hours, and delete server-side Durable Object rooms upon customer request.

---

## 6. Remaining Operational Items Before Accepting Money

- [ ] Verify `support@zeylabstech.com` receives test emails via Cloudflare Email Routing.
- [ ] Complete GitHub Pages HTTPS enforcement on `alpha.zeylabstech.com` once the certificate finishes provisioning.
- [ ] Wire authenticated checkout (PayMongo / Stripe) and server-verified plan tokens (so `src/plans.ts` isn't purely client-selectable once billing goes live).
- [ ] Have a lawyer review `site/terms.html`, `site/privacy.html`, `site/refunds.html`, `site/dpa.html`, and your final Enterprise / White-Label contract template.
