// The scenarios of the supervision fake App Server. Each one is a list of steps, declared as data, and the fixture runs
// the list named by FAKE_SCENARIO. Test-only.
import {
  awaitMethod,
  awaitResponse,
  reply,
  notify,
  request,
  exit,
  sleep,
  usage,
  completed,
  TURN_START,
  COMMAND,
  COMMAND_DECLINE_ONLY,
  FILE_CHANGE,
  FORM,
  FORM_REQUIRED,
  URL_MODE,
  UNHANDLED,
  MESSAGE_POST,
  tokenUsageOf,
  THREAD_ID,
  TURN_ID
} from "./supervision-fake-messages.mjs";

export const SCENARIOS = {
  success: { steps: [...TURN_START, usage(), completed("completed"), exit(0)] },
  "resumed-usage": {
    steps: [
      awaitMethod("thread/resume"),
      notify("thread/tokenUsage/updated", {
        threadId: THREAD_ID,
        turnId: TURN_ID,
        tokenUsage: tokenUsageOf(1000, 400, 50)
      }),
      ...TURN_START,
      notify("thread/tokenUsage/updated", {
        threadId: THREAD_ID,
        turnId: TURN_ID,
        tokenUsage: tokenUsageOf(1400, 500, 90)
      }),
      completed("completed"),
      exit(0)
    ]
  },
  // The automatic reviewer reports each decision as a notification. A denial opens no panel request.
  "auto-review": {
    steps: [
      ...TURN_START,
      notify("item/autoApprovalReview/started", {
        reviewId: "f5-review-1",
        targetItemId: "item-f5-1",
        review: { status: "inProgress" }
      }),
      notify("item/autoApprovalReview/completed", {
        reviewId: "f5-review-1",
        targetItemId: "item-f5-1",
        decisionSource: "agent",
        review: { status: "denied", riskLevel: "high" }
      }),
      usage(),
      completed("completed"),
      exit(0)
    ]
  },
  failed: {
    steps: [
      ...TURN_START,
      notify("error", {
        turnId: TURN_ID,
        willRetry: false,
        error: { message: "model not found", codexErrorInfo: "modelNotFound" }
      }),
      completed("failed", { message: "model not found" }),
      exit(1)
    ]
  },
  "in-progress-status": {
    steps: [...TURN_START, completed("inProgress"), exit(0)]
  },
  interrupt: {
    steps: [
      ...TURN_START,
      awaitMethod("turn/interrupt"),
      reply({ result: {} }),
      completed("interrupted"),
      exit(0)
    ]
  },
  // Receives turn/interrupt and never answers it, so only the kill at the end of the grace period ends the turn.
  "interrupt-ignored": {
    steps: [...TURN_START, awaitMethod("turn/interrupt")]
  },
  eof: { steps: [...TURN_START, usage(), exit(1)] },
  "turn-start-error": {
    steps: [
      awaitMethod("turn/start"),
      reply({ error: { code: -32600, message: "turn rejected" } }),
      exit(0)
    ]
  },
  "resume-active-writer": {
    resume: "active_writer",
    steps: [awaitMethod("thread/resume"), exit(0)]
  },
  "approval-command": {
    steps: [
      ...TURN_START,
      request(9001, "item/commandExecution/requestApproval", COMMAND),
      awaitResponse(9001),
      completed("completed"),
      exit(0)
    ]
  },
  "approval-command-no-accept": {
    steps: [
      ...TURN_START,
      request(
        9002,
        "item/commandExecution/requestApproval",
        COMMAND_DECLINE_ONLY
      ),
      awaitResponse(9002),
      completed("completed"),
      exit(0)
    ]
  },
  "approval-file": {
    steps: [
      ...TURN_START,
      request(9003, "item/fileChange/requestApproval", FILE_CHANGE),
      awaitResponse(9003),
      completed("completed"),
      exit(0)
    ]
  },
  "approval-elicitation": {
    steps: [
      ...TURN_START,
      request(9004, "mcpServer/elicitation/request", FORM),
      awaitResponse(9004),
      completed("completed"),
      exit(0)
    ]
  },
  "approval-elicitation-required": {
    steps: [
      ...TURN_START,
      request(9005, "mcpServer/elicitation/request", FORM_REQUIRED),
      awaitResponse(9005),
      completed("completed"),
      exit(0)
    ]
  },
  "approval-elicitation-url": {
    steps: [
      ...TURN_START,
      request(9006, "mcpServer/elicitation/request", URL_MODE),
      awaitResponse(9006),
      completed("completed"),
      exit(0)
    ]
  },
  "approval-pending-at-end": {
    steps: [
      ...TURN_START,
      request(9007, "item/commandExecution/requestApproval", COMMAND),
      completed("interrupted"),
      awaitResponse(9007),
      exit(0)
    ]
  },
  "unhandled-request": {
    steps: [
      ...TURN_START,
      request("perm-1", "item/permissions/requestApproval", UNHANDLED),
      awaitResponse("perm-1"),
      completed("completed"),
      exit(0)
    ]
  },
  "approval-message-post": {
    steps: [
      ...TURN_START,
      request(9101, "mcpServer/elicitation/request", MESSAGE_POST),
      awaitResponse(9101),
      completed("completed"),
      exit(0)
    ]
  },
  // Two approvals of one turn, asked back to back: each answer must reach the request it answers.
  "approval-two-requests": {
    steps: [
      ...TURN_START,
      request(9201, "item/commandExecution/requestApproval", COMMAND),
      request(9202, "item/fileChange/requestApproval", FILE_CHANGE),
      awaitResponse(9201),
      awaitResponse(9202),
      completed("completed"),
      exit(0)
    ]
  },
  // The approval stays open while the turn ends after a pause, so the turn ends with it still pending.
  "approval-open-then-complete": {
    steps: [
      ...TURN_START,
      request(9301, "item/commandExecution/requestApproval", COMMAND),
      sleep(800),
      completed("completed"),
      awaitResponse(9301),
      exit(0)
    ]
  }
};
