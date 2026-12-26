const WORKSPACE_CHANGED_HEADER = "event: workspace-changed\n";
const DATA_PREFIX = "data: ";

/** Whether one server-sent event block is a workspace-changed event for the thread. */
export function eventHasThreadId(block: string, threadId: string): boolean {
  // Only the first data line is read, and only for a workspace-changed block; other blocks are not parsed.
  return (
    block.startsWith(WORKSPACE_CHANGED_HEADER) &&
    block
      .split("\n")
      .filter((line) => line.startsWith(DATA_PREFIX))
      .slice(0, 1)
      .map(
        (line) =>
          JSON.parse(line.slice(DATA_PREFIX.length)) as { threadId?: string }
      )
      .some((payload) => payload.threadId === threadId)
  );
}
