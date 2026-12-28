/**
 * The origin of an MCP process as it travels from the MCP process to the daemon. `captured` names the nearest Claude
 * pid and its start on the wire. `lost` and `unavailable` are not verified: the daemon never falls back to the
 * parent of the MCP process for them.
 */
export type OriginWire =
  | { state: "captured"; pid: number; start: string }
  | { state: "lost" }
  | { state: "unavailable"; reason: string };

/** The origin field of a body: absent (an MCP process from before the update), a valid origin, or malformed. */
export type OriginField = OriginWire | "absent" | "invalid";

/** Reads the origin field of a body. A body without the field is `absent`, which keeps the legacy rule. */
export function originFieldOf(value: unknown): OriginField {
  if (value === undefined) return "absent";
  if (!isRecord(value)) return "invalid";
  if (value.state === "lost") return { state: "lost" };
  if (value.state === "unavailable") return unavailableOf(value.reason);
  if (value.state === "captured") return capturedOf(value.pid, value.start);
  return "invalid";
}

function unavailableOf(reason: unknown): OriginField {
  if (typeof reason !== "string" || reason === "") return "invalid";
  return { state: "unavailable", reason };
}

function capturedOf(pid: unknown, start: unknown): OriginField {
  if (typeof pid !== "number" || !Number.isSafeInteger(pid) || pid <= 0) {
    return "invalid";
  }
  if (typeof start !== "string" || start === "") return "invalid";
  return { state: "captured", pid, start };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
