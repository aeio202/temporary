"""Builds apps/web/public/map/nibiru-map.png from the phone screenshots in assets/.

The official 2D map only exists as app screenshots, so we stitch them:
  - map-2d_v1.png + map-2d_v2.png -> main resort map (v2 is offset dx=563, dy=-52, measured)
  - parking-bus.png (same zoom as v1)  -> west strip: parking, heliport, bus station
  - railway column from v1 is repeated on the west strip's right edge
  - "GARA COSTINESTI" label from legend-2.png (1.62x zoom) scaled down, bottom of west strip
Run: python scripts/stitch-map.py   (needs Pillow)
If you get the real full-resolution map, drop it in at the same path and re-check the POI positions in data/pois.json.
"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
A = ROOT / "assets"
OUT = ROOT / "apps/web/public/map/nibiru-map.png"

v1 = Image.open(A / "map-2d_v1.png").convert("RGB")
v2 = Image.open(A / "map-2d_v2.png").convert("RGB")
pb = Image.open(A / "parking-bus.png").convert("RGB")
l2 = Image.open(A / "legend-2.png").convert("RGB")

MAIN_H = 1363                     # map rows 314..1676 in v1, 262..1624 in v2
main = Image.new("RGB", (563 + 921, MAIN_H))
main.paste(v1.crop((0, 314, 921, 314 + MAIN_H)), (0, 0))
main.paste(v2.crop((0, 262, 921, 262 + MAIN_H)), (563, 0))

WEST_W, GAP = 921, 9
GREEN = (164, 245, 144)
W = WEST_W + GAP + main.width
canvas = Image.new("RGB", (W, MAIN_H), GREEN)

# parking / heliport / bus station: pb rows 778..1180 align with main rows 0..402 (crossing road aligned)
strip = pb.crop((0, 778, 921, 1868))   # includes the top of the official legend panel
canvas.paste(strip, (0, 0))

# railway: v1 columns 0..28 hold one track; repeat it to the west of the main map
track = v1.crop((0, 314, 28, 314 + MAIN_H))
canvas.paste(track, (WEST_W + GAP - 28, 0))
canvas.paste(track.crop((0, 0, GAP, MAIN_H)), (WEST_W, 0))

# Gara Costinesti label
label = l2.crop((520, 1515, 790, 1625))
label = label.resize((int(label.width / 1.62), int(label.height / 1.62)), Image.LANCZOS)
canvas.paste(label, (WEST_W - label.width - 40, MAIN_H - label.height - 60))

canvas.paste(main, (WEST_W + GAP, 0))
OUT.parent.mkdir(parents=True, exist_ok=True)
canvas.save(OUT, optimize=True)
print("wrote", OUT, canvas.size)
