"""Downloads the location-card photos listed in data/location-photos.json into apps/web/public/locations/.

The photos are third-party ("all rights reserved"), so they are git-ignored and fetched on each machine instead of
being committed. Run: python scripts/fetch-location-photos.py
"""
import json
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "apps/web/public/locations"
OUT.mkdir(parents=True, exist_ok=True)

for item in json.loads((ROOT / "data/location-photos.json").read_text(encoding="utf-8")):
    dest = OUT / item["file"]
    if dest.exists():
        print(f"ok      {dest.name} (already there)")
        continue
    req = urllib.request.Request(item["url"], headers={"User-Agent": "Mozilla/5.0 (photo fetch)"})
    with urllib.request.urlopen(req, timeout=30) as r:
        dest.write_bytes(r.read())
    print(f"fetched {dest.name} ({dest.stat().st_size // 1024} KB) from {item['credit']}")
