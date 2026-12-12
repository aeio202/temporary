// Shared domain types for server + web. Plain TS, imported by relative path (no build step).
// Coordinates: x,y are pixels on the stitched map image (origin top-left, y grows downwards).

export const POI_CATEGORIES = [
  "venue", "experience", "sport", "music_spot",
  "facility_toilet", "facility_bar", "facility_medical", "facility_water", "facility_atm",
  "facility_locker", "facility_info",
  "food", "cafe", "fashion", "partner", "transport", "parking", "entrance",
] as const;
export type PoiCategory = (typeof POI_CATEGORIES)[number];

export interface Poi {
  id: string;
  name: string;
  category: PoiCategory;
  legend_number: string | null;
  x: number | null;
  y: number | null;
  zone_id: string | null;
  description: string | null;
  tags: string[];
}

export interface Zone {
  id: string;
  name: string;
  /** [[x, y], ...] in image pixels */
  polygon: [number, number][];
  capacity_estimate: number | null;
}

export interface EventItem {
  id: string;
  title: string;
  artist: string;
  venue_poi_id: string;
  starts_at: string;
  ends_at: string;
  genre: string | null;
  description: string | null;
}

export const INTENTS = [
  "schedule", "directions", "food", "drink", "water", "toilet", "transport", "queue", "crowd",
  "safety", "medical", "lost_found", "tickets_payment", "info", "complaint", "smalltalk", "other",
] as const;
export type Intent = (typeof INTENTS)[number];

export interface FanMessage {
  id: string;
  session_id: string;
  text: string;
  lang: string | null;
  intent: Intent | null;
  urgency: number | null;
  zone_id: string | null;
  user_x: number | null;
  user_y: number | null;
  created_at: string;
}

export const INCIDENT_TYPES = ["medical", "security", "crowd", "lost_person", "technical", "cleanliness", "other"] as const;
export type IncidentType = (typeof INCIDENT_TYPES)[number];
export type IncidentStatus = "open" | "assigned" | "resolved";
export type IncidentSource = "staff" | "fan_report" | "ai_alert";

export interface Incident {
  id: string;
  type: IncidentType;
  description: string;
  x: number | null;
  y: number | null;
  zone_id: string | null;
  severity: 1 | 2 | 3;
  status: IncidentStatus;
  source: IncidentSource;
  assigned_to: string | null;
  created_at: string;
  updated_at?: string | null;
  assigned_at?: string | null;
  resolved_at?: string | null;
}

export type AlertStatus = "open" | "assigned" | "resolved";
export interface Alert {
  id: string;
  zone_id: string;
  kind: string;
  message: string;
  evidence: AlertEvidence;
  suggested_action: string;
  status: AlertStatus;
  assigned_to?: string | null;
  created_at: string;
  updated_at?: string | null;
}
export interface AlertEvidence {
  window_min: number;
  counts: Record<string, number>;
  message_ids: string[];
  incident_ids?: string[];
  baseline?: number;
  summary?: string;
  /** Where to draw the alert on the map (defaults to the zone centroid). */
  anchor?: { x: number; y: number };
}

/** Payload of an inline map card in the fan chat. */
export interface MapCard {
  pois: { id: string; name: string; category: PoiCategory; x: number; y: number; distance_m: number | null }[];
  user: { x: number; y: number } | null;
  /** Walking path from the user to pois[0] (image pixels), when the user's position is known. */
  route?: { points: [number, number][]; distance_m: number } | null;
}

/** Server-sent events emitted by POST /api/chat */
export type ChatStreamEvent =
  | { type: "text"; text: string }
  | { type: "tool"; name: string }
  | { type: "map"; card: MapCard }
  | { type: "incident"; id: string }
  | { type: "error"; message: string }
  | { type: "done" };
