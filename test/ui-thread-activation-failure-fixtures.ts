import type { ServerFailure } from "../src/ui/thread-activation-failures.js";

/** A failed answer or read whose body is JSON the panel does not recognize: it shows the generic line. */
export const UNUSABLE_FAILURE: ServerFailure = { kind: "unusable" };

/** A refusal with a reason the panel knows. */
export const REFUSED_FAILURE: ServerFailure = {
  kind: "refused",
  reason: "not_awaiting"
};
