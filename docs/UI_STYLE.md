# UI style

The interface uses an ink-slate shell, off-white workspace and indigo actions. All assets are local,
fonts come from the operating system, and icons are inline SVG. No package or runtime dependency was added.

## Tokens

`frontend/style.css` owns the shared CSS custom properties. Its default palette is light;
`prefers-color-scheme: dark` supplies dark surfaces and readable semantic colours.

| Purpose | Light | Dark |
| --- | --- | --- |
| Page `--bg` | `#f6f7fb` | `#101624` |
| Card `--panel` | `#ffffff` | `#192233` |
| Secondary surface `--panel-2` | `#f0f2f7` | `#222e42` |
| Text `--text` | `#202b3d` | `#edf2fa` |
| Secondary text `--muted` | `#596579` | `#b0bed3` |
| Links/active tab `--accent` | `#4f46e5` | `#a5b4fc` |
| Primary button `--accent-2` | `#4338ca` | `#4338ca` |
| Accent surface `--accent-soft` | `#eeedff` | `#2d3154` |
| Success `--ok` / `--ok-soft` | `#166534` / `#edf9f0` | `#86efac` / `#123325` |
| Warning `--warn` / `--warn-soft` | `#854d0e` / `#fffbeb` | `#fcd34d` / `#382b16` |
| Danger `--bad` / `--bad-soft` | `#b91c1c` / `#fef2f2` | `#fca5a5` / `#3e2027` |
| Info `--info` / `--info-soft` | `#075985` / `#f0f9ff` | `#7dd3fc` / `#123145` |
| Neutral `--neutral` / `--neutral-soft` | `#526078` / `#edf0f5` | `#bdc9db` / `#283449` |
| Header/sidebar `--shell` | `#151d2d` | `#0e1523` |
| Shell text / muted | `#f1f5fc` / `#b5c1d4` | Same |
| Code surface / text | `#111827` / `#e5eaf3` | Same |

Shell chips have their own `--shell-*` semantic pairs to retain contrast against the dark sidebar.
Use semantic colours only for status; use indigo for actions and selection.

- Type: `--font` is a system-ui stack. `--mono` is ui-monospace, SFMono-Regular, Menlo, Consolas.
- Scale: `--text-xs/sm/base/body/lg/xl` = 12/13/14/16/20/28 px at the default root size.
- Use 500 for labels and 600 for emphasis. Metrics use tabular numbers; paths, SHAs and code use monospace.
- Spacing: `--space-1/2/3/4/5/6/8` = 4/8/12/16/20/24/32 px.
- Corners: `--radius-sm`, `--radius`, `--radius-lg` = 8/12/16 px; pills use a full radius.
- Elevation: `--shadow-sm` for cards and `--shadow-lg` for the composer. Borders are 1 px.
- Motion: `--duration` is 160 ms. Reduced motion disables transitions, spinners and shimmer animation.

## Component rules

- Keep the ink header and sidebar quiet. Repository selection has an inset accent, a status word and a dot.
  Metadata uses aligned key/value rows. The two-column layout stacks below 860 px.
- Tabs use an underline, a local SVG icon and their existing labels. The bar stays visible during workspace
  scrolling. Narrow screens keep all four tabs within the viewport.
- Primary buttons use white text on indigo. Secondary and ghost controls use surfaces and borders.
  Busy controls retain their original text and expose `aria-busy`; disabled controls keep readable contrast.
- Inputs and native selects have 44 px minimum heights. Select wrappers draw a local CSS chevron.
- User messages align right. Assistant cards have a decorative SVG avatar. Source and result cards use
  file icons, monospace paths, compact retrieval chips and horizontally scrollable dark code blocks.
  The chat composer stays at the bottom of the panel.
- Dashboard cards retain the same text, source-run labels and values. Test/coverage bars, the quality ring
  and the severity stack are decorative views of existing values. Missing reports still show `No data`;
  a missing component has no filled bar or numeric gauge. Zero findings leave an empty severity track.
  The existing SVG trend sits in a card with gridlines and its existing axis labels and point titles.
- Pipeline keeps the toolbar, then shows the run list before the findings section. The native report select
  and its existing load button share one compact row. Status icons and words accompany semantic colours.
  Analysis uses a clear heading, small section labels, chips and a soft stale-index warning.
- Loading labels remain in screen-reader-only spans while CSS displays skeletons. Buttons use spinners
  only when the existing operation is busy. Error messages retain their text and gain a visible marker.

## Accessibility and preservation

Tabs use `tablist`/`tab`/`tabpanel`, `aria-selected`, `aria-controls`, and roving tabindex. Left/right arrows
wrap; Home/End select the first/last tab. These keys invoke the existing click action. Dashboard and Pipeline
continue sharing `pipeline-panel`; its `aria-labelledby` follows the active tab.

Interactive controls have visible focus rings and at least 36 px touch targets. Repository items and source
citations support Enter/Space. Status always includes existing text or symbols in addition to colour.
Decorative SVGs are hidden from assistive technology and created in the SVG namespace. Health and chat updates
have live-region semantics. There are no inline scripts, styles, event handlers, external fonts or resources.

Preserve existing IDs, `data-*` attributes, labels, button text, API requests, timers, scoring and state updates.
Use `textContent` and DOM methods for text. Never insert markup from strings. The existing GitHub link filter
is unchanged. Presentation wrappers must keep the native selector stable while it has focus.

## Adding a component

1. Reuse surface, type, spacing and semantic tokens; add an explicit dark counterpart for any new colour.
2. Use HTML controls with accessible names, visible focus and readable disabled states. Put text beside status colours.
3. Create decorative icons with `document.createElementNS` or static inline SVG; keep them `aria-hidden`.
4. Keep data fetching and state logic unchanged when adding presentation. Use existing report values for geometry.
5. Check keyboard operation, reduced motion, both colour schemes, and 390 px width. Keep code scrolling inside its card.

## Verification

The new smoke check loads the real HTML and both scripts with stubbed fetch. It checks all 22 original IDs,
the four tab labels and modes, clicks, arrow/Home/End navigation, shared-panel labelling, chat/search results,
KPI and no-data rendering, SVG namespace, safe DOM construction, and offline resource references.

Install jsdom only in a temporary directory; do not add a project package manifest or lockfile:

```bash
UI_TEST_TOOLS="$(mktemp -d)"
npm install --prefix "$UI_TEST_TOOLS" --no-save --package-lock=false jsdom
NODE_PATH="$UI_TEST_TOOLS/node_modules" node tests/js/ui_smoke.test.cjs
NODE_PATH="$UI_TEST_TOOLS/node_modules" node tests/js/pipeline_dashboard.test.cjs
NODE_BIN="$(command -v node)" NODE_PATH="$UI_TEST_TOOLS/node_modules" pytest
ruff check .
```

The existing dashboard test's response fixture is now assigned before switching to Pipeline, because that
switch starts the request immediately. All its original assertions remain. No Python tests were changed.

Headless Chrome screenshots use the same offline fetch fixture as the smoke check, rather than live account
data. They cover all tabs at 1280 and 390 px. The after images also cover dark mode. Files use these names:

| Tab | Before desktop / mobile | After desktop / mobile |
| --- | --- | --- |
| Ask the repo | [1280](ui/before-chat-1280.png) / [390](ui/before-chat-390.png) | [1280](ui/after-chat-1280.png) / [390](ui/after-chat-390.png) |
| Semantic search | [1280](ui/before-search-1280.png) / [390](ui/before-search-390.png) | [1280](ui/after-search-1280.png) / [390](ui/after-search-390.png) |
| Dashboard | [1280](ui/before-dashboard-1280.png) / [390](ui/before-dashboard-390.png) | [1280](ui/after-dashboard-1280.png) / [390](ui/after-dashboard-390.png) |
| Pipeline | [1280](ui/before-pipeline-1280.png) / [390](ui/before-pipeline-390.png) | [1280](ui/after-pipeline-1280.png) / [390](ui/after-pipeline-390.png) |

Dark screenshots use `after-<tab>-<width>-dark.png` in `docs/ui/`.
Browser checks inspect visible text contrast, page overflow and runtime errors in both colour schemes.
They complement visual review; they do not establish a complete WCAG audit. Screen-reader speech,
Firefox/Safari rendering and live GitHub/LLM integrations require separate review.
