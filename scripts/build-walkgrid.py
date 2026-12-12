"""Builds data/walkgrid.bin from the official map (nibiru-map-2026.webp): a coarse walkability grid used for routing (A*).

Each CELL x CELL block of the map image becomes one byte:
  0 = blocked (stalls, buildings, trees, water, labels)
  1 = walkway (beige alleys, grey plazas / parking)       -> preferred
  4 = lawn / open grass                                   -> walkable but costlier
Run: python scripts/build-walkgrid.py [--preview out.png --route x1,y1,x2,y2 ...]
"""
import argparse
import heapq
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
MAP = ROOT / "apps/web/public/map/nibiru-map-2026.webp"
OUT_BIN = ROOT / "data/walkgrid.bin"
OUT_META = ROOT / "data/walkgrid.json"
CELL = 6  # ~2 m per cell at 0.338 m/px

im = np.asarray(Image.open(MAP).convert("RGB")).astype(np.int16)
R, G, B = im[..., 0], im[..., 1], im[..., 2]
walk = (R >= 215) & (G >= 195) & (B >= 165) & (R - B <= 75) & (G >= B - 8)       # beige / light grey, not pink
lawn = (G >= 200) & (G - R >= 40) & (G - B >= 40)                                   # grass, open fields

H, W = R.shape
gh, gw = H // CELL, W // CELL
def blocks(mask):
    return mask[: gh * CELL, : gw * CELL].reshape(gh, CELL, gw, CELL).mean(axis=(1, 3))
fw, fl = blocks(walk), blocks(lawn)
grid = np.zeros((gh, gw), dtype=np.uint8)
grid[(fw + fl) >= 0.6] = 4
grid[fw >= 0.5] = 1

# The rail crossing (between the west strip and the resort) is drawn grey with rails on top: force it open.
for (x0, y0, x1, y1) in [(1344, 490, 1533, 550)]:
    grid[y0 // CELL : y1 // CELL + 1, x0 // CELL : x1 // CELL + 1] = 1
# The printed legend panel (bottom-left) is green like a lawn, but it is not a place: block it.
for (x0, y0, x1, y1) in [(0, 600, 1335, H)]:
    grid[y0 // CELL : y1 // CELL + 1, x0 // CELL : x1 // CELL + 1] = 0

# Keep only the largest connected walkable region (8-connected), so endpoints never snap into isolated pockets.
def largest_component(g):
    lab = np.zeros(g.shape, dtype=np.int32)
    sizes = [0]
    cur = 0
    for sy in range(gh):
        for sx in range(gw):
            if g[sy, sx] and not lab[sy, sx]:
                cur += 1
                stack = [(sy, sx)]
                lab[sy, sx] = cur
                n = 0
                while stack:
                    y, x = stack.pop()
                    n += 1
                    for dy in (-1, 0, 1):
                        for dx in (-1, 0, 1):
                            ny, nx = y + dy, x + dx
                            if 0 <= ny < gh and 0 <= nx < gw and g[ny, nx] and not lab[ny, nx]:
                                lab[ny, nx] = cur
                                stack.append((ny, nx))
                sizes.append(n)
    keep = int(np.argmax(sizes))
    out = g.copy()
    out[lab != keep] = 0
    return out, sizes[keep], sum(sizes)

grid, kept, total = largest_component(grid)
print(f"kept largest component: {kept}/{total} walkable cells")

OUT_BIN.write_bytes(grid.tobytes())
OUT_META.write_text(json.dumps({"cell": CELL, "width": int(gw), "height": int(gh), "costs": {"blocked": 0, "walkway": 1, "lawn": 4}}, indent=1) + "\n")
print(f"grid {gw}x{gh}, walkway {np.mean(grid == 1):.0%}, lawn {np.mean(grid == 4):.0%}, blocked {np.mean(grid == 0):.0%}")


def astar(sx, sy, tx, ty):
    def snap(x, y):
        cx, cy = int(x) // CELL, int(y) // CELL
        best = None
        for r in range(0, 40):
            for dy in range(-r, r + 1):
                for dx in range(-r, r + 1):
                    if max(abs(dx), abs(dy)) != r:
                        continue
                    nx, ny = cx + dx, cy + dy
                    if 0 <= nx < gw and 0 <= ny < gh and grid[ny, nx]:
                        d = dx * dx + dy * dy
                        if best is None or d < best[0]:
                            best = (d, nx, ny)
            if best:
                return best[1], best[2]
        return cx, cy
    s, t = snap(sx, sy), snap(tx, ty)
    openh = [(0, s)]
    g = {s: 0}
    came = {}
    while openh:
        _, cur = heapq.heappop(openh)
        if cur == t:
            break
        cx, cy = cur
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)):
            nx, ny = cx + dx, cy + dy
            if not (0 <= nx < gw and 0 <= ny < gh) or not grid[ny, nx]:
                continue
            step = (1.4142 if dx and dy else 1) * grid[ny, nx]
            ng = g[cur] + step
            if ng < g.get((nx, ny), 1e18):
                g[(nx, ny)] = ng
                came[(nx, ny)] = cur
                h = math.hypot(tx // CELL - nx, ty // CELL - ny)
                heapq.heappush(openh, (ng + h, (nx, ny)))
    if t not in came and t != s:
        return None
    path = [t]
    while path[-1] != s:
        path.append(came[path[-1]])
    return [((x + 0.5) * CELL, (y + 0.5) * CELL) for x, y in reversed(path)]


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--preview")
    ap.add_argument("--route", action="append", default=[])
    a = ap.parse_args()
    if a.preview:
        img = Image.open(MAP).convert("RGB")
        ov = Image.new("RGBA", img.size, (0, 0, 0, 0))
        d = ImageDraw.Draw(ov)
        for y in range(gh):
            for x in range(gw):
                c = {0: (255, 0, 0, 70), 1: None, 4: (0, 120, 255, 50)}[int(grid[y, x])]
                if c:
                    d.rectangle([x * CELL, y * CELL, x * CELL + CELL - 1, y * CELL + CELL - 1], fill=c)
        for r in a.route:
            x1, y1, x2, y2 = map(float, r.split(","))
            p = astar(x1, y1, x2, y2)
            if p:
                d.line(p, fill=(236, 28, 140, 255), width=6)
                print("route", r, "points", len(p))
            else:
                print("route", r, "NO PATH")
        Image.alpha_composite(img.convert("RGBA"), ov).convert("RGB").save(a.preview)
