# Stash Ideas design system

The tokens and components used by the landing page (`public/index.html`) and the planner (`public/app.html`). Use these values for any new page so it matches.

## Colour

Light is the default. Dark follows the system setting (`prefers-color-scheme`) on the landing page, and the planner has its own light/dark switch.

| Token | Light | Dark | Used for |
|---|---|---|---|
| `--bg` | `#F5F7FA` | `#121211` | Page background |
| `--panel` | `#FFFFFF` | `#1A1A18` | Cards, header, panels |
| `--border` | `#E3E8EF` | `#2D2D2A` | Hairlines and dividers |
| `--border-strong` | `#D3DAE4` | `#3B3B37` | Button outlines |
| `--text` | `#0A1A2F` | `#EEECE7` | Headings, primary text |
| `--text-2` | `#3C4B5F` | `#CBC8C1` | Body copy in lists |
| `--muted` | `#5A6B80` | `#9A968E` | Secondary text |
| `--faint` | `#8B98A9` | `#6F6C66` | Tertiary text, footer |
| `--accent` | `#1F75FE` | `#1F75FE` | Primary buttons, focus ring |
| `--accent-2` | `#1A62D6` | `#4A90FF` | Primary hover |
| `--accent-soft` | `#E8F1FF` | `#15233A` | Tags, step numbers |
| `--accent-text` | `#1A5FD0` | `#6AAEFF` | Accent text on soft fills |
| `--up` | `#0B8A5F` | `#5FCF8F` | Ticks, success |

Client colours (the swatches in the client form) are a separate set, so clients can be told apart: `#1F75FE`, `#0B8A5F`, `#B4572E`, `#84CC16`, `#FFFFFF`, `#C2185B`, `#FACC15`, `#1F2937`.

Status colours (Daily status page): Not started uses `--hover`; In progress `#DBEAFE` / `#1E3A8A`; Pending client `#FEF3C7` / `#92400E`; Done `#DCFCE7` / `#166534`; Blocked `#FEE2E2` / `#991B1B`.

Section switch (header and mobile bar): unselected `--muted`; selected `#2A2A2A` fill with `#E5E7EB` text.

Avoid violet and lavender in the page's own design.

## Type

- Family: **Newzine** (Regular 400, Medium 500, SemiBold 600), loaded from `/fonts/`. Fallback: `system-ui`.
- Body: 17px / 1.6 on the landing page, 15–16px in the planner.
- Headings: weight 500, line-height 1.1, tight letter-spacing (`-0.03em` to `-0.04em`).
- Hero: `clamp(38px, 6vw, 64px)`. Section titles: `clamp(28px, 3.6vw, 44px)`. Card titles: 22px.
- Small labels and tags: 13px, weight 500.

## Layout

- Content width: `.wrap` max 1180px, 24px side padding (equal left and right edges).
- Sections: about 72–88px vertical padding. One idea per section.
- Grids: 3 columns for points, 2 for who-it's-for cards, 1 below 760px (stacked).
- Breakpoints used: 380, 700, 760, 860px.

## Shape and depth

- Radius: 6px (small chips), 8–9px (controls), 12px (buttons), 16–18px (cards and screenshots), 22px (end panel), 999px (tags).
- Borders: 1px `--border`.
- Shadow: a soft two-layer shadow on screenshots (`0 1px 2px` + `0 24px 60px` at 4–10% navy); a lift shadow on card hover.

## Components

- **Button.** 46px tall (38px in the header), 20px side padding, 12px radius. `.btn.pri` is the filled accent button; `.btn` is outlined. Hover lifts 1px; press drops 1px and scales to 98%.
- **Card.** `--panel` background, 1px border, 18px radius, 30px padding. Hover lifts 2px with a soft shadow.
- **Tag.** Soft accent fill, accent text, 999px radius.
- **Check list.** Each item has a small green tick (`--up`), drawn with a rotated border.
- **Screenshot frame.** `.shot`: 1px border, 18px radius, a title-bar with three dots on desktop shots. Image zooms 2% on hover.
- **Section switch.** See Colour above.
- **Chip.** 26px tall, 13px radius, `--hover` fill; the remove button is a 20px circle.
- **Toggle.** Day/night switch (Uiverse component) in the header.

## Motion

- Hover and press: 150–200ms ease.
- Hero entrance: once on load, 600ms fade and 10px rise, staggered by 80ms.
- Everything is switched off under `prefers-reduced-motion`.
- No scroll-linked animation, parallax, tilt or looping effects.

## Imagery and copy

- Use real screenshots from the product (`/assets/shots/`). Every image has alt text. No captions under images.
- No placeholder addresses or phone numbers. Contact details use `.example` domains.
- Copy is short, plain and direct. Headings name the thing; buttons are a verb and an object ("Create your planner", "Get started").

## Accessibility

- Focus ring: 2px `--accent` with a 3px offset (`:focus-visible`).
- Body text contrast meets WCAG AA on both themes.
- Touch targets are at least 44px tall on phones.
