import js from "@eslint/js";
import tseslint from "typescript-eslint";

const maxLinesOptions = {
  max: 300,
  skipBlankLines: true,
  skipComments: true
};

const qualityRules = {
  "max-lines": ["error", maxLinesOptions],
  "no-console": "error",
  "no-debugger": "error",
  "no-restricted-syntax": [
    "error",
    {
      selector: "IfStatement[alternate]",
      message:
        "Do not use else branches. Use early returns or a strategy/dispatch table."
    },
    {
      selector: "IfStatement IfStatement",
      message:
        "Do not nest if blocks. Use guards, extracted functions, or a strategy/dispatch table."
    }
  ],
  "no-var": "error",
  "prefer-const": "error",
  "@typescript-eslint/no-unused-vars": [
    "error",
    {
      argsIgnorePattern: "^_",
      varsIgnorePattern: "^_",
      caughtErrorsIgnorePattern: "^_"
    }
  ]
};

const branchRestrictions = [
  {
    selector: "IfStatement",
    message:
      "Tests may not branch with if. Declare each scenario and its expected result explicitly."
  },
  {
    selector: "SwitchStatement",
    message:
      "Tests may not branch with switch. Use a declarative table or a dispatch table."
  },
  {
    selector: "ConditionalExpression",
    message:
      "Tests may not branch with a ternary. Declare each scenario and its expected result explicitly."
  },
  {
    selector: "ExpressionStatement > LogicalExpression",
    message:
      "Tests may not run an action conditionally with &&, || or ??. Declare each scenario and its expected result explicitly."
  },
  {
    selector: "Property[key.name=/^(true|false)$/]",
    message:
      "Tests may not pick between true/false outcomes. That is a branch moved into a table. Declare each scenario and its expected result explicitly."
  },
  {
    selector: "Property[key.value=/^(true|false)$/]",
    message:
      "Tests may not pick between true/false outcomes. That is a branch moved into a table. Declare each scenario and its expected result explicitly."
  }
];

const skipRestrictions = [
  {
    selector: "CallExpression[callee.property.name=/^(skip|todo)$/]",
    message: "Tests may not be skipped. The behavior under test must run."
  },
  {
    selector: "Property[key.name=/^(skip|todo)$/]",
    message: "Tests may not be skipped. The behavior under test must run."
  }
];

const waitRestrictions = [
  {
    selector:
      "CallExpression[callee.name=/^(setTimeout|setInterval|setImmediate|sleep|delay|wait)$/]",
    message:
      "Tests may not wait a fixed time. Await the event, or wait for the condition with waitUntil from test/wait-until.ts."
  },
  {
    selector:
      "CallExpression[callee.property.name=/^(setTimeout|setInterval|setImmediate)$/]",
    message:
      "Tests may not wait a fixed time. Await the event, or wait for the condition with waitUntil from test/wait-until.ts."
  },
  {
    selector: "ImportDeclaration[source.value=/timers/]",
    message:
      "Tests may not wait a fixed time. Await the event, or wait for the condition with waitUntil from test/wait-until.ts."
  },
  {
    selector: ":matches(WhileStatement, DoWhileStatement)",
    message:
      "Tests may not loop on a condition. Await the event, or wait for the condition with waitUntil from test/wait-until.ts."
  }
];

// The one place where a test waits for a condition (implicit wait). Human decision 12/12/2026: a fixed-time wait is
// forbidden in tests; waiting until a condition holds is allowed, only through this helper.
const waitHelper = ["test/wait-until.ts"];

// Fakes that simulate an external protocol in another process (Codex App Server, WebSocket). Human decision
// 12/12/2026: they may hold protocol logic, under the same Code Style as src (no else, no nested if).
const protocolFakes = [
  "test/fixtures/*.mjs",
  "test/daemon-codex-host-websocket-server.ts",
  "test/daemon-codex-host-tui-client.ts"
];

export default tseslint.config(
  {
    ignores: [".marc/**", ".marc-daemon/**", "dist/**", "node_modules/**"]
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["eslint.config.js"],
    rules: qualityRules
  },
  {
    files: ["src/**/*.{ts,tsx}", "test/**/*.{ts,mjs}"],
    rules: qualityRules
  },
  {
    files: ["test/**/*.mjs"],
    languageOptions: {
      globals: {
        Buffer: "readonly",
        process: "readonly",
        setInterval: "readonly",
        setTimeout: "readonly"
      }
    }
  },
  {
    // Test Design (RULES.md, critical): a test declares one path. Tests, fixtures and helpers may not branch.
    files: ["test/**/*.{ts,mjs}"],
    linterOptions: { noInlineConfig: true },
    rules: {
      "no-restricted-syntax": [
        "error",
        ...branchRestrictions,
        ...skipRestrictions,
        ...waitRestrictions
      ]
    }
  },
  {
    files: waitHelper,
    rules: {
      "no-restricted-syntax": [
        "error",
        ...branchRestrictions,
        ...skipRestrictions
      ]
    }
  },
  {
    files: protocolFakes,
    rules: {
      "no-restricted-syntax": [
        "error",
        ...qualityRules["no-restricted-syntax"].slice(1),
        ...skipRestrictions
      ]
    }
  },
  {
    files: ["src/cli.ts", "src/daemon/server.ts"],
    rules: {
      "no-console": "off"
    }
  }
);
