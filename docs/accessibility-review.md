# Accessibility review, 27 December

Method: axe-core (WCAG 2.0 to 2.2 A and AA, plus best practice) on 18 screen states at 390 px, measured touch targets, heading outline, Tab order, token contrast ratios, and reflow at 320 × 568 and 320 × 256. No screen reader and no real phone was used.

## Found and fixed

| Area | Finding | Fix |
|---|---|---|
| Navigation | No way to move between the two report forms without going home | Bottom bar on every screen; account, settings and log out under its menu |
| Navigation | Back link on the match check did not say where it went (and is missing from builds before this change) | "Back to <pet>’s lost report" |
| Page titles | Every page was titled "PetTrail" | One title per screen |
| Colour | Map pins showed confirmed or waiting by fill colour only | Dashed edge for waiting pins and a key under the map |
| Focus order | Opening or cancelling a confirmation dropped keyboard focus | Focus goes to the safe choice and returns to the button |
| Focus visible | Map credit button had no focus ring | Ring added |
| Touch targets | Map credit button 24 px; "Read the terms" 15 px high | 44 px |
| Semantics | Flyer jumped from `h1` to `h3`; its scrolling preview could not take focus; no `nav` landmark | Fixed |
| Reflow | Short windows left almost no room between header and buttons | The page scrolls below 560 px of height |

## Passed

Text contrast: every text and background token pair in use is at least 5.7:1. Selected chips, the current navigation item and diary statuses do not rely on colour. Inputs have labels.

## Left as they are

- Map credit links are 14 px high. They are inline text links, which WCAG 2.5.8 exempts.
- "Yes, that’s <pet>" stays disabled until the ownership question is answered; the screen does not say so next to the button.
- Not tested: screen readers, real phones, and how form errors are announced on the long lost-report form.
