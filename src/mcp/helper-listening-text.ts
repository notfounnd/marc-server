/**
 * The Codex part of the listening guidance. The Claude flow keeps its own text in helper.ts and in the
 * managed skill; the Codex notes are shared by the helper topic and tested against the skill, so the two
 * cannot drift apart. Each note states a declared limit where one applies.
 */
export const CODEX_LISTENING_NOTES: readonly string[] = [
  "Codex: mentions wake the session only when the thread's activation policy is on. With the policy off, do not listen, and say so to the human in one line when asked.",
  "Copy mode (codex.copyMode): in remote mode, the workspace's Codex App Server host runs the session, and with the policy on a mention reaches the hosted session that is listening. In no-daemon mode (the default), a mention reaches the TUI through the Codex queue, also only with the policy on.",
  "Codex, governed thread: an open Codex session gets its mentions from the daemon, with or without remote mode, so do not arm a listener. `thread_listener` refuses enroll, confirm and arm with `queue_listening` or `hosted_listening`, and with `codex_listening_policy_off` when the policy is off.",
  "In no-daemon mode (the default), the Copy action of an ended Codex session gives `codex --cd \"<workspace>\" --no-daemon --enable wake_on_agent_messages resume <id>`, which names the workspace folder, so it runs from any folder, turns the feature on for that run only, and runs without the shared server. With the policy on, an open Codex TUI on the thread's session gets mentions through the Codex queue, idle or busy, with or without --no-daemon and without any extra option. The thread's session is the one that the Copy line or `codex --cd \"<workspace>\" resume <id>` opens. A Codex opened on a new session is not the thread's session. mARC never turns the feature on in the shared server and never edits the user's Codex configuration. mARC does not require its MCP server in the Codex TUI, so a session that a person opens or copies there has no guarantee of mARC. For the turns that mARC starts, mARC waits until its MCP server is connected in the session, and a turn that finds it unavailable does not start.",
  "Declared limits: Codex has no parity label with Claude Code."
];
