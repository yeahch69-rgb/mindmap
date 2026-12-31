# MindSync Design System — MASTER Specification

> **Aesthetic Direction**: **Architectural Stationery Studio** (정제된 건축 제도 노트북 · 텍타일 워크스페이스)
> **UI/UX Pro Max Grounding**: `Productivity Tool (#16)` + `Remote Work/Collaboration Tool (#21)` + `Knowledge Base (#30)` · Style Synthesis: `Minimalism & Swiss Style` + `Flat Design` + `Soft UI Evolution`
> **Stack**: React 19 + TypeScript + Tailwind CSS v3 + Vite + Capacitor Android (`com.myupdate.mind`)
> **Languages**: Korean (`ko`), Japanese (`ja`), English (`en`)

---

## 1. Color System (Light & Dark Mode Parity)

Every component must consume semantic tokens (`--ms-*` or Tailwind `forest` / `ivory` / `charcoal` / `gold` tokens) rather than raw ad-hoc hex values. Normal text contrast is **≥ 4.5:1 (WCAG AA)** and UI controls/icons are **≥ 3:1** in **both** light and dark themes.

### 1.1 Core Brand & Neutral Tokens

| Semantic Role | CSS Token | Tailwind Class | Light Value | Dark Value (`html.dark`) | Usage |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **App Canvas** | `--ms-canvas` | `bg-ivory-100` | `#F4F5F2` | `#0E1311` | Root viewport, workspace backdrop |
| **Elevated Sheet** | `--ms-sheet` | `bg-white` | `#FFFFFF` | `#151C19` | Cards, calendar grid, modals, composer |
| **Subtle Rail / Header** | `--ms-sheet-subtle` | `bg-ivory-50` | `#FAFBFA` | `#121815` | Sidebar rail, modal header, table header |
| **Recessed Well** | `--ms-well` | `bg-ivory-200` | `#ECEFEA` | `#1D2622` | Segmented tracks, swimlane wells, input hover |
| **Hairline Border** | `--ms-hairline` | `border-ivory-300` | `#DCDFD9` | `#28342F` | Primary 1px architectural divider & card stroke |
| **Subtle Divider** | `--ms-divider` | `border-ivory-200` | `#ECEFEA` | `#202925` | Inner card rows, calendar cell hairlines |
| **Primary Ink** | `--ms-ink` | `text-charcoal-900` | `#141917` | `#ECF1EE` | Headings, primary body, active labels |
| **Secondary Ink** | `--ms-ink-secondary` | `text-charcoal-600` | `#444D48` | `#A1B0A8` | Supporting copy, descriptions |
| **Muted Metadata** | `--ms-ink-muted` | `text-charcoal-500` | `#5A645F` | `#8FA097` | Timestamps, counts, placeholders (keep ≥4.5:1 on main surfaces) |
| **Brand Anchor (Pine)** | `--ms-pine` | `bg-forest-700` / `text-forest-700` | `#163C2E` | `#6BC297` (text) / `#266047` (fill) | Primary CTA, today indicator, active rail bar, focus ring |
| **Brand Hover** | `--ms-pine-hover` | `hover:bg-forest-800` | `#113025` | `#2B6B4F` | Primary CTA hover |
| **Brand Tint** | `--ms-pine-tint` | `bg-forest-50` | `#EEF5F1` | `rgba(42,102,76,0.24)` | Active sidebar tab wash, selected day cell |
| **Focal Accent (Brass)** | `--ms-brass` | `text-gold-600` / `bg-gold-500` | `#B07D3B` | `#D8A85B` | Pinned notes, anniversary D-Day accent, admin/highlight icon |
| **Brass Tint** | `--ms-brass-tint` | `bg-gold-100` | `#F8F2E6` | `rgba(176,125,59,0.16)` | Anniversary cell wash, brass badge surface |

### 1.2 Functional Status Palette (Never Color-Alone — Always Pair with Icon or Label)

| Status | Semantic Meaning | Light Surface / Border / Text | Dark Surface / Border / Text |
| :--- | :--- | :--- | :--- |
| **Urgent / My Turn / Overdue** | Action needed now, destructive confirm | `bg-rose-50` / `border-rose-300` / `text-rose-700` | `rgba(244,63,94,0.14)` / `rgba(251,113,133,0.45)` / `#FDA4AF` |
| **Waiting / Their Turn / Info** | Pending collaborator, external reply | `bg-sky-50` / `border-sky-300` / `text-sky-700` | `rgba(14,165,233,0.14)` / `rgba(56,189,248,0.45)` / `#7DD3FC` |
| **Warning / Stale / Proposal** | Stale threshold alert, date proposal | `bg-amber-50` / `border-amber-300` / `text-amber-700` | `rgba(245,158,11,0.14)` / `rgba(251,191,36,0.44)` / `#FCD34D` |
| **Complete / Synced / Done** | Resolved item, completed checklist | `bg-emerald-50` / `border-emerald-300` / `text-emerald-700` | `rgba(16,185,129,0.14)` / `rgba(52,211,153,0.44)` / `#6EE7B7` |

---

## 2. Typography & Dynamic Font Scaling (`--font-offset`)

### 2.1 Font Families
- **Display & Numeric (`font-display`)**: `'Plus Jakarta Sans', 'Pretendard JP', 'Pretendard', 'Noto Sans JP', system-ui, sans-serif`
  - Used for page titles, brand wordmarks, month headings, date numerals, and dashboard counters.
  - Always pair numeric displays with `tabular-nums` (`font-feature-settings: 'tnum'`) — **never use `font-mono` for decorative dates/counters**.
- **UI & Body (`font-sans`)**: `'Plus Jakarta Sans', 'Pretendard JP', 'Pretendard', 'Noto Sans JP', system-ui, sans-serif`
  - Clean Korean/Japanese/English harmony with `text-rendering: optimizeLegibility`.
- **Monospace (`font-mono`)**: Reserved strictly for invite codes, URLs, or technical IDs.

### 2.2 Type Scale (Integrated with User `--font-offset` System)
MindSync preserves user-configured desktop (`pm_font_percent_desktop`) and mobile (`pm_font_percent_mobile`) scaling via `--font-offset` (`80%–150%`, `5% = ±1px`), with a hard safety floor of `13px + var(--font-offset)` for compact labels.

| Role | Token / Class | Baseline (100%) | Weight | Line Height | Tracking | PC vs. Mobile Usage |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Hero / Auth Display** | `font-display text-3xl` / `4xl` | `34px` / `40px` + offset | `700` | `1.2` | `-0.03em` | PC showcase hero (`34–40px`); hidden/compact on mobile |
| **Page / Modal Title** | `font-display text-xl` | `24px` + offset | `700` | `1.3` | `-0.025em` | PC `24px`; Mobile `20px` (`text-base`–`lg`) |
| **Section / Month Head** | `font-display text-base` / `sm` | `18–20px` + offset | `700` | `1.35` | `-0.02em` | Calendar month header, modal section headers |
| **Card Title** | `font-display text-sm` | `18px` + offset | `700` | `1.4` | `-0.015em` | Project card title, thought title, agenda item |
| **Body / Input Text** | `text-xs` / `text-sm` | `16–18px` + offset | `400`–`500` | `1.55` | `0` | Mobile inputs **must stay ≥ 16px** to prevent iOS Safari zoom |
| **UI Control / Label** | `text-xs` | `16px` + offset | `600` | `1.4` | `-0.01em` | Buttons, tabs, nav labels, form field labels |
| **Compact Meta / Badge** | `text-[13px]` (floor) | `13px` + offset | `600`–`700` | `1.35` | `0` | Status pills, timestamps, D-Day counters, calendar dates |

> **Typographic Discipline**: Never use ALL-CAPS tracked eyebrows (`uppercase tracking-wider`), never italicize a single word inside a heading for decoration, and keep prose line lengths to **60–75ch on PC** (`max-w-4xl`) and **35–55ch on Mobile**.

---

## 3. Spacing, Layout & Breakpoints (PC vs. Mobile)

Base rhythm: **4px micro-unit / 8px structural unit** (`4, 8, 12, 16, 20, 24, 32, 48px`).

### 3.1 Breakpoint Architecture
- **Small Phone**: `< 640px` (`default`, tested at `375px` & `390px`)
- **Large Phone / Phablet**: `640px – 767px` (`sm:`)
- **Tablet**: `768px – 1023px` (`md:`)
- **Desktop (PC Shell activates)**: `1024px – 1279px` (`lg:` — Left Sidebar replaces Bottom Nav)
- **Wide Desktop (Split Calendar activates)**: `≥ 1280px` (`xl:` — Calendar Grid + Sticky Day Agenda side-by-side)

### 3.2 PC (Desktop `≥ 1024px`) vs. Mobile (`< 1024px`) Design System Matrix

| Dimension | PC / Desktop (`≥ 1024px`) | Mobile / Android App (`< 1024px`) |
| :--- | :--- | :--- |
| **Primary Navigation** | Left collapsible architectural rail (`252px` expanded / `68px` collapsed), left `3px` pine bar + soft tint | Fixed frosted bottom tab bar (`58px` + `env(safe-area-inset-bottom)`), 3 top-level tabs with pill icon indicator (`data-mobile-nav="true"`) |
| **Top Header** | `52px` sticky glass bar: Brand + divider + view title on left; segmented lang switch, guide, profile chip, logout on right | `52px` sticky glass bar: Compact emblem + current view title; minimal high-priority actions (overflow moved into Profile/More) |
| **Viewport Gutter (`--ms-gutter`)** | `20px` (`lg:px-5`), `16px` vertical (`lg:py-4`) | `8px–12px` (`px-2 sm:px-3`), `12px` vertical (`py-3`), `80px` bottom clearance (`pb-20`) for nav + FAB |
| **Content Max-Width** | Mindmap `max-w-7xl` (`1280px`); Project detail `max-w-4xl` (`896px` toggleable to full); Calendar `min(1100px, calc(100%-436px)) + 420px` | `100%` fluid single-column with zero horizontal overflow (`overflow-x: clip`) |
| **Card Padding (`--ms-card-pad`)** | `16px` (`p-4`) on content cards, `14px` (`p-3.5`) on dense board cards | `12px–14px` (`p-3` / `p-3.5`) with comfortable vertical gap (`10px–12px`) |
| **Primary Action Entry** | Inline top-right primary CTA button (`Button size="sm"` / `md`) | Draggable bottom-right FAB (`52×52px`, `DraggableFab`) above bottom nav + inline quick composer |
| **Modals & Sheets** | Centered floating dialog (`rounded-2xl`, `max-w-sm..5xl`, `max-h-[90vh]`, backdrop blur `3px`) | Full-viewport sheet (`h-full rounded-none`) or slide-up bottom sheet (`MobileDayBottomSheet`, `QuickAddBottomSheet`) with hardware back support |
| **Touch / Pointer Target** | Pointer target min `32px` height (`sm`), `38px` (`md`); hover states gated via `@media (hover: hover) and (pointer: fine)` | Touch target min **`44×44px`** (iOS) / **`48×48px`** (Android primary/FAB), min **`8px`** gap between adjacent buttons, `touch-action: manipulation` |
| **Input Height** | `34px–38px` compact crisp inputs (`py-1.5`–`py-2`) | **`≥ 44px`** comfortable touch inputs (`py-2.5`) with `≥ 16px` text |
| **Gestures & Alternatives** | Hover reveal for secondary settings, right-click context menu, drag-and-drop | Long-press context menus (`no-select-surface`), horizontal month swipe, edge swipe-back — **always paired with visible tap buttons** |
| **Information Density** | 4-column Mindmap swimlanes, 3–4 column Thought grid, inline Calendar + Agenda side panel | 1-column stacked swimlanes/cards, full-width Calendar grid + tap-to-open Day Bottom Sheet |

---

## 4. Border Radius & Elevation Scale

One consistent nesting hierarchy — **outer containers always carry a larger radius than inner elements** (`R_outer = R_inner + padding_step`).

| Level | Token | Radius | Border & Shadow (Light) | Border & Shadow (Dark) | Used For |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Micro / Badge** | `--ms-radius-xs` | `6px` (`rounded-md`) | `1px solid var(--ms-hairline)` · `none` | `1px solid #28342F` · `none` | Active segment pill, D-Day tag, count chip |
| **Control** | `--ms-radius-sm` | `8px` (`rounded-lg`) | `1px solid var(--ms-hairline)` · `0 1px 2px rgba(16,45,34,0.04)` | `1px solid #28342F` · `0 1px 2px rgba(0,0,0,0.28)` | Buttons (`sm`/`md`), inputs, dropdown items, filter tabs |
| **Sheet / Card** | `--ms-radius-md` | `12px` (`rounded-xl`) | `1px solid var(--ms-hairline)` · `0 1px 2px rgba(16,45,34,0.03)` | `1px solid #28342F` · `0 1px 3px rgba(0,0,0,0.38)` | Toolbars, project cards, thought cards, calendar grid, agenda panel |
| **Surface / Modal** | `--ms-radius-lg` | `16px` (`rounded-2xl`) | `1px solid var(--ms-hairline)` · `0 24px 60px -16px rgba(11,15,13,0.28)` | `1px solid #28342F` · `0 24px 60px -16px rgba(0,0,0,0.65)` | Desktop modals, Auth sheet, Quick Drop composer, mobile bottom sheet top corners |
| **Pill / FAB** | `--ms-radius-full` | `9999px` (`rounded-full`) | Semantic fill + soft drop shadow | Semantic fill + deeper drop shadow | Today date circle, notification unread dots, mobile FAB, mobile nav active indicator |

### Z-Index Scale
- `z-0`: Base canvas & grid cells
- `z-10`: Sticky inner headers / calendar spanning bars
- `z-20`: Desktop sidebar & calendar sticky mini-bar
- `z-30`: App sticky top header, mobile bottom nav, DraggableFab
- `z-40`: Dropdown menus (`LinkedProjectsHeaderControl`), popover menus
- `z-50`: Portaled Modals, Bottom Sheets, Toasts, Spotlight Tour

---

## 5. Component Shape & State Rules

### 5.1 Buttons (`Button.tsx`)
- **Shape**: `rounded-lg` (`8px`) for `sm` and `md`; `rounded-xl` (`12px`) for `lg`. Never mix full-pill primary buttons next to boxy secondary buttons in the same toolbar.
- **Responsive Heights**:
  - `sm`: Mobile `min-h-[38px]` (`px-3 py-1.5`) / PC `sm:min-h-[32px]`
  - `md`: Mobile `min-h-[44px]` (`px-4 py-2`) / PC `sm:min-h-[38px]`
  - `lg`: Mobile `min-h-[48px]` (`px-5 py-2.5`) / PC `sm:min-h-[44px]`
- **Hierarchy (One Primary CTA per visual zone)**:
  - `primary`: Solid Botanical Pine (`bg-forest-700 text-white`), reserved for the single main action (`새 프로젝트`, `일정 추가`, `메모 등록`, `로그인`).
  - `outline`: Crisp white sheet + hairline border (`bg-white border-ivory-300`), shifts to pine border/tint on hover.
  - `secondary`: Recessed mineral well (`bg-ivory-200 border-ivory-300`), for neutral supporting actions.
  - `ghost`: Borderless quiet control, reveals `bg-ivory-200/80` on hover.
  - `danger`: Solid Rose (`bg-rose-600 text-white`), spatially separated from safe actions.
- **States**:
  - Hover: Color/border shift (`150ms`), gated on fine pointers where transform/reveal applies.
  - Active/Press: Tactile `scale(0.98)` (`120ms`).
  - Focus: Instant `:focus-visible` 2px ring (`forest-600` / `rose-500`), never removed.
  - Disabled / Loading: `opacity-50`, `cursor-not-allowed`, spinner + explicit action verb (`처리 중...`), no scale bounce.

### 5.2 Inputs & Segmented Controls
- **Text Inputs / Selects / Textareas**: `bg-ivory-50 border border-ivory-300 rounded-lg` (or `rounded-xl` in forms), transitions to `bg-white border-forest-600 ring-2 ring-forest-600/15` on focus. Always keep visible labels above fields (never placeholder-only).
- **Segmented Controls** (Language switch, Mode filter, View switcher, Thought type selector): Recessed `bg-ivory-200/75 p-0.5 rounded-lg` track with an elevated `bg-white text-charcoal-900 font-bold shadow-[0_1px_2px_rgba(16,45,34,0.08)] rounded-md` active tab — keeps visual weight light instead of filling toolbars with heavy dark green bricks.

### 5.3 Cards & Visual Markers
- **Project Cards**: Crisp `rounded-xl` white sheet + `3px` left project color spine (`border-l-[3px]`) + `tabular-nums` D+day badge + quiet footer.
- **Thought Cards**: Crisp `rounded-xl` white sheet; pinned cards gain a subtle `border-gold-300 ring-1 ring-gold-200/70` brass accent; important cards gain `border-rose-300 bg-rose-50/25`.
- **Icons**: Strictly `lucide-react` SVG vectors (consistent `1.75–2px` stroke, `14px` / `16px` / `18px` / `20px` sizes). **No raw emojis as structural UI icons** (only user-chosen project identity emojis remain allowed).

---

## 6. Motion & Feedback Tokens

- **Standard Easing**: `--ms-ease: cubic-bezier(0.22, 1, 0.36, 1)` (strong ease-out).
- **Durations**:
  - Press / micro feedback: `120–150ms`
  - Hover / tab / segmented switch: `150–180ms`
  - Dropdown / modal / sheet enter: `200–240ms` (exit slightly faster: `150–180ms`)
- **Strict GPU Rule**: Animate `transform`, `opacity`, `color`, `background-color`, `border-color` only — never `transition: all`, never animate `width`/`height`/`top`/`left` on layout containers.
- **Accessibility**: Global `@media (prefers-reduced-motion: reduce)` fallback drops positional movement while preserving state legibility.
