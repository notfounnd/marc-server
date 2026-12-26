/**
 * The daemon's process entry: it listens, writes its runtime state, reconciles the hosts a previous daemon left, and
 * stops when it is asked to. A stop closes the HTTP server, and the server's close stops the hosts; the process exits
 * only after that, so no second, parallel shutdown path exists.
 */
import { once } from "node:events";
import type http from "node:http";
import type { DaemonConfig } from "../core/types.js";
import {
  createRuntimeState,
  removeDaemonRuntimeState,
  writeDaemonRuntimeState
} from "./lifecycle.js";
import type { DaemonServer } from "./server.js";

/**
 * Starts the daemon's process around a created server: it listens, writes its runtime state, reconciles the hosts a
 * previous daemon left, and installs the stop on the signals.
 */
export async function startDaemonProcess(
  server: DaemonServer,
  config: DaemonConfig
): Promise<http.Server> {
  await new Promise<void>((resolve) =>
    server.listen(config.port, config.host, resolve)
  );
  void server.codexHosts
    .releaseStaleOwners()
    .catch(() => undefined)
    .then(() => server.codexHosts.hosts.reconcile())
    .catch(() => undefined)
    .then(() => server.codexHosts.recoverStartup())
    .catch(() => undefined);
  if (config.mode === "detached") {
    await writeDaemonRuntimeState(await createRuntimeState(config));
    server.on("close", () => {
      void removeDaemonRuntimeState(config.dataDir).catch(() => undefined);
    });
  }
  installDaemonStop(server);
  return server;
}

/**
 * Closes the server, drops its open connections so a live event stream cannot hold the close, and resolves once the
 * close has run and the hosts have stopped.
 */
export function stopDaemonServer(server: DaemonServer): Promise<void> {
  const closed = once(server, "close");
  server.close();
  server.closeAllConnections();
  return closed.then(() => server.codexHosts.stopped());
}

/** A SIGINT or SIGTERM stops the server, and the process exits after the stop. */
export function installDaemonStop(server: DaemonServer): void {
  const stop = (): void => {
    void stopDaemonServer(server).finally(() => process.exit(0));
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}
