"""Generates MOCK staff for the staff chat + task dispatch demo (all rows carry "simulated": true).
Writes data/staff/coordinators.json (1 head + 4 zone coordinators, every zone has exactly one zone
coordinator) and data/staff/employees.json (~46 employees spread over departments and zones, positioned
inside their zone polygon). Deterministic (seeded). Demo night: Sat 18 July 2026, clock 22:30 (+03:00).
Run: python scripts/gen-staff.py
"""
import json
import random
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "staff"
ZONES = json.loads((ROOT / "data" / "zones.json").read_text(encoding="utf8"))
ZONE_BY_ID = {z["id"]: z for z in ZONES}

rng = random.Random(20260718)

SHIFT = {"start": "2026-07-18T18:00:00+03:00", "end": "2026-07-19T04:00:00+03:00"}
LATE_SHIFT = {"start": "2026-07-18T23:00:00+03:00", "end": "2026-07-19T07:00:00+03:00"}
NIGHT_SHIFT = {"start": "2026-07-19T00:00:00+03:00", "end": "2026-07-19T08:00:00+03:00"}
GPS_AT = "2026-07-18T22:25:00+03:00"

FIRST = [
    "Andrei", "Mihai", "Alexandru", "Ionuț", "Cristian", "Bogdan", "Răzvan", "Vlad", "Ștefan", "Radu",
    "Florin", "Gabriel", "Adrian", "Tudor", "Cătălin", "Daniel", "Sorin", "Marius", "Paul", "Lucian",
    "Ana", "Maria", "Elena", "Ioana", "Andreea", "Alexandra", "Cristina", "Diana", "Raluca", "Bianca",
    "Larisa", "Irina", "Oana", "Roxana", "Simona", "Teodora", "Mădălina", "Alina", "Denisa", "Corina",
]
LAST = [
    "Popescu", "Ionescu", "Popa", "Stan", "Dumitru", "Stoica", "Gheorghe", "Matei", "Ciobanu", "Rusu",
    "Munteanu", "Constantin", "Marin", "Tudose", "Florea", "Dobre", "Barbu", "Nistor", "Lungu", "Moldovan",
    "Neagu", "Enache", "Sandu", "Oprea", "Voicu", "Preda", "Toma", "Cojocaru", "Mihăilescu", "Radu",
]
_used = set()


def name():
    while True:
        n = f"{rng.choice(FIRST)} {rng.choice(LAST)}"
        if n not in _used:
            _used.add(n)
            return n


def pip(x, y, poly):
    inside = False
    j = len(poly) - 1
    for i in range(len(poly)):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            inside = not inside
        j = i
    return inside


def first_zone(x, y):
    # Same rule as zoneForPoint in packages/shared/geo.ts: first polygon in file order wins.
    for z in ZONES:
        if pip(x, y, z["polygon"]):
            return z["id"]
    return None


def point_in(zone_id, margin=30):
    poly = ZONE_BY_ID[zone_id]["polygon"]
    xs = [p[0] for p in poly]
    ys = [p[1] for p in poly]
    for _ in range(2000):
        x = rng.uniform(min(xs) + margin, max(xs) - margin)
        y = rng.uniform(min(ys) + margin, max(ys) - margin)
        if first_zone(x, y) == zone_id:
            return round(x), round(y)
    raise RuntimeError(f"no point found in {zone_id}")


LANG_EXTRA = ["en", "en", "en", "de", "fr", "es", "hu", "it"]


def languages():
    langs = ["ro"]
    for lang in rng.sample(LANG_EXTRA, rng.randint(0, 2)):
        if lang not in langs:
            langs.append(lang)
    return langs


def profile(pid, role, dept, zone_id, skills, shift=SHIFT, status="liber", capacity=1, manual_by=None, coord_zones=None):
    x, y = point_in(zone_id)
    manual = manual_by is not None
    p = {
        "id": pid,
        "name": name(),
        "role": role,
        "department": dept,
        "skills": skills,
        "languages": languages(),
        "shift": dict(shift),
        "zone_assignment": {
            "mode": "manual" if manual else "location",
            "manual_zone_id": zone_id if manual else None,
            "current_zone_id": zone_id,
        },
        "status": status,
        "capacity": capacity,
        "active_task_ids": [],
        "last_gps": {"x": x, "y": y, "at": GPS_AT},
        "zone_history": [
            {
                "zone_id": zone_id,
                "from": shift["start"],
                "to": None,
                "source": "manual" if manual else "shift_start",
                "by": manual_by,
            }
        ],
        "stats": {"tasks_done": 0, "tasks_received": 0},
        "simulated": True,
    }
    if coord_zones is not None:
        p["coordinator_zone_ids"] = coord_zones
    return p


# ---------------- coordinators ----------------
COORD_GROUPS = [
    # (home zone, zones owned) — every zone in data/zones.json exactly once
    ("arena", ["arena", "piateta", "hype-acces-est"]),
    ("food-corner", ["central-stage", "food-corner", "promenada-est"]),
    ("promenada-nord", ["fashion-street", "promenada-nord", "sport"]),
    ("parcul-planetelor", ["berarie-parc", "parcul-planetelor", "parcare-autobuz"]),
]
owned = sorted(z for _, zs in COORD_GROUPS for z in zs)
assert owned == sorted(z["id"] for z in ZONES), "every zone must have exactly one zone coordinator"

COORD_SKILLS = ["comunicare_radio", "gestionare_criza", "prim_ajutor"]
coordinators = []
head = profile("stf-001", "coordinator", "coordonare", "piateta", COORD_SKILLS + ["comunicare_presa"],
               capacity=3, coord_zones=[z["id"] for z in ZONES])
head["coordinator_level"] = "head"
coordinators.append(head)
for i, (home, zones) in enumerate(COORD_GROUPS):
    c = profile(f"stf-{i + 2:03d}", "coordinator", "coordonare", home, list(COORD_SKILLS), capacity=3, coord_zones=zones)
    c["coordinator_level"] = "zone"
    coordinators.append(c)

# ---------------- employees ----------------
PLAN = {
    "securitate": ["arena", "arena", "central-stage", "central-stage", "hype-acces-est", "berarie-parc", "parcare-autobuz",
                   "piateta", "food-corner", "promenada-nord", "parcul-planetelor", "sport", "promenada-est"],
    "medical": ["arena", "arena", "central-stage", "parcul-planetelor", "parcul-planetelor", "piateta", "berarie-parc"],
    "curatenie": ["food-corner", "food-corner", "fashion-street", "arena", "central-stage", "piateta", "berarie-parc",
                  "parcul-planetelor", "promenada-nord", "hype-acces-est"],
    "bar_logistica": ["berarie-parc", "berarie-parc", "arena", "food-corner", "promenada-nord", "piateta", "central-stage",
                      "promenada-est", "parcare-autobuz"],
    "tehnic": ["arena", "arena", "central-stage", "central-stage", "piateta", "berarie-parc", "parcul-planetelor"],
}
# Index (inside each department's list) of people on a break / offline / whose shift starts later.
PAUZA = {"securitate": [7], "curatenie": [6], "bar_logistica": [3], "tehnic": [6]}
OFFLINE = {"bar_logistica": [8]}
LATE = {"securitate": [12], "medical": [6], "curatenie": [9], "tehnic": [5]}
NIGHT = {"bar_logistica": [7]}


def skills_for(dept):
    s = {
        "securitate": ["stingator", "gestionare_multimi", "comunicare_radio"],
        "medical": ["prim_ajutor", "defibrilator"],
        "curatenie": ["curatenie_sanitare", "gestionare_deseuri"],
        "bar_logistica": ["stoc_bar", "transport_marfa"],
        "tehnic": ["sunet", "lumini"],
    }[dept][:]
    if dept == "securitate":
        if rng.random() < 0.4: s.append("prim_ajutor")
        if rng.random() < 0.45: s.append("comunicare_copii")
    elif dept == "medical":
        if rng.random() < 0.4: s.append("paramedic")
        if rng.random() < 0.3: s.append("comunicare_copii")
    elif dept == "tehnic":
        if rng.random() < 0.55: s.append("electrician")
        if rng.random() < 0.3: s.append("it_retea")
    elif dept == "bar_logistica":
        if rng.random() < 0.3: s.append("permis_motostivuitor")
    elif dept == "curatenie":
        if rng.random() < 0.2: s.append("prim_ajutor")
    return s


# Zone coordinator id per zone (manual assignments are made "by" them).
coord_of = {z: f"stf-{i + 2:03d}" for i, (_, zs) in enumerate(COORD_GROUPS) for z in zs}

employees = []
n = len(coordinators) + 1
for dept, zones in PLAN.items():
    for i, zone in enumerate(zones):
        shift = SHIFT
        status = "liber"
        if i in LATE.get(dept, []): shift = LATE_SHIFT
        if i in NIGHT.get(dept, []): shift = NIGHT_SHIFT
        if i in PAUZA.get(dept, []): status = "pauza"
        if i in OFFLINE.get(dept, []): status = "offline"
        # Some people are pinned to a zone by their coordinator (manual mode), the rest follow GPS.
        manual_by = coord_of[zone] if rng.random() < 0.15 else None
        capacity = 2 if dept == "tehnic" and i < 2 else 1
        employees.append(profile(f"stf-{n:03d}", "employee", dept, zone, skills_for(dept), shift, status, capacity, manual_by))
        n += 1

OUT.mkdir(parents=True, exist_ok=True)
(OUT / "coordinators.json").write_text(json.dumps(coordinators, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
(OUT / "employees.json").write_text(json.dumps(employees, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
print(f"wrote {len(coordinators)} coordinators, {len(employees)} employees to {OUT}")
