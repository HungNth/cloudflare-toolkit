---
version: alpha
name: Cloudflare Developer Docs (Nimbus)
slug: cloudflare-docs-nimbus
source: 'https://developers.cloudflare.com/'
extractedAt: '2026-11-30'
description: 'Utility-driven technical documentation and developer workspace design system led by neutral monochrome surfaces in Light and Dark modes, Cloudflare orange pill actions, bundled Inter Variable and JetBrains Mono Variable typography, hairline borders, and high-contrast accessible status indicators.'

colors:
  primary: '#ff5e1e'
  primaryOklch: 'oklch(68.7% 0.208 38.8)'
  primaryHover: '#ff7037'
  primaryHoverOklch: 'oklch(71.1% 0.188 40.4)'
  primaryPressed: '#d63c01'
  primaryPressedOklch: 'oklch(58.2% 0.198 36.1)'
  primaryForeground: '#fffbf5'
  primaryForegroundOklch: 'oklch(99% 0.009 78.3)'

  light:
    background: '#fcfcfc'
    backgroundOklch: 'oklch(99% 0 0)'
    foreground: '#181818'
    foregroundOklch: 'oklch(21% 0 0)'
    card: '#ffffff'
    cardOklch: 'oklch(100% 0 0)'
    muted: '#fafafa'
    mutedOklch: 'oklch(98.5% 0 0)'
    mutedForeground: '#737373'
    mutedForegroundOklch: 'oklch(55.6% 0 0)'
    proxyMuted: '#666666'
    proxyMutedOklch: 'oklch(51.0% 0 0)'
    accent: '#f4f4f4'
    accentOklch: 'oklch(96.7% 0 0)'
    surfaceSunken: '#f7f7f7'
    surfaceSunkenOklch: 'oklch(97.5% 0 0)'
    border: '#e4e4e4'
    borderOklch: 'oklch(92% 0 0)'
    borderStrong: '#d4d4d4'
    borderStrongOklch: 'oklch(87% 0 0)'
    link: '#be3c04'
    linkOklch: 'oklch(55.05% 0.178 37.3)'
    linkHover: '#9a2f03'
    info: '#0050b5'
    infoOklch: 'oklch(45.6% 0.174 258.7)'
    infoMuted: '#eff4fd'
    infoMutedOklch: 'oklch(96.6% 0.013 262.4)'
    success: '#006121'
    successOklch: 'oklch(42.9% 0.126 147.4)'
    successMuted: '#eff8f1'
    successMutedOklch: 'oklch(97.0% 0.013 152.6)'
    warning: '#944500'
    warningOklch: 'oklch(48.4% 0.126 51.3)'
    warningMuted: '#fbf5ec'
    warningMutedOklch: 'oklch(97.2% 0.014 78.3)'
    danger: '#a9131f'
    dangerOklch: 'oklch(47.0% 0.180 25.0)'
    dangerMuted: '#fef0ee'
    dangerMutedOklch: 'oklch(96.6% 0.015 27.3)'
    focusRing: '#181818'
    focusRingOklch: 'oklch(20.9% 0 0)'

  dark:
    background: '#141414'
    backgroundOklch: 'oklch(19.2% 0 0)'
    foreground: '#f0e3de'
    foregroundOklch: 'oklch(92.5% 0.016 42.4)'
    card: '#0f0f0f'
    cardOklch: 'oklch(16.8% 0 0)'
    muted: '#252525'
    mutedOklch: 'oklch(26.4% 0 0)'
    mutedForeground: '#a1a1a1'
    mutedForegroundOklch: 'oklch(70.8% 0 0)'
    proxyMuted: '#a1a1a1'
    proxyMutedOklch: 'oklch(70.8% 0 0)'
    accent: '#262626'
    accentOklch: 'oklch(26.9% 0 0)'
    surfaceSunken: '#070707'
    surfaceSunkenOklch: 'oklch(13% 0 0)'
    border: '#2a2a2a'
    borderOklch: 'oklch(28.5% 0 0)'
    borderStrong: '#404040'
    borderStrongOklch: 'oklch(37.1% 0 0)'
    link: '#ff7037'
    linkOklch: 'oklch(71.1% 0.188 40.4)'
    linkHover: '#ff8f61'
    info: '#79b1f9'
    infoOklch: 'oklch(75.1% 0.120 255.2)'
    infoMuted: '#09111e'
    infoMutedOklch: 'oklch(17.7% 0.030 259.7)'
    success: '#69ba7c'
    successOklch: 'oklch(72.1% 0.121 150.1)'
    successMuted: '#08140b'
    successMutedOklch: 'oklch(17.6% 0.026 151.3)'
    warning: '#dcaf61'
    warningOklch: 'oklch(77.9% 0.110 79.8)'
    warningMuted: '#1a1207'
    warningMutedOklch: 'oklch(18.9% 0.024 75.0)'
    danger: '#f07f77'
    dangerOklch: 'oklch(72.1% 0.140 25.3)'
    dangerMuted: '#1b0a09'
    dangerMutedOklch: 'oklch(17.1% 0.030 24.4)'
    focusRing: '#f0e3de'
    focusRingOklch: 'oklch(92.5% 0.016 42.4)'

typography:
  stacks:
    sans: '"Inter Variable", "Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'
    sansFeatures: '"cv02", "cv03", "cv04", "cv11"'
    mono: '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, "Cascadia Code", "Source Code Pro", Menlo, Consolas, monospace'
  h1:
    fontFamily: '{typography.stacks.sans}'
    fontSize: 35px
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: '-0.025em'
  h2:
    fontFamily: '{typography.stacks.sans}'
    fontSize: 20.8px
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: '-0.015em'
  h3:
    fontFamily: '{typography.stacks.sans}'
    fontSize: 17.6px
    fontWeight: 600
    lineHeight: 1.35
    letterSpacing: '-0.01em'
  body:
    fontFamily: '{typography.stacks.sans}'
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: '0em'
  ui:
    fontFamily: '{typography.stacks.sans}'
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: '0em'
  ui-medium:
    fontFamily: '{typography.stacks.sans}'
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: '0em'
  nav:
    fontFamily: '{typography.stacks.sans}'
    fontSize: 13px
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: '0em'
  nav-active:
    fontFamily: '{typography.stacks.sans}'
    fontSize: 13px
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: '0em'
  table-header:
    fontFamily: '{typography.stacks.sans}'
    fontSize: 13px
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: '0em'
  sidebar-label:
    fontFamily: '{typography.stacks.sans}'
    fontSize: 11px
    fontWeight: 500
    lineHeight: 1.3
    letterSpacing: '0.05em'
    textTransform: 'uppercase'
  badge:
    fontFamily: '{typography.stacks.sans}'
    fontSize: 11px
    fontWeight: 600
    lineHeight: 1
    letterSpacing: '0.08em'
    textTransform: 'uppercase'
  mono:
    fontFamily: '{typography.stacks.mono}'
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: '0em'

rounded:
  sm: 4px
  md: 6px
  lg: 8px
  xl: 12px
  pill: 9999px

shadows:
  xs: '0 1px 2px rgba(0, 0, 0, 0.05)'
  sm: '0 1px 2px rgba(0, 0, 0, 0.04)'
  md: '0 1px 3px rgba(0, 0, 0, 0.06), 0 1px 2px rgba(0, 0, 0, 0.04)'
  lg: '0 4px 12px rgba(0, 0, 0, 0.08), 0 2px 4px rgba(0, 0, 0, 0.04)'
  darkLg: '0 4px 12px rgba(0, 0, 0, 0.4), 0 2px 4px rgba(0, 0, 0, 0.2)'

spacing:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 40px
  headerHeight: 56px
  sidebarWidth: 224px
  contentMaxWidth: 1536px

components:
  button-primary:
    backgroundColor: '{colors.primary}'
    hoverBackgroundColor: '{colors.primaryHover}'
    pressedBackgroundColor: '{colors.primaryPressed}'
    textColor: '{colors.primaryForeground}'
    borderColor: 'transparent'
    rounded: '{rounded.pill}'
    shadow: '{shadows.xs}'
    height: '36px (standard), 40px (Vault primary CTA)'
  button-outline:
    backgroundColor: 'card'
    hoverBackgroundColor: 'accent'
    borderColor: 'border'
    hoverBorderColor: 'borderStrong'
    textColor: 'foreground'
    rounded: '{rounded.pill}'
    shadow: '{shadows.xs}'
    height: '36px (standard), 24px (compact xs Copy)'
  button-ghost:
    backgroundColor: 'transparent'
    hoverBackgroundColor: 'accent'
    textColor: 'foreground'
    rounded: '{rounded.lg}'
    height: '36px'
  button-icon:
    backgroundColor: 'transparent'
    hoverBackgroundColor: 'accent'
    textColor: 'mutedForeground -> foreground'
    rounded: '{rounded.lg}'
    size: '36px (icon-lg), 32px (icon), 28px (icon-sm), 24px (icon-xs)'
  input-default:
    backgroundColor: 'card'
    borderColor: 'border'
    focusBorderColor: '{colors.primary}'
    textColor: 'foreground'
    placeholderColor: 'mutedForeground'
    rounded: '{rounded.md}'
    height: '36px'
  header-shell:
    backgroundColor: 'card / 80%'
    backdropFilter: 'blur(16px)'
    borderBottomColor: 'border'
    height: '56px'
    position: 'sticky top-0'
  sidebar-shell:
    backgroundColor: 'background'
    borderRightColor: 'border'
    width: '224px (desktop)'
    position: 'sticky top-14'
  sidebar-link:
    rounded: '{rounded.lg}'
    height: '36px'
    padding: '4px 12px'
    typography: '{typography.nav}'
    activeBackgroundColor: 'accent'
    activeTypography: '{typography.nav-active}'
  card-panel:
    backgroundColor: 'card'
    borderColor: 'border'
    rounded: '{rounded.xl}'
    padding: '16px – 24px'
  data-table:
    containerBackgroundColor: 'card'
    containerBorderColor: 'border'
    containerRounded: '{rounded.xl}'
    headerBackgroundColor: 'muted'
    headerTypography: '{typography.table-header}'
    stripedEvenRowBackgroundColor: 'accent (when rows >= 5)'
  alert-banner:
    dangerBackgroundColor: 'dangerMuted'
    dangerTextColor: 'danger'
    noticeBackgroundColor: 'muted'
    borderColor: 'border'
    rounded: '{rounded.lg} / {rounded.xl}'
---

**Overview**

Cloudflare Developer Docs (`https://developers.cloudflare.com/`) runs on the **Nimbus** design system: a crisp, neutral monochrome utility shell accented sparingly by Cloudflare orange (`#ff5e1e`). Unlike consumer SaaS templates or the marketing homepage, Nimbus separates structure from content using pure neutral surfaces (`#fcfcfc` / `#ffffff` in Light; `#141414` / `#0f0f0f` in Dark with zero chroma) and hairline borders (`#e4e4e4` in Light; `#2a2a2a` in Dark), while reserving warm `#f0e3de` for Dark mode body/heading ink and `#ff5e1e` for primary pill CTAs and active highlights.

Key Characteristics:

- Keep page backgrounds slightly tinted off pure black/white (`#fcfcfc` Light, `#141414` Dark) so crisp `card` surfaces (`#ffffff` Light, `#0f0f0f` Dark) and `muted` table headers (`#fafafa` Light, `#252525` Dark) stand out cleanly with `1px` borders.
- Pair local `Inter Variable` (with OpenType features `cv02`, `cv03`, `cv04`, `cv11`) for UI with `JetBrains Mono Variable` for technical identifiers, hostnames, and record content.
- Use `rounded-full` pills without black borders for main action buttons (primary orange CTA `#ff5e1e` with `#fffbf5` warm white ink, outline buttons on `card`), while keeping `rounded-lg` (`8px`) on icon buttons, compact inline buttons, and sidebar links, `rounded-xl` (`12px`) on cards/tables/dialogs, and `rounded-md` (`6px`) on inputs/selects.
- Use translucent blurred sticky navigation (`56px` height) and a docked full-height left sidebar (`224px` wide with a `border-r` divider) pinned to the viewport edges on desktop, keeping content readable inside a capped workspace on the right.

**Colors**

Nimbus defines colors in OKLCH on `developers.cloudflare.com`; the extension uses matching exact sRGB hex tokens so computed `rgb(...)` values are deterministic and accessible across Light and Dark modes.

Brand & Action

- `primary` `#ff5e1e` (`oklch(68.7% 0.208 38.8)`): core Cloudflare orange for primary pill buttons and selected controls.
- `primaryHover` `#ff7037` (`oklch(71.1% 0.188 40.4)`): bright orange hover state for primary actions.
- `primaryPressed` `#d63c01`: active/pressed state for primary buttons.
- `primaryForeground` `#fffbf5` (`oklch(99% 0.009 78.3)`): warm white label on orange CTAs (matching live Docs without black button borders).
- `link`: `#be3c04` (`oklch(55.05% 0.178 37.3)`) in Light mode and `#ff7037` (`oklch(71.1% 0.188 40.4)`) in Dark mode (`linkHover` `#9a2f03` Light / `#ff8f61` Dark) so links and `Proxied` indicators maintain `>= 4.5:1` contrast against both `card` and `accent` surfaces.

Surfaces & Borders

- Light surfaces: `background` `#fcfcfc`, `card` `#ffffff`, `muted` `#fafafa`, `accent` `#f4f4f4`, `surfaceSunken` `#f7f7f7`, `border` `#e4e4e4`, `borderStrong` `#d4d4d4`.
- Dark surfaces: `background` `#141414`, `card` `#0f0f0f`, `muted` `#252525`, `accent` `#262626`, `surfaceSunken` `#070707`, `border` `#2a2a2a`, `borderStrong` `#404040`.

Text & Semantic Status

- Light text & status: `foreground` `#181818`, `mutedForeground` `#737373`, `proxyMuted` `#666666` (`DNS only` indicator ensuring `>= 4.5:1` contrast even on `accent` `#f4f4f4` striped rows), `info` `#0050b5` (`infoMuted` `#eff4fd`), `success` `#006121` (`successMuted` `#eff8f1`), `warning` `#944500` (`warningMuted` `#fbf5ec`), `danger` `#a9131f` (`dangerMuted` `#fef0ee`).
- Dark text & status: `foreground` `#f0e3de` (warm ink matching Docs dark mode), `mutedForeground` `#a1a1a1`, `info` `#79b1f9` (`infoMuted` `#09111e`), `success` `#69ba7c` (`successMuted` `#08140b`), `warning` `#dcaf61` (`warningMuted` `#1a1207`), `danger` `#f07f77` (`dangerMuted` `#1b0a09`).
- Focus ring: solid `2px` outline using `--foreground` (`#181818` Light / `#f0e3de` Dark) with `2px` offset (`>= 3:1` contrast).

**Typography**

Bundle `@fontsource-variable/inter` and `@fontsource-variable/jetbrains-mono` locally with the extension so rendering matches `developers.cloudflare.com` offline without CDN requests, with `system-ui` and `ui-monospace` fallbacks. Enable `font-feature-settings: "cv02", "cv03", "cv04", "cv11"` on the root sans stack.

| Role              | Family                  | Size   | Weight  | Line-height | Letter-spacing |
| ----------------- | ----------------------- | -----: | ------: | ----------: | -------------: |
| `h1`              | Inter Variable          | 35px   | 600     | 1.20        | -0.025em       |
| `h2`              | Inter Variable          | 20.8px | 600     | 1.30        | -0.015em       |
| `h3`              | Inter Variable          | 17.6px | 600     | 1.35        | -0.01em        |
| `body`            | Inter Variable          | 16px   | 400     | 1.50        | 0em            |
| `ui` / `ui-medium`| Inter Variable          | 14px   | 400–500 | 1.40        | 0em            |
| `nav` / `table-hd`| Inter Variable          | 13px   | 500–600 | 1.40        | 0em            |
| `sidebar-label`   | Inter Variable          | 11px   | 500     | 1.30        | +0.05em (CAPS) |
| `badge`           | Inter Variable          | 11px   | 600     | 1.00        | +0.08em (CAPS) |
| `mono`            | JetBrains Mono Variable | 14px   | 400     | 1.50        | 0em            |

**Layout & Elevation**

- Full-width header (`56px` / `3.5rem`) sticks to top (`z-30`) with `card` at `80%` opacity + `backdrop-blur-lg` and a `border-b` hairline.
- Desktop options workspace places a sticky `224px` (`14rem`) left sidebar (`border-r`) flush against the left edge and a flexible `<main>` column on the right whose inner workspace caps at `1536px` (`max-w-screen-2xl`) and centers comfortably on ultra-wide screens.
- Narrow viewports (`< 768px`) collapse the sidebar cleanly above `<main>` without horizontal page overflow; table horizontal scrolling stays inside the table region.
- Depth is border-led: flat `card` panels (`12px` radius, `1px` border), `shadow-xs` on pill buttons, and restrained `shadow-lg` only on floating overlays (menus, comboboxes, popovers, dialogs).

**Components**

- **Brand lockup (`CLOUDFLARE` + `TOOLKIT`)**: Unmodified `49:22` orange cloud SVG (`#FF5E1F` and `#FF9911`) followed by bold uppercase `CLOUDFLARE` text and a small bordered uppercase `TOOLKIT` badge (`11px`, `border-strong`, `6px` radius) mirroring `CLOUDFLARE` `DOCS`, static/non-interactive and accessible as `Cloudflare Toolkit`.
- **Buttons**: Primary, outline, secondary, and destructive buttons use `rounded-full` pills (`40px` for hero/Vault CTAs, `36px` standard); icon buttons and compact inline controls (`xs`/`sm`/`icon*`, including `24px` nameserver Copy) keep `rounded-lg` (`8px`). Primary buttons have no dark border.
- **Inputs & Selects**: `36px` height, `6px` radius (`rounded-md`), `card` surface, `1px` `border` shifting to primary highlight on focus plus solid `2px` focus ring.
- **Sidebar Navigation**: Uppercase `11px` muted `WORKSPACE` section label (`opacity` / muted-foreground keeping AA legibility), `36px` borderless `8px`-radius links with `accent` background and semibold ink on the active item (`aria-current="page"`), and `Lock vault` separated below by a horizontal divider.
- **Tables**: `12px`-radius `card` wrapper with `border`, `muted` `13px` semibold `<thead>`, `divide-y` rows, and alternating `accent` row striping applied to even rows when a table contains 5 or more rows.
- **Alerts & Banners**: Use semantic `dangerMuted` background with `danger` text and subtle border for errors, and `muted` background with `border` for status/bulk action bars.

**Motion**

Use the same short transitions on Vault screens and in the Toolkit dashboard in both themes. Buttons, links, and menu items ease into their hover colors. Keyboard focus indicators appear immediately. When the system requests reduced motion, show the final state of every interaction immediately.

In the add, edit, bulk edit, and import record dialogs, slide the Proxy status switch thumb for about 150 ms and transition the cloud between gray and orange. Update the label and accessible switch state as soon as the user toggles it. When the user expands or collapses the Domain status card, animate the setup guidance to its new height over about 180 ms and rotate the chevron in sync.

On dashboard navigation, fade in the incoming page content over about 150 ms. Keep the header and sidebar steady. Record searches, checkbox selections, and data refreshes update the current table in place. Locking the Vault removes protected content immediately.

Fade dialogs and menus in and out briefly. Show inline notices where the action took place and fade them in when they appear. Announce errors immediately to screen readers. Nameserver copy feedback stays on the button and follows the existing two-second timing.

**Do's and Don'ts**

- Do keep light and dark neutrals pure monochrome (`#fcfcfc`/`#ffffff`/`#f4f4f4`/`#e4e4e4` Light; `#141414`/`#0f0f0f`/`#262626`/`#2a2a2a` Dark with `#f0e3de` ink) while relying on `link`, `success`, `warning`, and `danger` tokens for meaning.
- Do ensure all links, `Proxied` cloud/labels, status labels, error messages, and table cells pass `>= 4.5:1` contrast (including against `accent` striped rows) and focus outlines pass `>= 3:1`.
- Do not add black borders to `#ff5e1e` primary buttons, decorative Docs hero graphics, dotted side rails, or marketing-only modules.
- Do not strip borders from cards/inputs or widen inputs above compact `36px` Docs control height outside `40px` primary Vault CTAs and `24px` Copy buttons.

**Chrome Extension**

- Use the unmodified Cloudflare cloud mark (`49:22`, `#FF5E1F` and `#FF9911`) for extension branding: static square transparent-background PNG icons (`16`, `32`, `48`, and `128px`) with light horizontal padding (~6%) for Chrome, the SVG mark as the options page tab favicon, and a static non-interactive brand lockup showing the cloud mark, bold uppercase `CLOUDFLARE`, and bordered uppercase `TOOLKIT` badge (accessible as `Cloudflare Toolkit`) with a `20px`-tall cloud in the options header across Vault screens and the Toolkit dashboard.
- Use the Cloudflare Docs Nimbus treatment across Vault screens and the Toolkit dashboard: bundle `Inter Variable` (with OpenType features `cv02`, `cv03`, `cv04`, `cv11`) and `JetBrains Mono Variable` locally with system fallbacks (`system-ui`, `ui-monospace`). Keep page canvas on `background` (`#fcfcfc` Light / `#141414` Dark), cards/tables/dialogs/inputs on `card` (`#ffffff` Light / `#0f0f0f` Dark), and hairlines on `border` (`#e4e4e4` Light / `#2a2a2a` Dark).
- Use pill (`rounded-full`) CTA buttons without black borders: primary `#ff5e1e` (`#ff7037` hover, `#d63c01` pressed) with `#fffbf5` warm white text, and outline on `card` with `border` (`hover:bg-accent hover:border-border-strong`). Keep `8px` (`rounded-lg`) corners on icon buttons, compact buttons (`24px` nameserver Copy), ghost triggers, and sidebar items; keep `12px` (`rounded-xl`) corners on cards, tables, and dialogs, and `6px` (`rounded-md`) corners on inputs and selects. Adopt Docs control heights: `40px` for Vault primary CTAs, `36px` for standard dashboard buttons, inputs, selects, and sidebar links, and `24px` for nameserver Copy buttons. Ensure solid `2px` focus outlines (`#181818` Light / `#f0e3de` Dark, `>= 3:1` contrast) and `>= 4.5:1` text/status/link contrast across both Light and Dark themes (using `#be3c04` Light and `#ff7037` Dark for links and `Proxied`).

Clicking the Chrome toolbar icon focuses an existing Toolkit tab and preserves its current page and any form edits. If no Toolkit tab is open, it opens one. A new Vault shows **Create vault** and focuses the first **Vault password** field. A locked Vault shows **Unlock vault** and focuses **Vault password** when its screen appears or the toolbar returns to that tab. An open Vault dialog keeps keyboard focus. Use the same theme and shadcn Base UI for this workspace. The **Domains** table shows **Domain**, **Status** (matching the **Domain status** card's **Active**, **Pending**, capitalized other statuses, **Paused** badge, or `—` fallback), **Cloudflare account**, and the management email entered for the connection, so users can scan zone state and verify where they are about to make a change.

Use a full-width sticky `56px` blurred options header (`bg-card/80 backdrop-blur-lg border-b`) spanning the viewport. When unlocked, pair a sticky `224px` left sidebar (`border-r`) pinned to the left edge with a right-hand workspace capped at `1536px` across **Domains**, **Connections**, **Settings**, and **DNS Records**. Group the sidebar navigation under an uppercase `WORKSPACE` label, order links **Domains**, **Connections**, **Settings** with borderless `bg-accent` active states, separate **Lock vault** below a divider, move navigation above the content on narrow screens, and keep horizontal scrolling inside the records table. Style **Domains** and **DNS Records** tables with `bg-muted` `13px` semibold headers and alternating `bg-accent` row striping on even rows whenever a table displays 5 or more rows.

On **Settings**, offer **System**, **Dark**, and **Light** in the Appearance section. Remember one preference per Chrome profile and update all open Toolkit views immediately, including Vault screens. **System** is the default and follows changes to the system appearance while the extension is open. Use pure neutral Nimbus charcoal surfaces in dark mode (`#141414` canvas, `#0f0f0f` cards, `#252525` muted headers, `#262626` accents, `#f0e3de` warm foreground). Brighten status text and links for dark surfaces and use semantic danger tokens on muted backgrounds for error banners and destructive outlines.

Place a **Theme** icon button (`8px` radius) at the right of each header, including Vault setup and unlock. Use a monitor for **System**, a moon for **Dark**, and a sun for **Light**. Open a keyboard-accessible menu with a checkmark beside the saved preference. A dark system appearance keeps **System** checked when that is the saved preference.

Between **Appearance** and **Toolkit backup**, place a **Vault password** section with a **Change vault password** button. Its dialog asks for the current password, the new password, and confirmation of the new password. Verify the current password even when the Vault is unlocked. Require at least 12 characters for the new password, a different value from the current password, and an exact confirmation match. Before submission, explain that existing backup files still require the password used to export them. Future exports use the new password.

After a successful change, keep the Vault unlocked across open Toolkit tabs and preserve their current pages, selections, and unsaved edits. Keep all saved Connections and their API tokens. Require the new password at the next unlock. Canceling or failing to save preserves the previous password, Vault contents, and session.

On **Settings**, place **Export backup** and **Restore from backup** in the **Toolkit backup** section. Ask for the current Vault password again before downloading an encrypted backup. To restore into an existing Vault, open the backup with its password and show the counts of saved and incoming Connections. Warn that all open dashboard tabs will return to **Domains** and lose unsaved edits and row selections. Focus **Cancel** when the confirmation opens and require the destination Vault password to **Replace vault**. Keep that password for future unlocks.

On Vault setup, center the `max-w-lg` card (`rounded-xl bg-card border`) inside the Docs header shell and offer **Restore from backup** beside the setup flow. Ask for the Toolkit backup file and its Vault password in one dialog. Use the backup password for future unlocks on the new profile.

A successful restore starts a new unlocked Vault session and returns all open dashboard tabs to **Domains**, where they show the domains accessible through the restored Connections. If the file is unreadable, a password is incorrect, or the restore fails or is canceled, preserve the current Vault, preferences, session, and work in other tabs.

Show each zone once. If several connections can reach it, show their management emails and let the user choose a connection when opening the domain. Keep the selected email and Cloudflare account name visible on the DNS Records page. Show permission or token errors beside the affected connection so users can still work with other accounts.

Keep the current dashboard page in each tab's URL. Reloading **Connections** or **Settings** reopens that page. Reloading **DNS Records** returns to the same zone through the selected connection. A browser reload closes open dialogs and discards unsaved edits. Browser Back and Forward follow that tab's page history. Opening the dashboard from its base URL or unlocking after **Lock vault** starts at **Domains**.

If the Connection was removed or the zone is confirmed unavailable through it, discard its cached records for that Connection, return to **Domains**, and explain why. Let the user choose another Connection. On a temporary network failure during the initial load, keep the current destination and offer **Retry**.

Place **Sort by** above the Domains table. Default to **Domain A–Z** and remember the user's choice on this Chrome profile. **Cloudflare account** and **Management email** each sort alphabetically, then by domain name. For a domain with several management emails, sort by the first email alphabetically and display all of them.

Give the table independent account and management email filters, initially **All accounts** and **All emails**. When both are set, show domains that match both. Let users clear either filter or both together. Preserve the filters when returning from DNS Records and reset them when the Toolkit dashboard reopens.

Filtering by email keeps all management emails visible on each matching domain. Opening a domain with several connections still prompts the user to choose among them. When distinct Cloudflare accounts share a name, append enough trailing characters of their account IDs to distinguish them in the account filter, table, and search results.

Offer **Search domains** on both Domains and DNS Records. Match part of a domain name across all loaded domains, including those outside the table filters. Show the domain name, Cloudflare account, and management email information in each result. A click or Enter opens DNS Records for a domain with one connection. For a domain with several connections, open **Choose a connection**. Clear the search after the user selects a domain.

Trim surrounding whitespace and ignore letter case when matching names. Rank exact matches first, followed by names starting with the query, then other names containing it. The up and down arrow keys move through results, Enter selects a result, and Escape closes the list.

While a DNS add, edit, or delete dialog is open, keep focus in it until the user finishes or cancels the action. Selected record checkboxes alone allow an immediate domain switch. Clear the record selection when the user leaves the domain.

In **Add Cloudflare connection**, list **Account API Token** first and select it by default. In **Replace token**, start with the connection's saved token type. In both dialogs, trim surrounding whitespace and update **Token type** as the user enters a token. Select **Account API Token** for `cfat_` and **User API Token** for `cfut_`. Use the recognized type when saving. For a token with an unrecognized prefix, use the user's selection.

Selecting a domain opens its **DNS Records** table. Show every record type. Offer single-record create, edit, and delete for A, AAAA, CNAME, MX, and TXT. Show fields relevant to the selected type, such as priority for MX and proxy status for eligible address records. The single-record delete confirmation identifies the domain, account, selected management email, record type, name, and current value.

When the user reopens a domain through the same Connection in the same dashboard tab, reuse its DNS records for 60 seconds from the last successful full read. After that, load the records again on the next visit. Apply each confirmed record addition, edit, or deletion to both the table and that saved list. If Cloudflare rejects the change, show the error and preserve the records.

After a confirmed DNS change in the Toolkit, mark all other cached lists for that zone as stale across dashboard tabs and Connections. Preserve the displayed table, selection, and open drafts in those tabs. Fetch fresh records through the selected Connection when the user next opens or refreshes that domain, even within the 60-second window.

On **DNS Records**, use the existing **Refresh domain** button to fetch the open domain's status and DNS records through the selected Connection, even within those 60 seconds. Preserve the search query and keep surviving, visible rows selected. On **Domains**, keep **Refresh domains** for the full catalog.

If a network failure interrupts a manual refresh, keep the last loaded records, search query, and selection visible. Show the refresh error and let the user retry with the same **Refresh domain** button.

Each time a domain opens, use its latest **Domain status** to set the initial state of the setup card. Collapse it for **Active** and expand it for other statuses so setup guidance is visible. If **Refresh domain** changes the status from **Pending** to **Active**, collapse the card. If the status stays the same, preserve the user's expanded or collapsed view.

Group domain actions in an overflow menu in the **Domain status** card header. **Pause Cloudflare** opens a confirmation that names the domain and explains that web traffic will go directly to the origin, bypassing Cloudflare's proxy and WAF. Once Cloudflare confirms the pause, display **Paused** alongside the activation status and offer **Resume Cloudflare** in the same menu. Resume takes one click. Preserve each record's configured proxy setting.

Place **Remove from Cloudflare** last in the menu and use the danger color. Its dialog names the domain and Cloudflare account and warns that DNS resolution can fail if the registrar still points to Cloudflare nameservers. When the domain has records, offer the full `<domain>.txt` export in this dialog regardless of the current search or selection. Export is optional. Omit the offer when the domain is confirmed empty. If checking the records or exporting fails, keep the dialog open with the error, **Retry**, and **Continue without export**. Require that explicit choice to bypass the error. For typed confirmation prompts, wrap the required confirmation string in straight double quotes (`Type "<domain>" to confirm removal`, `Type "DELETE" to confirm`) using standard label typography and match the unquoted input. Enable the removal button only when the entered name matches the domain. Clicking it submits the removal.

Use the selected Connection for each action with either token type. If Cloudflare reports insufficient zone permissions, identify the required **Zone Write** permission and let the user choose another Connection. After confirmed removal, return to **Domains** and remove all catalog entries and cached records for that Zone ID. If a mutation's outcome is unknown, show that uncertainty and use the existing **Refresh domain** action to reconcile the state before offering a retry. A failed refresh or loss of access leaves the outcome unconfirmed.

Place **Search DNS records** directly above the table. As the user types, show records in the open domain whose **Type**, **Name**, or **Content** contains the query. Trim surrounding whitespace, ignore letter case, and match the full field value even when the cell displays an ellipsis. Keep the query after edits and deletes, and update the results to reflect the change. Provide a clear button to show all records again. Start with an empty query when switching domains.

Reloading the tab restores the open domain and its record search query with all checkboxes cleared. If the domain contains records but none match, show **No matching DNS records** and a **Clear search** button. When the domain has no records, show the existing empty-domain message.

Keep the status and **Refresh domain** visible in either state. Make the status row a keyboard-accessible toggle with a chevron and keep the refresh action separate. Use green (`success`) for **Active** and amber (`warning`) for **Pending**. Use darker shades in Light and brighter shades in Dark. Use the default text color for other statuses.

In the expanded card, give each assigned Cloudflare nameserver a **Copy** button with a 24px height and 12px text. After copying the exact hostname, show **Copied** for two seconds in the current theme's green status color. Keep the button width fixed across both labels. If the clipboard write fails, show a copy error.

Give **Type** a fixed width of 112px and display each record type on one line. Give **Name** 26% of the DNS Records table width and **Content** 18%. Display both cells on one line and use a trailing ellipsis when the text overflows, including for multiline TXT content. Allow users to open a truncated cell by click or keyboard to read and select the full original text in a popover. Provide a **Copy** action that receives focus when opened by keyboard and copies the original value. Support every record type, including read-only rows. Escape dismisses the popover. Opening it preserves the row height.

Use the table's normal text size for **Name** and **Content**, with `JetBrains Mono Variable` monospace for both values. In the read-only **Proxy status** column, pair a gray cloud with **DNS only** and an orange cloud (`link`) with **Proxied**. Show a dash for record types such as MX and TXT that do not support proxying.

Use the same cloud icons, colors, and labels in the add, edit, bulk edit, and import record dialogs. For a single proxy state, group the switch, cloud, and label into one click target. Give the switch a visible keyboard focus indicator and support Space to toggle it. Apply the change when the user saves.

Offer **Import and Export** on the DNS Records page for the open domain. In the setup guidance for a **Pending** domain, direct users to this control to import existing records before changing nameservers at their registrar. The same control is available on an **Active** domain.

**Export** downloads the full Cloudflare zone file as `<domain>.txt`, regardless of row selection. For **Import**, let the user choose a zone file and review **Proxy imported DNS records** using the shared **Proxy status** toggle switch (`Proxied` / `DNS only`, defaulting to **Proxied**) before submitting. A record's explicit `cf-proxied` tag takes precedence over this choice. After import, refresh the table and show the parsed and added counts when Cloudflare returns them.

Use a header checkbox to select all records shown by the current search. Show its indeterminate state when only some of those records are selected. When the query changes, keep the checkmarks on records still shown and deselect any records the search hides. Clear the selection when the user leaves the domain. Show **Edit n records** and **Delete n records** when the selection is nonempty. Count proxy-eligible records for **Edit** and all selected records for **Delete**. Disable **Edit** when the selection contains no eligible records.

Start the bulk edit dialog with a switch showing the shared **Proxy status** when eligible records agree. When they differ, show **Mixed** and two labeled cloud icons so the user can explicitly choose **Proxied** or **DNS only** before saving. The bulk delete dialog identifies the domain, account, and record count and requires typing `DELETE`, prompted as `Type "DELETE" to confirm`.

After a confirmed bulk change, update the table, clear the selection, and show how many records changed. Keep the selection when Cloudflare rejects a batch. If Cloudflare reports a plan limit, ask the user to select fewer records. If the outcome is unknown, ask the user to reload the records before retrying.

**Public landing page**

Carry the Nimbus visual language into a single English page. Use the existing brand mark, Inter Variable, neutral Light and Dark surfaces, hairline borders, and brief hover transitions. Keep keyboard focus visible and honor reduced motion. Reflow the header and feature sections on narrow screens without horizontal page scrolling.

Place the Cloudflare Toolkit brand at the left of the header. Place the Theme menu and a GitHub icon link to the repository at the right. Default to **System** and follow live changes in the operating system appearance. Offer **System**, **Dark**, and **Light** in a keyboard-accessible menu. Mark the selected preference and remember it on this browser.

Use the hero to introduce the Chrome extension and show a **Download for Chrome** pill with the published version beside it. Use Cloudflare orange (`#ff5e1e`, `#ff7037` hover, `#eb4d0f` pressed) with dark neutral ink (`#141414`) for the CTA label so every interactive state stays at `>= 4.5:1` contrast. When the latest stable GitHub Release includes the Chrome ZIP, display its tag as the version and link directly to the latest ZIP. Before a downloadable release exists, show **First release coming soon** in place of the download control.

Follow the hero with **Domains**, **DNS Records**, **Connections**, and **Vault & Backup**. Pair each section with a representative screenshot from `docs/screenshots` and a short description. Preserve the screenshot proportions on the page and let visitors open the full-resolution original.
