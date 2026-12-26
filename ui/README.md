# PetTrail UI (`ui/`)

Shared design tokens, CSS primitives, and React components implementing [`docs/design.md`](../docs/design.md).

Rules for screens in `app/`:
- Import components and prop types from `@/ui`.
- Global styles (`@/ui/tokens.css` and `@/ui/components.css`) are loaded in `app/layout.tsx`.
- Use only the CSS tokens in `ui/tokens.css`. Never add custom hex/rgb colours, gradients, shadows, rounded corners (only `MapPin` and `SearchRing` are circular), or emoji.
- Always express match/sighting status in words as well as colour. Never say "matched" before the owner confirms; say "possible".

---

## Tokens (`ui/tokens.css`)

| Token | Value | Use |
| --- | --- | --- |
| `--ink` | `#14161a` | Text, 2 px borders, primary buttons |
| `--paper` | `#f1f2ee` | App background |
| `--flyer` | `#ffe23d` | Flyer, headers, highlights, ink-button text |
| `--trail` | `#1f46c7` | Links, map trail, confirmed status, agent tool names |
| `--muted` | `#50545c` | Secondary text |
| `--rule` | `#c9ccc4` | Dividers |
| `--slot` | `#dfe1da` | Empty photo area |
| `--field` | `#ffffff` | Inputs, the other person's messages |
| `--map-ground` | `#e4e6df` | Map background |
| `--map-park` | `#cbd6c4` | Map green space |

Font stack tokens (wired to Next font variables in `app/layout.tsx`):
- `--type-display`: `Big Shoulders Display, Arial Narrow, sans-serif` (900, uppercase, line-height `0.92`)
- `--type-body`: `IBM Plex Sans, sans-serif` (400 / 600, `15px`, line-height `1.4`)
- `--type-data`: `IBM Plex Mono, monospace` (`11px`–`12px`)

Utility layout classes in `ui/components.css`:
- `.pt-heading`: Section heading (`26px` condensed display uppercase)
- `.pt-data`: Mono secondary metadata text
- `.pt-stack`: Vertical flex stack (`12px` gap)
- `.pt-row`: Wrapping horizontal flex row (`8px` gap)
- `.pt-grid-2`, `.pt-grid-3`: 2-column and 3-column equal grids (`10px` gap)
- `.pt-message-list`: Vertical flex list for `MessageBubble` items (`10px` gap)
- `.pt-map-box`, `.pt-map-park`: Styled containers using `--map-ground` and `--map-park`

---

## Components

### `Screen`
390 px single-column phone layout with 20 px horizontal padding and a bottom-pinned full-width action area.

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `children` | `ReactNode` | required | Main scrollable screen content |
| `header` | `ReactNode` | `undefined` | Top block rendered full width (e.g. `FlyerHeader`) |
| `action` | `ReactNode` | `undefined` | Pinned to the bottom; direct `<button>` / `<a>` children stretch to 100% width |
| `onSubmit` | `FormEventHandler<HTMLFormElement>` | `undefined` | When passed, wraps `children` and `action` inside `<form>` so submit buttons in `action` submit the form |
| `className` | `string` | `undefined` | Optional extra class name |

### `FlyerHeader`
Yellow or ink header block with condensed display title and mono status line.

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `title` | `string` | required | Heading text (rendered uppercase) |
| `status` | `string` | `undefined` | Mono status line below title |
| `tone` | `"flyer" \| "ink"` | `"flyer"` | `"flyer"` = yellow background / ink text; `"ink"` = ink background / yellow title |
| `size` | `"title" \| "masthead"` | `"title"` | `"title"` = 48 px; `"masthead"` = 88 px (for `"Lost"`) |
| `as` | `"h1" \| "h2" \| "div"` | `"h1"` | Rendered element |
| `className` | `string` | `undefined` | Optional extra class name |

### `PrimaryButton`
High-emphasis action button (`--ink` fill, `--flyer` display text, 50 px min height).

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `fullWidth` | `boolean` | `false` | Stretches button to 100% width |
| `type` | `"button" \| "submit" \| "reset"` | `"button"` | Native `<button>` attribute |
| `...rest` | `ButtonHTMLAttributes<HTMLButtonElement>` | — | Supports `onClick`, `disabled`, `aria-*`, `className`, `children` |

### `SecondaryButton`
Secondary action button (transparent background, 2 px `--ink` border, 48 px min height).

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `fullWidth` | `boolean` | `false` | Stretches button to 100% width |
| `type` | `"button" \| "submit" \| "reset"` | `"button"` | Native `<button>` attribute |
| `...rest` | `ButtonHTMLAttributes<HTMLButtonElement>` | — | Supports `onClick`, `disabled`, `aria-*`, `className`, `children` |

### `ChoiceChip`
Toggle/choice button (`44px` min height, 2 px `--ink` border; selected uses `--ink` fill and `--flyer` text).

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `label` | `string` | `undefined` | Chip text (falls back to `children`) |
| `children` | `ReactNode` | `undefined` | Alternative to `label` |
| `selected` | `boolean` | `false` | Sets `aria-pressed={selected}` and selected styling |
| `type` | `"button" \| "submit" \| "reset"` | `"button"` | Native `<button>` attribute |
| `...rest` | `ButtonHTMLAttributes<HTMLButtonElement>` | — | Supports `onClick`, `disabled`, `className` |

### `TextField`
Accessible labelled input or textarea (`--field` fill, 2 px `--ink` border, 48 px min height).

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `label` | `string` | required | Bold label rendered via `<label htmlFor>` |
| `id` | `string` | auto (`useId()`) | Control `id` |
| `multiline` | `boolean` | `false` | Renders `<textarea>` when `true`, `<input>` otherwise |
| `rows` | `number` | `3` | Row count when `multiline` is `true` |
| `hint` | `string` | `undefined` | Mono helper text linked via `aria-describedby` |
| `error` | `string` | `undefined` | Validation message (`role="alert"`), sets `aria-invalid="true"` |
| `onChange` | `ChangeEventHandler<HTMLInputElement \| HTMLTextAreaElement>` | `undefined` | Change handler |
| `...rest` | standard input/textarea props | — | Supports `name`, `type`, `value`, `defaultValue`, `placeholder`, `required`, `disabled`, `readOnly`, `maxLength`, `autoComplete`, `inputMode`, `onBlur`, `onFocus`, `className` |

### `PhotoSlot`
Photo placeholder (`--slot` fill, mono label) or image container with a mono label bar.

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `label` | `string` | required | Mono label (e.g. `"Face"`, `"Owner photo"`) |
| `src` | `string \| null` | `undefined` | Image URL or data/blob URL |
| `alt` | `string` | `label` | Accessible alt text when `src` is present |
| `caption` | `string` | `undefined` | Secondary mono text (e.g. `"Optional"` or timestamp) |
| `aspect` | `"square" \| "landscape" \| "portrait"` | `"square"` | Frame aspect ratio (`1/1`, `4/3`, `3/4`) |
| `onClick` | `() => void` | `undefined` | When set, renders as `<button type="button">`; otherwise `<figure>` |
| `children` | `ReactNode` | `undefined` | Optional child content (such as a file input) |
| `className` | `string` | `undefined` | Optional extra class name |

### `MapPin`
Numbered circular map marker (`--ink` = confirmed, `--flyer` = waiting for owner). Always provides the status in words via `.sr-only` or visible text.

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `number` | `number \| string` | required | Number displayed inside the circle |
| `status` | `"confirmed" \| "pending"` | required | `"confirmed"` = ink fill; `"pending"` = yellow fill |
| `label` | `string` | `"Sighting <number>, <status>"` | Custom accessible label |
| `showStatus` | `boolean` | `false` | Renders the status words visibly next to the pin |
| `onClick` | `() => void` | `undefined` | When set, wraps the pin in a 44x44 px `<button>` target |
| `className` | `string` | `undefined` | Optional extra class name |

### `SearchRing`
Dashed ink circle with a light yellow fill and centred radius label in metres.

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `radiusMetres` | `number` | required | Radius in metres shown in the label |
| `label` | `string` | `"<radiusMetres> m"` | Custom label text |
| `sizePx` | `number` | `148` | Diameter in pixels for diagram/map overlays |
| `className` | `string` | `undefined` | Optional extra class name |

### `Trail`
Blue trail connector (`--trail`): solid for confirmed sightings, dashed for unconfirmed ones.

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `confirmed` | `boolean` | `true` | `true` = solid line; `false` = dashed line |
| `lengthPx` | `number` | `120` | Width of the SVG line in pixels |
| `label` | `string` | `"Confirmed trail"` / `"Unconfirmed trail"` | Accessible `aria-label` |
| `className` | `string` | `undefined` | Optional extra class name |

### `DiaryEntry`
Timed search diary row divided by a `--rule` border, with status shown in both colour and words.

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `time` | `string` | required | Mono time column value |
| `number` | `number \| string` | required | Entry number (`#<number>`) |
| `description` | `string` | required | Plain description of sighting or event |
| `status` | `"confirmed" \| "possible" \| "waiting" \| "rejected"` | required | Controls tag styling and default status wording |
| `statusLabel` | `string` | mapped from `status` | Custom status text |
| `area` | `string` | `undefined` | Optional mono area label |
| `action` | `ReactNode` | `undefined` | Optional action button/link (e.g. `"Check sighting"`) |
| `className` | `string` | `undefined` | Optional extra class name |

### `AgentStep`
Timed agent log row: mono time, `--trail` tool name, and one plain sentence of result.

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `time` | `string` | required | Mono time value |
| `tool` | `string` | required | Tool name (rendered in `--trail`) |
| `summary` | `string` | required | Plain-language result sentence |
| `sequence` | `number` | `undefined` | Optional step number prefix |
| `className` | `string` | `undefined` | Optional extra class name |

### `MessageBubble`
Chat message with 2 px `--ink` border: own messages in `--flyer` aligned right, others in `--field` aligned left.

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `body` | `string` | required | Message text |
| `sender` | `"own" \| "other"` | required | `"own"` = yellow on right; `"other"` = white on left |
| `senderLabel` | `string` | `undefined` | Optional mono sender label (e.g. `"You"`, `"Owner"`) |
| `time` | `string` | `undefined` | Optional mono timestamp |
| `className` | `string` | `undefined` | Optional extra class name |
