"""Generates data/events.json — MOCK lineup for the demo (artists are plausible, set times are fictional).
Three nights, Fri 17 – Sun 19 July 2026, evenings 18:00–03:00 (Europe/Bucharest, +03:00).
Includes overlapping sets and late-night acts ending after 02:00 (for "ultimul autobuz" questions).
Run: python scripts/gen-events.py
"""
import json
from datetime import datetime, timedelta
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "data" / "events.json"
DAYS = {1: "2026-07-17", 2: "2026-07-18", 3: "2026-07-19"}

# (day, venue_poi_id, start "HH:MM", duration_min, artist, title, genre)
LINEUP = [
    # --- Day 1, Friday ---
    (1, "loc-a", "19:00", 60, "Alina Eremia", None, "pop"),
    (1, "loc-a", "20:30", 75, "The Motans", None, "pop"),
    (1, "loc-a", "22:15", 90, "INNA", None, "dance-pop"),
    (1, "loc-a", "00:15", 105, "Purple Disco Machine", None, "nu-disco"),
    (1, "loc-b", "20:00", 90, "Lupu", "DJ set", "house"),
    (1, "loc-b", "22:00", 90, "Killa Fonic", None, "hip-hop"),
    (1, "loc-b", "23:45", 90, "Meduza", "DJ set", "house"),
    (1, "loc-b", "01:30", 75, "Arapu", "Closing set", "techno"),
    (1, "loc-c", "19:30", 120, "Vama", "Live la Berărie", "rock"),
    (1, "loc-c", "22:00", 120, "Taraf de Costinești", "Muzică de petrecere", "folk"),
    (1, "loc-d", "20:00", 75, "Open mic NIBIRU", "Stand-up open mic", "comedy"),
    (1, "loc-d", "21:45", 75, "Micutzu", "Stand-up show", "comedy"),
    (1, "exp-i", "21:00", 50, "NIBIRU Space Theatre", "Călătorie spre Nibiru (show imersiv)", "show"),
    (1, "music-t", "22:00", 180, "DJ Bus Crew", "Party pe The Bus", "afro house"),
    (1, "music-r", "23:00", 210, "Eclipse Residents", "Eclipse Night", "techno"),
    # --- Day 2, Saturday (demo night) ---
    (2, "loc-a", "19:00", 60, "Irina Rimes", None, "pop"),
    (2, "loc-a", "20:30", 75, "Carla's Dreams", None, "pop"),
    (2, "loc-a", "22:15", 90, "Alan Walker", None, "edm"),
    (2, "loc-a", "00:15", 90, "Smiley", None, "pop"),
    (2, "loc-a", "01:45", 75, "Afrojack", "Closing set", "edm"),
    (2, "loc-b", "20:00", 90, "Subcarpați", None, "folk-electro"),
    (2, "loc-b", "21:45", 90, "Topic", "DJ set", "dance"),
    (2, "loc-b", "23:30", 90, "Delia", None, "pop"),
    (2, "loc-b", "01:15", 90, "Imanbek", "Late set", "slap house"),
    (2, "loc-c", "19:30", 120, "Bucovina", "Live la Berărie", "folk-metal"),
    (2, "loc-c", "22:00", 150, "Fanfara Transilvania", "Fanfară & party", "brass"),
    (2, "loc-d", "20:00", 75, "Bordea", "Stand-up show", "comedy"),
    (2, "loc-d", "21:45", 75, "Costel Bojog", "Stand-up show", "comedy"),
    (2, "loc-d", "23:30", 60, "Open mic NIBIRU", "Late-night open mic", "comedy"),
    (2, "exp-i", "21:00", 50, "NIBIRU Space Theatre", "Călătorie spre Nibiru (show imersiv)", "show"),
    (2, "exp-i", "23:00", 50, "NIBIRU Space Theatre", "Laser show", "show"),
    (2, "music-v", "20:00", 120, "Piațeta Live Band", "Acoustic sunset", "acoustic"),
    (2, "music-t", "22:00", 240, "DJ Bus Crew", "Party pe The Bus", "afro house"),
    (2, "music-r", "23:30", 210, "Eclipse Residents", "Eclipse Night", "techno"),
    (2, "music-s", "19:00", 180, "Domeniile Mitroi Sessions", "Wine & vinyl", "lounge"),
    # --- Day 3, Sunday ---
    (3, "loc-a", "19:00", 60, "Antonia", None, "pop"),
    (3, "loc-a", "20:30", 75, "Andra", None, "pop"),
    (3, "loc-a", "22:15", 90, "Sean Paul", None, "dancehall"),
    (3, "loc-a", "00:15", 90, "Felix Jaehn", None, "dance"),
    (3, "loc-b", "20:00", 90, "Alex Velea", None, "pop"),
    (3, "loc-b", "21:45", 90, "Dirty Nano", "DJ set", "dance"),
    (3, "loc-b", "23:30", 150, "Armin van Buuren", "Extended set", "trance"),
    (3, "loc-c", "19:30", 120, "Trooper", "Live la Berărie", "rock"),
    (3, "loc-c", "22:00", 120, "Taraf de Costinești", "Muzică de petrecere", "folk"),
    (3, "loc-d", "20:30", 90, "Best of NIBIRU Comedy", "Gala de stand-up", "comedy"),
    (3, "exp-i", "21:00", 50, "NIBIRU Space Theatre", "Călătorie spre Nibiru (show imersiv)", "show"),
    (3, "music-t", "22:00", 240, "DJ Bus Crew", "Ultimul party pe The Bus", "afro house"),
    (3, "music-r", "23:00", 180, "Eclipse Residents", "Eclipse Closing", "techno"),
]


def at(day: int, hhmm: str) -> datetime:
    h, m = map(int, hhmm.split(":"))
    d = datetime.fromisoformat(DAYS[day] + "T00:00:00+03:00")
    # times before 06:00 belong to the same night, i.e. the next calendar day
    return d + timedelta(days=1 if h < 6 else 0, hours=h, minutes=m)


events = []
for i, (day, venue, start, dur, artist, title, genre) in enumerate(LINEUP, 1):
    s = at(day, start)
    e = s + timedelta(minutes=dur)
    events.append({
        "id": f"ev-{i:03d}",
        "title": title or artist,
        "artist": artist,
        "venue_poi_id": venue,
        "starts_at": s.isoformat(),
        "ends_at": e.isoformat(),
        "genre": genre,
        "description": f"MOCK — program fictiv pentru demo (ziua {day}).",
    })

OUT.write_text(json.dumps(events, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
late = [e["artist"] for e in events if e["ends_at"][11:13] in ("02", "03")]
print(f"wrote {len(events)} events; ending 02:00-03:59: {late}")
