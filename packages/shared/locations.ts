// Major locations that get a "diorama" card (3D miniature + live info panels).
// Start: NIBIRU Arena only. Planned: Central Stage, Parc de distracții, Lidl (magazin + padel + tiroliană),
// Berăria, The Fool, Hype Play.

export interface MajorLocation {
  id: string;
  /** Main POI (pin, route target). */
  poiId: string;
  /** Other POIs that belong to this location (e.g. Lidl store + padel + zipline). */
  memberPoiIds: string[];
  /** POIs whose schedule is shown ("Acum pe scenă"). Empty = no program panel. */
  eventVenueIds: string[];
  /** Map area cut out for the diorama, image pixels [x0, y0, x1, y1]. */
  crop: [number, number, number, number];
  /** Accent colour of the card. */
  accent: string;
  /** Short tagline under the title. */
  tagline: { ro: string; en: string };
  /** Hero photo (apps/web/public/locations, fetched by scripts/fetch-location-photos.py) + credit shown on the card. */
  photo: { src: string; credit: string };
}

export const MAJOR_LOCATIONS: MajorLocation[] = [
  {
    id: "arena",
    poiId: "loc-a",
    memberPoiIds: ["loc-a", "vip-vip", "vip-uvip"],
    eventVenueIds: ["loc-a"],
    crop: [1500, 880, 1920, 1250],
    accent: "#ec1c8c",
    tagline: { ro: "Scena principală · concertele mari", en: "Main stage · the big concerts" },
    photo: { src: "/locations/arena.webp", credit: "zilesinopti.ro" },
  },
];

export const locationByPoi = (poiId: string | null | undefined) =>
  poiId ? (MAJOR_LOCATIONS.find((l) => l.poiId === poiId || l.memberPoiIds.includes(poiId)) ?? null) : null;

export const locationById = (id: string) => MAJOR_LOCATIONS.find((l) => l.id === id) ?? null;

/** Live info for one location card (GET /api/locations/:id). */
export interface LocationInfo {
  id: string;
  name: string;
  zone: string | null;
  poi: { id: string; name: string; category: string; legend_number: string | null; x: number; y: number };
  distance_m: number | null;
  route: { points: [number, number][]; distance_m: number } | null;
  now: { artist: string; title: string; start: string; end: string }[];
  next: { artist: string; title: string; start: string; end: string }[];
  clock: string;
  crowd: { score: number; level: "calm" | "moderate" | "busy"; messages: number; incidents: number };
  nearby: { id: string; name: string; category: string; x: number; y: number; distance_m: number }[];
}
