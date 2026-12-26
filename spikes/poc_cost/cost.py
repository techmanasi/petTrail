#!/usr/bin/env python3
"""PetTrail POC cost, storage, compute and effort arithmetic (no dependencies).
Referenced by docs/feasibility/poc-feasibility.md. Volumes are assumptions, not demand data.
Prices checked 2026-12-02; URLs are in the report.
NOTE (13 Dec 2026): the effort figures here (32 pd from 3 Dec) are superseded by spikes/cost_model/effort.py."""
from datetime import date

SCALES = {"demo": dict(lost=100, sight=1000, emails=2800), "10x": dict(lost=1000, sight=10000, emails=28000)}
PHOTOS_PER_LOST, PHOTO_SHARE, PLANS_PER_LOST, PHOTO_MB = 3, 0.8, 3, 1.5
IMG_TOK = 39 * 39                      # ceil(1092/28)^2
HAIKU = (0.10e-6, 0.50e-6); SONNET = (2e-6, 10e-6)
SEC_PER_IMG = 0.055 * 4                # M1 Pro 1-thread timing x4 slowdown assumed for a shared VM
VEC_BYTES = 384 * 4 + 8                # dinov2-small float32 vector
VM_EUR = {"demo": 16.99, "10x": 30.49}
SMS_USD = 0.1176
# Chosen hosting (decision D3): self-hosted stack on Azure UAE North, pay-as-you-go retail prices, USD.
HOURS = 730
UAE = {"demo": dict(vm=0.10, disk=11.52), "10x": dict(vm=0.201, disk=23.04)}   # B2s v2/E10, B4s v2/E15
IP_H, BLOB_GB = 0.005, 0.020275

def usd(n, tin, tout, p): return n * (tin * p[0] + tout * p[1])

for name, s in SCALES.items():
    ph = s["sight"] * PHOTO_SHARE; tx = s["sight"] - ph
    sight = usd(ph, IMG_TOK + 700, 250, HAIKU) + usd(tx, 700, 250, HAIKU)
    report = usd(s["lost"], PHOTOS_PER_LOST * IMG_TOK + 800, 400, HAIKU)
    plans = usd(s["lost"] * PLANS_PER_LOST, 4000, 1200, SONNET)
    images = s["lost"] * PHOTOS_PER_LOST + ph
    gb = images * PHOTO_MB / 1000
    email = 0 if s["emails"] <= 3000 else 20
    over = max(0, gb * 12 - 100) * 0.0213
    total = sight + report + plans + 25 + email
    print(f"== {name}")
    print(f"haiku sightings ${sight:.2f}  haiku reports ${report:.2f}  sonnet plans ${plans:.2f}  llm ${sight+report+plans:.2f}")
    print(f"images/month {images:.0f}  photo GB/month {gb:.2f}  GB after 12 months {gb*12:.1f}  storage overage at month 12 ${over:.2f}")
    print(f"embed CPU s/month {images*SEC_PER_IMG:.0f}  vectors after 12 months {images*12:.0f} = {images*12*VEC_BYTES/1e6:.1f} MB raw")
    print(f"email ${email}  USD/month ${total:.2f} (month 12: ${total+over:.2f})  + VM EUR {VM_EUR[name]}")
    u = UAE[name]
    vm, ip, backup = u["vm"] * HOURS, IP_H * HOURS, gb * 12 * BLOB_GB
    llm = sight + report + plans
    print(f"CHOSEN UAE: vm ${vm:.2f} disk ${u['disk']:.2f} ip ${ip:.2f} backup(month 12) ${backup:.2f} llm ${llm:.2f} email ${email}"
          f"  total ${vm + u['disk'] + ip + backup + llm + email:.2f}")
    owner_all = int(ph) * 5 + (s["emails"] - int(ph))
    print(f"emails if every owner picks 'Every possible sighting' (5 owners per photo sighting): {owner_all}")
    print(f"if every notification were SMS: {s['emails']} x {SMS_USD} = ${s['emails']*SMS_USD:.2f}")

MUST = {"intake web app": 5, "embedding + vector search + filters": 3, "owner review, confirm, unlisted": 3,
        "trail map + growing search zone": 3, "agent loop (reason, plan, tools, act)": 4, "owner notification": 1, "match-alert setting": 1,
        "privacy basics (consent, EXIF strip, coarse location)": 2, "deploy and self-host in UAE (TLS, backups, updates)": 3, "field photo test": 2, "pitch deck + demo video": 4, "summary report": 1}
SHOULD = {"text-only sightings": 2, "nearby alerts (opt-in, seeded)": 2, "pet pre-registration": 2, "species zone variants": 1}
OVERHEAD, TEAM, START = 0.15, 6, date(2026, 12, 3)
m, sh = sum(MUST.values()), sum(SHOULD.values())
print(f"== effort: must {m} pd, should {sh} pd, with overhead {m*(1+OVERHEAD):.1f} / {(m+sh)*(1+OVERHEAD):.1f} pd")
for end in (date(2027, 1, 1), date(2027, 1, 15), date(2027, 1, 31)):
    w = (end - START).days / 7
    for team in (TEAM, 4):
        print(f"submit {end} ({w:.1f} wk), {team} people: must {m*1.15*8/(team*w):.1f} h/wk, must+should {(m+sh)*1.15*8/(team*w):.1f} h/wk")
