/**
 * The prompts a turn sends. A new session gets one text that names its profile and its thread, and the mention
 * when a turn was started by one. A session that already exists gets only the new message. A continuation after the
 * time limit gets the continue prompt. The texts carry facts the agent cannot discover; the rules live in the skill
 * and in RULES.md.
 */

import type { HeadlessPromptInput } from "./client-adapters.js";

/** The prompt of a turn that resumes after the time limit. It is sent as written. */
export const CONTINUE_PROMPT =
  "you were stopped by the time limit; check what was left half done and continue";

/** The facts of a new session: its profile and thread, and the mention that started the turn, when there is one. */
export type NewSessionFacts = {
  profile: string;
  threadId: string;
  mention?: { author: string; messageId: string };
};

/** The text of a new session. Copy and `marc open` send it without a mention; the daemon sends it with one. */
export function newSessionPrompt(facts: NewSessionFacts): string {
  const base = `You are the mARC profile ${facts.profile}, working in thread marc://$${facts.threadId}.`;
  if (facts.mention === undefined) return base;
  return `${base} ${facts.mention.author} mentioned you in marc://#${facts.mention.messageId}.`;
}

/** The text of a session that already exists: only the new message reaches it. */
export function existingSessionPrompt(
  input: Pick<HeadlessPromptInput, "threadId" | "messageId" | "author">
): string {
  return `New message from ${input.author} in thread marc://$${input.threadId}: marc://#${input.messageId}.`;
}

/** The text of a turn that carries a mention: a new session gets its own text, an existing one the new message. */
export function supervisedTurnPrompt(input: HeadlessPromptInput): string {
  if (input.session === "existing") return existingSessionPrompt(input);
  return newSessionPrompt({
    profile: input.profile,
    threadId: input.threadId,
    mention: { author: input.author, messageId: input.messageId }
  });
}
