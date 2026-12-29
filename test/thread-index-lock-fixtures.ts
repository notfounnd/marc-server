import { withWorkspaceWriteLock } from "../src/core/write-coordination.js";

/** The rejection of a promise as its code-bearing error, or undefined when it resolves. */
export function failureOf(
  promise: Promise<unknown>
): Promise<{ code?: string } | undefined> {
  return promise.then(
    () => undefined,
    (error: { code?: string }) => error
  );
}

/**
 * Holds the thread index lock, as a rebuild in progress would, until the returned release is awaited.
 * The lock is taken through the same cooperative lock file the product uses.
 */
export async function holdIndexLock(
  marcPath: string
): Promise<() => Promise<void>> {
  let entered: () => void = () => undefined;
  const enteredPromise = new Promise<void>((resolve) => {
    entered = resolve;
  });
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const holder = withWorkspaceWriteLock(marcPath, "thread-index", async () => {
    entered();
    await released;
  });
  await enteredPromise;
  return async () => {
    release();
    await holder;
  };
}
