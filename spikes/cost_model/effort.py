#!/usr/bin/env python3
"""PetTrail POC effort vs capacity check. Edit the assumptions and re-run.

Run: python effort.py
"""
from datetime import date

# ---------- Capacity assumptions (replace with the team's real numbers) ----------
TEAM_SIZE = 6                  # "Teams may have up to six members" (obgulf.com guide); confirm with organisers
HOURS_PER_WEEK_EACH = 8        # assumption: part-time volunteers
HOURS_PER_DAY = 8              # one person-day = 8 hours
START = date(2026, 12, 3)
DEADLINE = date(2027, 1, 15)   # assumption: exact January date is not yet published
HOLIDAY_FACTOR = 0.8           # assume 20% capacity loss over the year-end holidays
COORDINATION_OVERHEAD = 0.15   # meetings, reviews, integration across 6 part-timers

# ---------- Effort estimates in person-days (pd); "in" = in the POC ----------
COMPONENTS = [
    # (component, pd, in_poc)
    ("Lost-report + sighting intake web app (photo upload, GPS/EXIF, map pin)", 5, True),
    ("Embedding service + vector search (pgvector) + top-5 candidate API", 3, True),
    ("Owner match review: confirm/reject, link sighting or log unlisted", 3, True),
    ("LLM extraction: species/colour/markings from photos and text sightings", 2, True),
    ("Trail map + search-zone heuristic (MapLibre + OpenFreeMap)", 4, True),
    ("Agent orchestration: tools for match, plot, notify, draft alert/search plan", 4, True),
    ("Notifications (email/web push to owner; nearby-user alert stub)", 2, True),
    ("Privacy basics: consent text, approximate public locations, in-app contact relay", 2, True),
    ("Deploy, environments, basic CI", 1, True),
    ("Demo dataset + scripted scenario + match-quality check on real photos", 2, True),
    ("Pitch deck + demo video", 4, True),
    ("Full Arabic UI with RTL (POC: English UI, Arabic input accepted)", 3, False),
    ("Pet pre-registration flow (POC: same as lost-report form, status=safe)", 2, False),
    ("Hero badges / gamification", 2, False),
    ("Vet / shelter / volunteer directory integration", 4, False),
    ("Social media ingestion (Reddit/Facebook/Instagram)", 6, False),
    ("Situational Dubai heatmap from social posts", 5, False),
    ("Automatic face / number-plate blurring in sighting photos", 3, False),
]


def main():
    weeks = (DEADLINE - START).days / 7
    capacity_pd = TEAM_SIZE * HOURS_PER_WEEK_EACH * weeks / HOURS_PER_DAY * HOLIDAY_FACTOR
    in_pd = sum(pd for _, pd, i in COMPONENTS if i)
    out_pd = sum(pd for _, pd, i in COMPONENTS if not i)
    needed = in_pd * (1 + COORDINATION_OVERHEAD)
    print(f"weeks available           {weeks:.1f}")
    print(f"capacity (person-days)    {capacity_pd:.1f}")
    print(f"POC scope effort          {in_pd} pd (+{COORDINATION_OVERHEAD:.0%} overhead = {needed:.1f} pd)")
    print(f"deferred scope effort     {out_pd} pd")
    print(f"full scope incl. deferred {(in_pd + out_pd) * (1 + COORDINATION_OVERHEAD):.1f} pd")
    print(f"POC fits: {needed <= capacity_pd}  (slack {capacity_pd - needed:.1f} pd)")
    req_hours = needed * HOURS_PER_DAY / (TEAM_SIZE * weeks * HOLIDAY_FACTOR)
    print(f"hours/week per member needed for POC scope: {req_hours:.1f}")
    # Alternative: the 7 Oct 2026 launch release said registration closes in December 2026
    alt = date(2026, 12, 31)
    alt_weeks = (alt - START).days / 7
    alt_hours = needed * HOURS_PER_DAY / (TEAM_SIZE * alt_weeks * HOLIDAY_FACTOR)
    print(f"if the deadline is {alt}: {alt_weeks:.1f} weeks, {alt_hours:.1f} h/week per member needed")


if __name__ == "__main__":
    main()
