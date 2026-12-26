# Design check (task C3)

Fails on anything in `app/` and `ui/` that is outside [`docs/design.md`](../../docs/design.md):

| Rule | Catches |
|---|---|
| `colour` | Hex colours outside the token palette and any `rgb`/`rgba`/`hsl`/`hsla` function. The palette may be spelled out only in `ui/tokens.css`; screens use `var(--token)`. |
| `font` | `font-family`/`fontFamily` stacks that are not `var(--type-*)` or the design families (Big Shoulders Display, Arial Narrow, IBM Plex Sans, IBM Plex Mono), and `next/font/google`/`next/font/local` imports of any other family. |
| `gradient` | `gradient(...)` in any form. Flat colour only. |
| `shadow` | `box-shadow`, `text-shadow`, `drop-shadow`. Solid 2 px borders instead. |
| `rounded` | Non-zero `border-radius` and Tailwind `rounded-*` classes — except `50%` in `ui/MapPin.tsx`, `ui/SearchRing.tsx` and the `.pt-map-pin*`/`.pt-search-ring*` CSS rules (map pins and search rings are the only circular things). |
| `emoji` | Any Extended Pictographic character. Words and colour, never emoji. |

## Run

```sh
node tools/design-check/design-check.mjs        # exits 1 with file:line on violations
node tools/design-check/design-check.test.ts    # via `npm test` (vitest)
```

The workflow invocation lives in [`.github/workflows/design.yml`](../../.github/workflows/design.yml); the tests in `design-check.test.ts` run with `npm test` and prove each rule fires on a synthetic violation and that the current repository passes.

Known limits: named CSS colours inside a declaration value (for example `color: gray`) are not detected; only the forms above are. Flag any gap found in review as a change to this script.
