#!/usr/bin/env python3
"""PetTrail POC effort vs capacity check. Edit the assumptions and re-run.

Run: python effort.py [--start YYYY-MM-DD] [--deadline YYYY-MM-DD] [--team N]
The start date defaults to the date of the last review round (13 Dec 2026), not the
date the first study was written: capacity already spent cannot be spent again.
"""
import argparse
from datetime import date

# ---------- Capacity assumptions (replace with the team's real numbers) ----------
TEAM_SIZE = 6                  # official page: "maximum team size: 6" (docs/create-ai-agents-championship.md:61); the group has 7 builders
HOURS_PER_WEEK_EACH = 8        # assumption: part-time volunteers
HOURS_PER_DAY = 8              # one person-day = 8 hours
START = date(2026, 12, 13)    # first working day of the remaining time; override with --start
DEADLINE = date(2027, 1, 15)   # assumption: the official page says "January 2027", no day; see also the 1 Jan and 31 Jan scenarios below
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
    ("Lambda measurement run, handler write-back and open-set threshold run (docs/plan.md Phase 2)", 2, True),
    ("Pitch deck + demo video", 4, True),
    ("Summary report required on the register page (docs/create-ai-agents-championship.md:83)", 1, True),
    ("Static volunteer/clinic/shelter directory (POC stub, requirement L27)", 1, True),
    ("Self-hosted UAE stack, decision D3 (poc-feasibility.md:671); drop if hosting changes", 2, True),
    ("Full Arabic UI with RTL (POC: English UI, Arabic input accepted)", 3, False),
    ("Pet pre-registration flow (POC: same as lost-report form, status=safe)", 2, False),
    ("Hero badges / gamification", 2, False),
    ("Vet / shelter / volunteer partnerships and live integration", 4, False),
    ("Social media ingestion (Reddit/Facebook/Instagram)", 6, False),
    ("Situational Dubai heatmap from social posts", 5, False),
    ("Automatic face / number-plate blurring in sighting photos", 3, False),
]


def capacity(start, deadline, team, holiday):
    weeks = (deadline - start).days / 7
    return weeks, team * HOURS_PER_WEEK_EACH * weeks / HOURS_PER_DAY * holiday


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--start", type=date.fromisoformat, default=START)
    ap.add_argument("--deadline", type=date.fromisoformat, default=DEADLINE)
    ap.add_argument("--team", type=int, default=TEAM_SIZE)
    a = ap.parse_args()
    weeks, capacity_pd = capacity(a.start, a.deadline, a.team, HOLIDAY_FACTOR)
    in_pd = sum(pd for _, pd, i in COMPONENTS if i)
    out_pd = sum(pd for _, pd, i in COMPONENTS if not i)
    needed = in_pd * (1 + COORDINATION_OVERHEAD)
    print(f"start {a.start}, deadline {a.deadline}, team {a.team}")
    print(f"weeks available           {weeks:.1f}")
    print(f"capacity (person-days)    {capacity_pd:.1f}")
    print(f"POC scope effort          {in_pd} pd (+{COORDINATION_OVERHEAD:.0%} overhead = {needed:.1f} pd)")
    print(f"deferred scope effort     {out_pd} pd")
    print(f"full scope incl. deferred {(in_pd + out_pd) * (1 + COORDINATION_OVERHEAD):.1f} pd")
    print(f"POC fits: {needed <= capacity_pd}  (slack {capacity_pd - needed:.1f} pd)")
    req_hours = needed * HOURS_PER_DAY / (a.team * weeks * HOLIDAY_FACTOR)
    print(f"hours/week per member needed for POC scope: {req_hours:.1f}")
    print()
    print("Sensitivity: slack in pd (negative = does not fit); hours/week per member needed")
    print("deadline      team  holiday loss  capacity  slack   h/week")
    for dl in (date(2026, 12, 31), date(2027, 1, 15), date(2027, 1, 31)):
        for team in (6, 7):
            for loss in (0.0, 0.1, 0.2):
                w, cap = capacity(a.start, dl, team, 1 - loss)
                h = needed * HOURS_PER_DAY / (team * w * (1 - loss))
                print(f"{dl}  {team:>4}  {loss:>11.0%}  {cap:>8.1f}  {cap - needed:>5.1f}  {h:>6.1f}")


if __name__ == "__main__":
    main()
