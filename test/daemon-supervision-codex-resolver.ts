import type { CodexResolverPort } from "../src/daemon/codex-resolver.js";
type Resolution = Awaited<ReturnType<CodexResolverPort["resolve"]>>;

/** The resolver the harness gives a turn: a native path (the fixture by default), or the no-candidate diagnostic. */
export function resolverOf(
  {
    executable,
    resolution = "found"
  }: { executable?: string; resolution?: "found" | "missing" },
  fixturePath: string
): CodexResolverPort {
  const BY_RESOLUTION: Record<"found" | "missing", () => Resolution> = {
    missing: () => ({
      status: "diagnostic",
      detail: "no codex candidate exists"
    }),
    found: () => ({
      status: "resolved",
      nativePath: executable ?? fixturePath,
      origin: "native via PATH",
      packageEnv: {}
    })
  };
  return {
    resolve: async () => BY_RESOLUTION[resolution]()
  };
}
