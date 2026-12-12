// Types for the staff chat + task dispatch backend. In-memory runtime state; seeds in data/staff/*.json.

export const DEPARTMENTS = ["securitate", "medical", "curatenie", "bar_logistica", "tehnic", "coordonare"] as const;
export type DepartmentId = (typeof DEPARTMENTS)[number];
export const WORK_DEPARTMENTS = ["securitate", "medical", "curatenie", "bar_logistica", "tehnic"] as const;

export interface Department {
  id: DepartmentId;
  name: string;
  icon: string;
  description: string;
  default_skills: string[];
}

export const STAFF_STATUSES = ["liber", "ocupat", "pauza", "offline"] as const;
export type StaffStatus = (typeof STAFF_STATUSES)[number];

export interface ZoneHistoryEntry {
  zone_id: string | null;
  from: string;
  to: string | null;
  source: "manual" | "gps" | "shift_start";
  by: string | null;
}

export interface StaffProfile {
  id: string;
  name: string;
  role: "coordinator" | "employee";
  department: DepartmentId;
  skills: string[];
  languages: string[];
  shift: { start: string; end: string };
  zone_assignment: { mode: "manual" | "location"; manual_zone_id: string | null; current_zone_id: string | null };
  coordinator_zone_ids?: string[];
  /** Coordinators only: "head" owns every zone, "zone" owns coordinator_zone_ids. */
  coordinator_level?: "head" | "zone";
  status: StaffStatus;
  capacity: number;
  active_task_ids: string[];
  last_gps: { x: number; y: number; at: string };
  zone_history: ZoneHistoryEntry[];
  stats: { tasks_done: number; tasks_received: number };
  simulated: boolean;
  /** Optimistic-concurrency version, incremented on every assignment / release. Runtime only. */
  version: number;
  /** Task that last took this person (for concurrency.lost_to). Runtime only. */
  last_task_id: string | null;
}

export const TASK_TYPES = [
  "medical", "securitate", "copil_pierdut", "toaleta", "curatenie", "tehnic", "bar_logistica", "aglomeratie", "altele",
] as const;
export type TaskType = (typeof TASK_TYPES)[number];
export type TaskStatus = "in_coada" | "asignat" | "rezolvat";
export type Priority = "urgent" | "normal";

export interface Assignee {
  staff_id: string;
  assigned_at: string;
  distance_m: number | null;
  score: number | null;
  reason: string;
  /** worker = does the job (counts against capacity); coordinator = informed / supervises (does not). */
  role: "worker" | "coordinator";
}

export interface Task {
  id: string;
  source: "fan_report" | "staff" | "ai_alert";
  incident_id?: string;
  reporter_id: string;
  type: TaskType;
  priority: Priority;
  severity: 1 | 2 | 3;
  description: string;
  x: number | null;
  y: number | null;
  zone_id: string | null;
  status: TaskStatus;
  assignees: Assignee[];
  required_count: number;
  required_skills: string[];
  /** SPECIAL TAG: set when the best candidate was taken by another task (or changed) before we could assign. */
  concurrency: { conflicted: boolean; moves: number; lost_to: { staff_id: string; winning_task_id: string | null; at: string }[] };
  queued_at?: string;
  from_queue?: boolean;
  escalated: boolean;
  escalation_level: 0 | 1 | 2;
  escalated_at?: string;
  channel_id?: string;
  /** Extra channels that got a system message (copil_pierdut: zone + neighbour zones + securitate). */
  notified_channel_ids?: string[];
  created_at: string;
  resolved_at?: string;
  resolved_by?: string;
  /** Event log (also posted as system messages in the incident channel once it exists). */
  events: { at: string; text: string }[];
  simulated: boolean;
}

export type ChannelKind = "broadcast" | "zone" | "department" | "incident" | "dm";

export interface Channel {
  id: string;
  kind: ChannelKind;
  name: string;
  zone_id?: string;
  department?: DepartmentId;
  task_id?: string;
  member_ids: string[];
  archived: boolean;
  created_at: string;
  archived_at?: string;
}

export interface Message {
  id: string;
  channel_id: string;
  author_id: string;
  text: string;
  created_at: string;
  kind: "text" | "system";
  read_by: Record<string, string>;
}

export interface RoutingRule {
  department: DepartmentId;
  required_skills?: string[];
  bonus_skills?: string[];
  extra?: { department: DepartmentId; count: number }[];
  notify?: string[];
  zone_coordinator?: boolean;
  urgent?: boolean;
}

/** Throw from staff modules; the routers turn it into an HTTP status. */
export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
