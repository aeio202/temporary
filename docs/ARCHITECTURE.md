# Architecture

```
 Fan (mobile web /app)                      Staff (desktop /staff)
   |  POST /api/chat (SSE stream)              ^  Supabase Realtime (incidents, alerts, fan_messages)
   v                                           |
 +------------------------- apps/server (Express) --------------------------+
 | Chat agent    claude-sonnet-5-5, tool use, streaming                      |
 |   tools: search_events, whats_on_now, get_poi, find_nearest,              |
 |          search_pois, search_kb, show_on_map, report_incident             |
 | Classifier    claude-haiku-5-5 -> fan_messages(intent, urgency, zone)     |
 | Signal engine every 30 s, 5-min window: rules -> Haiku copy -> alerts     |
 | Demo simulator (scripted timeline)                                        |
 +-------------------------------------+------------------------------------+
                                       v
                Supabase Postgres: zones, pois, events, kb_chunks,
                                   fan_messages, incidents, alerts
```

## Decision: tool use over structured data, light RAG only for free text

Most fan questions are **exact lookups**: "când cântă X?", "cea mai apropiată toaletă", "ce e acum pe Arena?".
Vector search is bad at these. Embeddings blur "Arena" and "Central Stage", can't compute "nearest to where I'm standing",
and will happily return a set time from the wrong day. So the agent answers them by **calling tools over structured data**:

| question | tool | data |
|---|---|---|
| when does X play / what's on now | `search_events`, `whats_on_now` | `events` + demo clock |
| where is X | `get_poi` (fuzzy, diacritics-insensitive) | `pois` |
| nearest toilet / bar / medical point | `find_nearest` (distance on map pixels × px→m) | `pois` + user position |
| who sells pizza / coffee | `search_pois` (name + tags) | `pois` |
| rules, transport, prices, lockers… | `search_kb` | `kb_chunks` |

Only genuinely free-text knowledge (FAQ, rules, transport, prices, accessibility) goes through retrieval. That corpus is
small (a few dozen chunks), so we use **Postgres full-text search** (`tsvector` + `unaccent`, prefix terms OR-ed together,
words truncated to 5 characters as cheap Romanian stemming) through the `search_kb()` SQL function. No embeddings, no extra
infrastructure, fully explainable. `pgvector` is the upgrade path if the KB grows or paraphrase recall becomes a problem.

What this buys us for the pitch: answers are **grounded** (the system prompt forbids inventing times; the agent must call a
tool), **cheap** (small tool results instead of stuffed context) and **auditable** (every answer traces back to a row).

## Fan messages are sensors

1. A fan sends a message. The agent answers (streaming) **and**, asynchronously, Haiku classifies it into
   `{intent, urgency 0-3, lang}`. The zone comes from the user's map position (point-in-polygon), not from the LLM.
2. The row lands in `fan_messages`, and Realtime pushes it to the staff dashboard (messages/min, top intents, zone heat).
3. Every 30 s the signal engine aggregates per zone over a sliding 5-minute window using deterministic thresholds:
   water, toilet, queue, crowd, safety and medical intent counts, fan-reported incidents, and spikes against the zone's
   baseline. Rules decide *whether* to alert, so alerts are explainable and testable.
4. Haiku only writes the human copy (Romanian message + suggested action). A partial unique index enforces one open alert
   per (zone, kind).

## Map
`CRS.Simple` + the stitched official 2D map as an `ImageOverlay`. Coordinates are image pixels and nothing is
geo-referenced (deliberate: 24 h, simulated positions). POI positions were estimated from the screenshots and are
corrected by hand in `/admin/pois`.
