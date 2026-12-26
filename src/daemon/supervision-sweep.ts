import { expireState } from "../core/activation-supervision-records.js";
export { expireState };
import type { ActivationServices } from "./activation-views.js";
import type { ThreadScope } from "./thread-store.js";
import type { PassOutcome } from "./supervision-pass.js";
import { supervisionOf } from "./supervision-pass.js";

/** One thread's expiry sweep, inside its queue. A thread without supervision state is left unchanged. */
export async function sweepThreadIn(
  services: ActivationServices,
  scope: ThreadScope,
  now: string
): Promise<PassOutcome> {
  const result = await services.threads.update<boolean>(scope, (file) => {
    const current = supervisionOf(file);
    if (current.records.length === 0) return { value: false };
    const next = expireState(current, now);
    if (next === current) return { value: false };
    return { value: true, file: { ...file, supervision: next } };
  });
  if (result.status !== "done") return "unchanged";
  return result.value ? "changed" : "unchanged";
}
