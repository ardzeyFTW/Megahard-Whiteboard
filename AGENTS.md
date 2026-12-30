# Project Agent Guidelines

## Product & Hosting
- **Product Name:** **Alpha Whiteboard**
- **Parent Brand / Domain:** Part of **ZeyLabs Tech** (`zeylabstech.com`), hosted on its own dedicated subdomain (`alpha.zeylabstech.com`).
- **Positioning:** Local-first infinite whiteboard (free forever locally on browser & desktop `.exe`), with paid Cloud Pro (multi-device sync & team sharing) and Enterprise / Review Center editions (formatted PDF export with company headers, footers, repeating watermarks, and white-label options).

## Development & Verification (Windows)
- Always use `npm.cmd` and `npx.cmd` instead of bare `npm`/`npx` in PowerShell.
- Run `npm.cmd test` and `npm.cmd run build` (`tsc --noEmit && vite build`) after edits to `src/`.
- See `.agents/rules/project-conventions.md` and `.agents/rules/release-and-git.md` for UI, versioning, and desktop release rules.
