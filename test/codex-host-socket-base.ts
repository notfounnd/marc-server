// The socket base the Codex host tests inject. It sits under each test's own data directory, so no test touches the
// user's real per-user base, and the socket path stays short enough for the socket limit.
import path from "node:path";

/** The socket base of one test: a folder of its own data directory. */
export function testSocketBase(dataDir: string): string {
  return path.join(dataDir, "h");
}
