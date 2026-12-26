import assert from "node:assert/strict";
import test from "node:test";

/** The copy module loads dynamically, as the other sessions tests do, so the typecheck never reaches its JSX. */
const copyUrl = new URL("../src/ui/thread-sessions-copy.tsx", import.meta.url)
  .href;

type Copy = {
  writeText: (text: string) => Promise<void>;
  notify: (message: string, kind?: "error") => void;
  t: (key: string) => string;
};

const { copyRemoteCommand } = (await import(copyUrl)) as {
  copyRemoteCommand: (copy: Copy, line: string) => void;
};

/** The line the daemon builds: the runtime of the server, the workspace, the thread's suffix and the profile. */
const LINE =
  "'C:/Tools/node.exe' 'C:/Projetos/marc/dist/cli.js' 'codex-open' '--workspace' 'C:/Projetos/marc' '--thread' '019f2a3b' '--profile' 'codex-dev'";
const GENERIC = "Could not copy the command";

type Calls = {
  written: string[];
  notes: Array<[string, string | undefined]>;
  notified: Promise<void>;
};

/** A copy whose browser write resolves or refuses, with every call recorded. */
function copyOf(writeOutcome: "accepts" | "refuses"): {
  copy: Copy;
  record: Calls;
} {
  // The notice is the last thing the copy does: its promise settles when the first notice arrives.
  let announce: () => void = () => undefined;
  const notified = new Promise<void>((resolve) => {
    announce = resolve;
  });
  const record: Calls = { written: [], notes: [], notified };
  const WRITE_BY_OUTCOME: Record<"accepts" | "refuses", () => void> = {
    accepts: () => undefined,
    refuses: () => {
      throw new Error("write refused");
    }
  };
  const copy: Copy = {
    writeText: async (text) => {
      record.written.push(text);
      WRITE_BY_OUTCOME[writeOutcome]();
    },
    notify: (message, kind) => {
      record.notes.push([message, kind]);
      announce();
    },
    t: (key) => key
  };
  return { copy, record };
}

test("the daemon's line is written inside the click, before any daemon call", () => {
  const { copy, record } = copyOf("accepts");
  copyRemoteCommand(copy, LINE);
  assert.deepEqual(record.written, [LINE]);
});

test("a line the browser accepts shows Command copied, with no error notice", async () => {
  const { copy, record } = copyOf("accepts");
  copyRemoteCommand(copy, LINE);
  await record.notified;
  assert.deepEqual(record.notes, [["Command copied", undefined]]);
});

test("a line the browser refuses shows the generic notice", async () => {
  const { copy, record } = copyOf("refuses");
  copyRemoteCommand(copy, LINE);
  await record.notified;
  assert.deepEqual(record.notes, [[GENERIC, "error"]]);
});

test("the copied line carries no token and no shell operator", () => {
  assert.doesNotMatch(LINE, /token|[&|;<>]/i);
});
