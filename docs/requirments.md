# PetTrail – Requirements

Source: team group chat, 1–2 Dec 2026.
Context: the team rescoped from general lost-and-found (already covered by Dubai Police's unified platform) to lost pets.

## Suggestions

### Contributor 1 [C1]
- Narrow the scope from general lost and found to **lost pets**. Unlike objects, pets move, and finding them needs the community.
- Build a **"command HQ"** for anyone who has lost a pet, with **crowdsourced sightings**.
- Get people to **play detective**: anyone can post a photo of an animal they see, with the **location tagged**.
- **Match sighting photos to lost pets:** compare a location-tagged photo (e.g. "found this cat at Caffeine Coffee JBL") against photos of lost pets in the database.
  - The owner gets an alert and checks the photo.
  - If the owner confirms, link the photo and location to that pet as a sighting.
  - If not, treat it as an unlisted pet.
- **Movement map and prediction:** with multiple sightings over time, chart where the pet has been and estimate where it **might** be (an area or radius at a given time), based on its markings, the timeline and how that species moves.
  - Example: a cat lost in Safa Park might reach Jumeirah or Bur Dubai within a day, while a bird could be in Sharjah.
- **AI focus areas:**
  1. Identifying the pet from pictures.
  2. Drafting possible movement maps and predicting where the pet might be.
- **Gamification:** anyone whose sighting helped find a pet gets a **"hero badge"**.

### Contributor 2 [C2]
- Identify missing pets by **matching uploaded photos** using facial features, fur patterns and physical characteristics.
- Show reported sightings on a **live map** so owners can see the pet's possible movements.
- Send **alerts to nearby residents**.
- Connect owners with **volunteers, clinics and animal shelters**.
- Compare each new report with existing ones and ask the owner to confirm. If there's no match, register it as a **newly found pet report**.

### Contributor 3 [C3]
- Add a **pet registry**: owners whose pets aren't lost can register them with photos in advance, so the model can identify them more easily if they ever go missing.

### Contributor 4 [C4]
- Build an agent that **amplifies sightings**, charts them on a map and makes it easy for owners to **sift through all sightings** to find their pet.
- **Research demand data:** how many pet sightings are reported in the city each day.
- Add a **situational map of Dubai** showing what's happening: recent reports, locations and activity. It would pull data from recent social media posts (Reddit, Facebook, etc.).
  - Inspiration: https://iwm.diskin.net/, a community-funded project that uses agentic AI workflows to plot news on a map, adds open-source data such as heatmaps, and gives an overall confidence rating.

### Contributor 5 [C5]
- Core concept: **image recognition**. Someone posts a photo of a found pet and it is matched against a database of lost pets.
- Open questions:
  - Should the team assess market capability?
  - Where are the project instructions? AI Underground may have its own, or the team may only need the championship website's.

### Contributor 6 [C6]
- **Primary:** image recognition.
- **Text-only sightings:** people who couldn't take a photo can describe what they saw. This still gives owners useful hints and may identify the pet from the description.
- **Predict location or trail** from animal movement patterns, e.g. cats tend to travel short distances while dogs go further. Feasibility still to be confirmed.
- **Pull missing and found pet posts** from Reddit, Instagram, Facebook and similar sources.

### Contributor 7 [C7]
- Agreed with rescoping to PetTrail. No specific requirements yet.

## Process notes
- **Organiser:** every member registers for the championship individually, keeping answers consistent across the team. Projects are presented under the AI Underground name.

## Review notes (added 13 Dec 2026, not from the WhatsApp group)
- **Movement example (line 17):** "a cat lost in Safa Park might reach Jumeirah or Bur Dubai within a day, while a bird could be in Sharjah" is illustrative, not evidenced. In the one study found, three quarters of lost cats were found within 500 m, and no study supports the bird example (`docs/feasibility/poc-feasibility.md` §1.6).
- **"Unlisted pet" vs "newly found pet report" (lines 15 and 28):** the group used both terms for a sighting that matches no lost pet. In the plan this is one status, `unlisted`: a private record that is re-checked when new lost reports arrive and shown publicly only if the finder chooses to.
- **Social-media sources (lines 36 and 49):** Meta prohibits automated collection and Reddit's terms are unreviewed, so the POC accepts only a manually pasted public post (`docs/feasibility.md` §5).
- **Demand data (line 35):** no city-level figure was found. A manual count of named public pages gives a sample, not a city rate.
- **Championship rules not in the group's list:** a summary report must be attached to the submission, and the maximum team size is 6 (`docs/create-ai-agents-championship.md:61,83`).
