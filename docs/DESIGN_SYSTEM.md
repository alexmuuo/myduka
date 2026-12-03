# MyDuka design system

One rule: **colours come from `src/styles/theme.css` and nowhere else.**
`scripts/check_theme.py` fails CI on any hex or `rgb()` colour outside that file.
Light is the default; `[data-theme="dark"]` redefines every token.

## Tokens (`src/styles/theme.css`)

| Group | Tokens | Use |
|---|---|---|
| Brand | `--primary`, `--primary-hover`, `--primary-light` | Buttons, links, active states. Text on a brand surface uses `--text-inverse`, never `white` (dark mode flips it). |
| Surfaces | `--background`, `--surface`, `--surface-secondary`, `--surface-hover`, `--surface-active` | Page, cards, hover and selected rows. |
| Text | `--text-primary`, `--text-secondary`, `--text-muted`, `--text-inverse` | Body, supporting, hints, on-brand. Muted and secondary meet WCAG AA on every surface above. |
| Borders and inputs | `--border`, `--border-strong`, `--input-border`, `--focus-ring` | Dividers, fields, keyboard focus. |
| Status | `--success`, `--warning`, `--danger`, `--info` and the matching `-bg` | Tags, alerts, badges. Use the pair (text colour on its `-bg`). |
| Sidebar | `--sidebar-background`, `--sidebar-text`, `--sidebar-text-active`, `--sidebar-hover`, `--sidebar-border` | Super Admin sidebar and any side navigation. |
| Shape and depth | `--radius-*`, `--shadow-*`, `--transition-*`, `--overlay` | Corners, elevation, modal backdrop. |

## Shared building blocks

- `AuthLayout` (`src/components/AuthLayout.jsx`): every sign-in style page (business admin, platform admin, cashier, staff invitation, business registration). Helpers: `AuthField`, `AuthInput`, `AuthSelect`, `PasswordInput`, `AuthAlert`. Buttons: `auth-submit`, `auth-secondary`.
- `SuperAdminShell` and `directory.jsx` (`Modal`, `Field`, table helpers): all Super Admin pages.
- `AdminNavbar`: the business admin menu (permission-aware); `CashierNavbar`; `PlatformHeader` and `PlatformFooter` for public pages; the shop navbar only under `/s/<slug>`.
- `RequirePermission`: wrap any admin route that needs a permission.

## Rules for new UI

1. Every form control has a label (`<label htmlFor>` or `aria-label`); axe in CI reports violations.
2. No horizontal scroll at 390 px wide; check the visual-report artifact from the "Visual and accessibility pass" CI job.
3. Honest UI: a button or toggle that does nothing is not shipped. If a feature is not available, say so in words.
4. Shop owners choose their storefront colours; the storefront keeps its own brand variables on purpose.

## Known gap

Button, card, table and modal styles are still written per page inside `<style>` blocks (using the tokens). Moving them into one shared stylesheet is a refactor best done with a person looking at the pages; it is tracked as item 2.2 in `WORK_PLAN.md`.
