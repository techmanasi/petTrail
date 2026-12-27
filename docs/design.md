# PetTrail design

The approved look and screen behaviour for the POC. Source mock-ups: [PetTrail POC screens](https://claude.ai/artifact/PvCByHGYMhvvM9EtcAtEC3) (private canvas; ask the owner for access). Behaviour and tasks are in [`poc-plan.md`](poc-plan.md) and [`poc-tasks.md`](poc-tasks.md).

All names, sightings, distances and map shapes in the mock-ups are **example data**.

## Idea

A lamp-post "lost pet" flyer joined to a field search log: fluorescent paper, tall condensed headlines, hard black edges, timed entries and search rings on a map.

- Flat colour only. No gradients, shadows, rounded cards or emoji.
- Square corners and solid 2 px borders.
- The yellow is a signal: it marks the lost pet, what needs attention and the flyer.
- Say "possible", never "matched", until the owner confirms.

## Tokens

| Token | Value | Use |
|---|---|---|
| `--ink` | `#14161a` | Text, borders, primary buttons |
| `--paper` | `#f1f2ee` | App background |
| `--flyer` | `#ffe23d` | Flyer, headers, highlights, text on ink buttons |
| `--trail` | `#1f46c7` | Links, map trail, confirmed status, agent tool names |
| `--muted` | `#50545c` | Secondary text |
| `--rule` | `#c9ccc4` | Dividers |
| `--slot` | `#dfe1da` | Empty photo area |
| `--field` | `#ffffff` | Inputs, the other person's messages |
| `--map-ground` | `#e4e6df` | Map background |
| `--map-park` | `#cbd6c4` | Map green space |

The POC has a light theme only.

## Type

| Role | Family | Settings |
|---|---|---|
| Display | Big Shoulders Display, then Arial Narrow | 900, uppercase, line height about 0.92 |
| Body | IBM Plex Sans | 400 and 600, 15 px, line height 1.4 |
| Data | IBM Plex Mono | 10–13 px: times, status, tool names, hints |

Display sizes: screen title 44–60 px; "Lost" masthead 88 px; section heading 24–30 px; button 20–34 px.

## Layout

- Phone first: 390 × 844 frame, 20 px side padding, one column.
- Main action sits at the bottom of the screen, full width, just above the navigation bar.
- Below 560 px of height (small windows, high zoom) the whole page scrolls.
- Touch targets at least 44 px. Inputs 48 px, primary buttons 48–52 px.
- Keyboard focus must stay visible. Every input has a label.

## Components

| Component | Description |
|---|---|
| Primary button | Ink fill, yellow display text |
| Secondary button | Transparent, 2 px ink border |
| Choice chip | 2 px border; selected is ink fill with yellow text |
| Text field | Bold label above, white box, 2 px ink border |
| Flyer header | Yellow (or ink) block with a large display title and a mono status line |
| Photo slot | `--slot` area with a mono label |
| Map pin | Numbered circle: **ink, solid edge = confirmed**, **yellow, dashed edge = waiting for the owner**, with a one-line key under the map |
| Trail | Solid blue between confirmed sightings; dashed to an unconfirmed one |
| Search ring | Dashed ink circle with a light yellow fill, labelled with its radius in metres |
| Diary entry | Mono time column, then numbered description and status, divided by a rule |
| Agent step | Mono time, blue tool name, one plain sentence of result |
| Message bubble | 2 px border; own messages yellow on the right, others white on the left |
| Bottom navigation | On every screen: Home, Report lost, Saw an animal, Menu. The current item is inverted and underlined. Hidden in print |
| Menu | Hamburger button in the bar: Lost near me, signed-in name, My account and pets, Settings, Log out; or Log in or sign up. Escape closes it |
| Notifications card | On Owner HQ, Settings and Nearby alerts: what an alert is for, then "Allow notifications" or "Turn off on this device". The browser is asked only when the button is pressed |
| Location picker | "Use my location" button, place search, small map where tapping drops a pin that can be dragged, chosen point in words, and coordinate fields as fallback |

The status is always written in words as well as shown by colour.

## Screens

| Screen | Shows | Rules |
|---|---|---|
| Report a lost pet | "Lost" masthead, photo slots (face, side, mark), name, species, indoors or outdoors, choice chips for colour, size, markings and collar (each with "Other" and a text field), free description, last seen, "Show my exact location" (off by default; turning it on warns "Your location will be visible in the lost pet announcement") | A description is enough; photos can be added later |
| Report a sighting | Optional photo, what, where, when. For a named pet: small owner photos that open larger, and "Back to the lost pet report" | No account needed. Test data only; no people or number plates |
| Sent: message the owner | Confirmation, messages with Yes and No replies, messages left, sign-up prompt | See below |
| Owner HQ | Pet header, map with ring and trail, search diary, "Check sighting" | The zone moves only on a confirmed sighting |
| Check a match | Owner's photo and sighting photo side by side, caution note, ownership question, "Yes, that's Miso", "Not my cat" and "Not sure" (reasons: image not clear, vague description, other; the sighting stays open) | Contact details are not shared before the ownership check. "Back to Owner HQ" sits at the top |
| Agent log and share | Timed agent steps, QR preview, "Print flyer with QR" | The agent suggests; only the owner confirms |
| Printable flyer | A4 sheet of four cut-out flyers with dashed cut lines | See below |
| Community | Directory of volunteers, clinics and shelters; nearby alerts opt-in; report abuse | No phone numbers or addresses; contact goes through the relay. Alerts are off until consent; the home point is rounded before saving |
| Settings | For signed-in owners: two alert sections (sightings of my pets, lost pets near me), each with the current state, "Turn alerts on" and pause chips for 1 hour, 6 hours, 12 hours, 1 day and Always | Reached from My pets and Nearby alerts. A pause applies to all the owner's pets; sightings still appear in Owner HQ |
| Terms | Plain statement that images are kept and used to train models, that removing only hides, and that this cannot be withdrawn | Linked from the consent section and wherever a photo can be added |
| Lost near me | Pets lost, or sighted, within about 5 km: public description, owner photo, area names and times. Sightings say "Confirmed" or "Possible, not confirmed" | No account needed. No coordinates, sighting photos, notes or contacts. A sighting's area is named only once the owner confirms it. Rejected sightings are left out |
| My pets | Log in or sign up, then the owner's pets with their status | Primary action reports a lost pet |

Owner HQ also lists message threads (owner labelled "You", the other side "Finder"; no contact details), links to the log, share page and flyer while the pet is lost, and asks for confirmation before marking a pet as found, after which it shows "Reunited". "Remove listing" also asks for confirmation, then returns to My pets. While lost, the owner can show or hide the exact location, with the same warning.

Flow: report a sighting → sent and messages. Owner: HQ → check a match → HQ. Agent log → printable flyer.

## Accessibility

- Text contrast at least 4.5:1. `--rule` is for dividers only, never the sole edge of a control.
- Never show a state by colour alone: add words, a shape or a line style.
- Every screen has its own page title, one `h1`, and headings without skipped levels.
- When a button opens a confirmation, focus moves to the safe choice; cancelling returns it.

## Guest messages

- A guest has one balance, tracked by a first-party cookie: 3 messages with the first report, plus 2 with each later one. Unused messages carry over.
- The screen shows how many are left. At zero, sign-up is required to continue.
- Never call the messages "free": it suggests that signing up costs money.
- The owner can always read and reply.

## Flyer

- A4, four flyers (two by two), dashed cut lines with scissors marks.
- Each has: "Lost cat" (or the species), photo, name, description, general area and a QR code to that pet's sighting form.
- With no photo, show the description in large type in its place.
- Never print a phone number. Print the exact location only if the owner chose to show it.
- Yellow background, so it also reads when pinned up.

## Writing

Short, plain and direct: "Saw an animal?", "Is this Miso?", "Sent. Thank you." Buttons say what happens. Uncertainty is stated: "Possible match, not certain."

## Not yet designed

Sign-up and log-in, consent notice and withdrawal, adding photos later, alert-threshold setting, mark as found, location picker, and empty, loading and error states.

The QR code in the mock-up is a sample and does not scan. The mock-ups have not been checked rendered or test-printed, so verify fit and print size during the build.
