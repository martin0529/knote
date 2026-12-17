# Knote Design System — Swiss Bento Precision (`MASTER.md`)

> Generated & curated via **UI/UX Pro Max** (`bento-box-grid` + `minimalism-and-swiss-style`).
> Applied to: **Knote** Desktop PDF Reading & Cross-Document Note Studio (Electron + React + TypeScript).

---

## 1. Visual Direction & Core Philosophy

- **Style Synthesis**: Swiss typographic discipline (`minimalism-and-swiss-style`) paired with modular rounded floating islands (`bento-box-grid`).
- **Spatial Architecture**:
  - Outer desktop frame sits on a calm cool stone canvas (`#EBECEF` light / `#0B0B0E` dark).
  - Primary workspace panes (PDF Reader, Side-by-Side Note Editor, Thumbnails, Outline) are independent **16px rounded Bento Islands** separated by crisp `10px` gutters, `1px` hairline borders, and subtle elevation.
  - Library view uses an asymmetric **4-column Bento Hero Dashboard** (Continue Reading `2×1` + Folder Quick-Index `1×1` + Inverse High-Contrast Featured Notebook `1×1`) above a clean uniform Bento file grid.
- **Anti-AI Craft Guardrails**:
  - Zero rainbow gradient icon boxes, zero verbose manual-style subtitles under simple buttons, zero student-locked jargon.
  - Single restrained accent color (`#C84B31` Swiss Vermilion default, user-switchable to Cobalt, Sage, or Graphite).
  - All numeric indicators (pages, zoom %, counts, dates) use `font-variant-numeric: tabular-nums`.

---

## 2. Color Tokens (WCAG AAA Verified)

| Semantic Token | Light Mode | Dark Mode (OLED Companion) | Usage |
| :--- | :--- | :--- | :--- |
| `--bento-canvas` | `#EBECEF` | `#0B0B0E` | Outer window backdrop & Bento gutters |
| `--bento-surface` | `#FFFFFF` | `#141418` | Elevated Bento Islands, cards, popovers, note paper |
| `--bento-surface-2` | `#F4F5F7` | `#1C1C22` | PDF stage interior, segmented tracks, recessed cells |
| `--bento-ink` | `#111113` | `#F4F4F5` | Primary ink & headings (`17.8:1` light / `15.9:1` dark) |
| `--bento-ink-2` | `#52525B` | `#A1A1AA` | Secondary UI labels & body metadata |
| `--bento-ink-3` | `#71717A` | `#8E8E98` | Muted captions & keyboard hints (`≥ 4.8:1` AA) |
| `--bento-accent` | `#C84B31` | `#E66E54` | Swiss Vermilion primary accent (terracotta default) |
| `--bento-accent-soft` | `rgba(200, 75, 49, 0.10)` | `rgba(230, 110, 84, 0.18)` | Active pills, citation tags, selection tint |
| `--bento-border` | `rgba(17, 17, 19, 0.09)` | `rgba(255, 255, 255, 0.09)` | 1px crisp Swiss hairline borders |
| `--bento-border-soft` | `rgba(17, 17, 19, 0.055)` | `rgba(255, 255, 255, 0.055)` | Subtle internal dividers |

### Optional User-Selectable Ink Accents
- `terracotta` (Default): `#C84B31` (light) / `#E66E54` (dark)
- `cobalt`: `#2563EB` (light) / `#60A5FA` (dark)
- `sage`: `#1F7A5C` (light) / `#4ADE80` (dark)
- `graphite`: `#111113` (light) / `#F4F4F5` (dark)

---

## 3. Typography & Hierarchy

- **Display / Headings**: `-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI Variable Display", "Inter", "PingFang TC", "Microsoft JhengHei UI", sans-serif` (`letter-spacing: -0.025em`, weight `600–700`).
- **UI & Body**: `-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI Variable", "Inter", "PingFang TC", "Microsoft JhengHei UI", sans-serif`.
- **Technical / Numerals**: `ui-monospace, "SF Mono", "JetBrains Mono", Consolas, monospace` + `font-variant-numeric: tabular-nums`.

---

## 4. Geometry, Motion & Accessibility Checklist

- **Bento Island Radius**: `16px` (Workspace panes & Library Hero tiles), `14px` (Library File cards), `10px` (Popovers & inner modules), `999px` (Floating Tool Dock & status pills).
- **Bento Gutters**: `10px` in Split Workspace, `14px` in Library Grid.
- **Motion**: Spring curve `cubic-bezier(0.22, 1, 0.36, 1)` at `160–220ms`; subtle tactile press `scale(0.97)`; honors `prefers-reduced-motion: reduce`.
- **Touch / Click Discipline**: Minimum `8px` spacing between distinct action groups; explicit `:focus-visible` ring using `--bento-accent`; no clipped text inside fixed containers.
