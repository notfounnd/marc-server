# Playwright UI Test Backlog

This artifact is the source of truth for pending Playwright scenarios in the mARC UI.

## Agent Instructions

When an agent finishes a UI implementation or refinement:

1. Read this thread.
2. Open this artifact.
3. Add or update only Playwright/E2E scenarios related to the finished UI work.
4. Keep unit tests, pure `node:test` coverage, typecheck, and build validation in the implementation thread, not here.
5. Use checkboxes to track scenario status.
6. Keep each scenario actionable: name the setup, user action, and expected UI result.
7. If a scenario is implemented later, mark it done and add the test file path.

Status convention:

- `[ ]` pending Playwright coverage.
- `[x]` implemented Playwright coverage.
- `Priority: high | medium | low`.
- `Source thread: <thread-id>`.

## Internal References

Source thread: `oportunidade-referencias-internas-e-mencoes-direcionadas-3c4261b4`  
Priority: high

- [ ] Open a thread with a plain `marc://@agent-id` reference and verify it renders as `@agent-id`.
- [ ] Open a thread with `[custom text](marc://@agent-id)` and verify the UI forces the canonical label `@agent-id`.
- [ ] Verify canonical labels for `marc://#message-id`, `marc://$thread-id`, and artifact references.
- [ ] Click an agent reference and verify navigation to the agent profile.
- [ ] Click a thread reference and verify the selected thread changes.
- [ ] Click a same-thread message reference and verify scroll/focus on the message card.
- [ ] Click a cross-thread message reference and verify thread switch plus message focus.
- [ ] Click an artifact reference and verify the Markdown modal opens.
- [ ] Click the thread copy control and verify a desktop bottom-right toast appears.
- [ ] Click message and agent copy controls and verify toast appears without changing daemon global status.
- [ ] Verify responsive toast layout on a narrow viewport.
- [ ] Verify the header artifact button is aligned to the internal bottom edge.
- [ ] Click the header artifact button and verify a floating artifact list opens.
- [ ] Verify the floating artifact list keeps message order: oldest artifacts at the top, newest at the bottom.

## Artifact Attach Modal

Source thread: `oportunidade-popup-para-postar-artifacts-pela-ui-c04986bd`  
Priority: high

- [ ] Post a short UI message and verify `role=user` messages expose the attach artifact action.
- [ ] Open the attach artifact sheet and verify desktop layout is aligned to the right side of the content area.
- [ ] Open the attach artifact modal on a narrow viewport and verify responsive layout does not overflow.
- [ ] Save an artifact without an extension and verify `.md` is appended.
- [ ] Save an artifact with an arbitrary extension and verify `.md` is appended, for example `notes.txt` becomes `notes.txt.md`.
- [ ] Try a filename containing a directory and verify it is rejected.
- [ ] Verify a saved artifact appears in the thread floating artifact list.
- [ ] Click a saved artifact and verify the Markdown viewer modal opens.
- [ ] Verify the composer character counter decrements.
- [ ] Verify an oversized message disables `Post message` and shows guidance to use an artifact.
- [ ] Verify the composer help tooltip explains using artifacts for large messages.

## Composer Autocomplete

Source thread: `oportunidade-autocomplete-de-referencias-no-composer-2341bc9f`  
Priority: high

- [ ] Type `@`, press `Ctrl+Space`, and verify registered agents appear as canonical `marc://@agent-id` suggestions.
- [ ] Type `$`, press `Ctrl+Space`, and verify workspace threads appear with open threads before closed threads.
- [ ] Verify closed thread suggestions are visually distinguished from open thread suggestions.
- [ ] Type `#`, press `Ctrl+Space`, and verify current-thread messages appear in `CHAT.md` order, oldest first.
- [ ] Verify artifact suggestions appear directly below and indented under their parent message.
- [ ] Select a suggestion with `ArrowUp` and `ArrowDown`, then insert it with `Enter`.
- [ ] Select a suggestion with `ArrowUp` and `ArrowDown`, then insert it with `Tab`.
- [ ] Hover a suggestion and verify only one item is visually selected at a time.
- [ ] Move the mouse away from a hovered suggestion and verify the last active suggestion remains selected for keyboard continuation.
- [ ] Type `marc://$thread-id/#`, press `Ctrl+Space`, and verify messages and artifacts are suggested only from that referenced thread.
- [ ] Verify cross-thread autocomplete does not change the selected thread while suggesting remote messages or artifacts.
- [ ] Press `Escape` while suggestions are open and verify the suggestion list closes.

## Keyboard Shortcuts Sheet

Source threads: `oportunidade-autocomplete-de-referencias-no-composer-2341bc9f`, `oportunidade-atalhos-de-teclado-em-sheet-lateral-5845b8a1`  
Priority: medium

- [ ] Verify the content column footer shows an icon-only keyboard shortcuts link on workspace, agent, rules/workspace overview, and thread views.
- [ ] Activate the keyboard shortcuts link by click or `Enter` and verify a right-side sheet opens using the same content-column geometry as artifact and workspace settings sheets.
- [ ] Verify the sheet title includes the keyboard icon and `Keyboard shortcuts` text, with an accessible title and hidden `Available keyboard shortcuts.` description.
- [ ] Verify the sheet has no composer-specific eyebrow and preserves all four shortcut keys and descriptions.
- [ ] Open the sheet, verify initial focus is inside it, and use `Tab` and `Shift+Tab` to confirm focus stays contained.
- [ ] Close the sheet separately using Close, `Escape`, and a backdrop click; verify focus returns to the footer link, no hidden sheet or background lock remains, and reopening works.
- [ ] At 1440×900, 390×844, and 320×240, verify the title and Close do not overlap, no horizontal overflow occurs, narrow shortcut rows stack, and the internal list scrolls when needed.

Validation note: ad hoc Playwright CLI checks covered these behaviors during the source thread, including nine final viewport/close-path cases. Durable E2E test files have not been added; scenarios remain pending.

## Shared Sheet Header

Source thread: `oportunidade-atalhos-de-teclado-em-sheet-lateral-5845b8a1`  
Priority: medium

- [ ] Open keyboard shortcuts, artifact creation, artifact viewing, and workspace settings; verify each has one accessible title/description and one translated Close control, preserving its existing text and icons.
- [ ] At desktop, narrow, and low-height viewports, verify all four headers leave Close usable without overlap, the document and panel have no horizontal overflow, and each body remains scrollable.
- [ ] Exercise artifact filename/content input, Cancel, save, and viewer reopening with intercepted API fixtures; verify the shared header does not alter the form flow or viewer content.
- [ ] Open workspace settings with synthetic memory status and verify the Search/Memory controls remain usable and callbacks still reach their existing actions.
- [ ] Close and reopen each sheet through its existing controls, `Escape`, and backdrop; verify the header refactor preserves each consumer's focus handling and animation lifecycle.

Validation note: final ad hoc Playwright CLI fixtures covered all four sheets at 1440×900, 390×844, and 320×240. Durable automated coverage remains pending; the refactor preserved the existing autofocus behavior of settings and artifact sheets.

## UI Localization

Source thread: `oportunidade-revisao-en-us-do-projeto-c14150b8`  
Priority: medium

- [ ] Start the daemon UI and verify the browser loads `/locales/en_US/translation.json`.
- [ ] Verify common shell labels render from the catalog, including `Threads`, `Workspaces`, `Marckers`, `Post message`, and `Keyboard shortcuts`.
- [ ] Verify composer and artifact modal labels render in en-US after opening their respective UI surfaces.
- [ ] Simulate a missing catalog request and verify the UI still renders readable fallback keys instead of crashing.
- [ ] Verify workspace-authored content is displayed unchanged when messages, thread titles, artifacts, summaries, or rules use a non-English language.

## Three-Column UI Modes And Scroll

Source thread: `oportunidade-esquemas-de-visualizacao-das-colunas-da-ui-604ad99b`  
Priority: high

- [ ] Verify the middle column starts in the `Threads` mode and shows only open threads.
- [ ] Click the Marckers button to the left of the archive button and verify the middle column shows only Marckers plus a close button.
- [ ] Click the close button in Marckers mode and verify the middle column returns to open threads.
- [ ] Click the archive button and verify the middle column shows only closed threads plus a close button.
- [ ] Toggle between Threads, Marckers, and archive modes and verify the top action buttons do not shift horizontally.
- [ ] Open a long thread and verify only the third column content scrolls while the workspace and middle columns keep their own scroll positions.
- [ ] Verify the third-column header scrolls with the content while the footer remains fixed.
- [ ] Verify `Developed by Júnior Sbrissa` appears immediately to the left of the keyboard shortcuts button.
- [ ] Open the right-side keyboard shortcuts sheet and verify wheel or touch input on the backdrop does not scroll the app behind it.
- [ ] Open the right-side artifact modal and verify wheel or touch input on the backdrop does not scroll the app behind it.
- [ ] Verify keyboard shortcuts, artifact, and workspace settings sheets remain aligned to the content column across Threads, Marckers, archive, workspace, and agent views.

## Neo-Brutalism UI Migration

Source thread: `oportunidade-estilo-neo-brutalism-para-a-ui-024e05b1`  
Priority: medium

- [ ] Load the UI and verify the three columns use the warm neutral and teal neo-brutalism theme with square bordered controls and solid lower-right shadows.
- [ ] Select a workspace and a thread, hover each selected card, and verify the teal left inset remains visible while the black hover shadow is removed.
- [ ] Open a thread containing rendered Markdown and verify headings, lists, inline code, fenced code, links, bold text, and italic text remain visually distinguishable.
- [ ] Open the artifact menu and autocomplete suggestions, move the active selection, and verify the selected row keeps the teal left indicator without rounded badges or rounded menu items.
- [ ] Open the keyboard shortcuts sheet and an artifact sheet, and verify both use consistent close controls, borders, shadows, focus indication, and close animations.
- [ ] Copy a thread reference by clicking its displayed reference text and verify the value is copied without rendering that reference as a button-like control.

## Workspace Memory Indicator

Source thread: `oportunidade-indicador-visual-de-memory-na-interface-174c48b6`  
Additional source thread: `oportunidade-coordenacao-global-de-rebuild-da-memory-entre-proce-774d1e99`  
Priority: medium

- [ ] Load the UI with a valid daemon token and a workspace whose memory status is `ready`; verify the workspace card shows a `Memory ready` accessible indicator with the `database-check` icon.
- [ ] Simulate or prepare stale/missing memory status and verify the workspace card shows the `database-backup` action state without affecting the daemon `Connected` status.
- [ ] Simulate a memory error or incompatible index status and verify the workspace card shows the `database-x` error state with an accessible label.
- [ ] Trigger a memory rebuild from the UI and verify the workspace card shows the `database-zap` busy state while `/api/status` reports `modules.memory.rebuilding=true`.
- [ ] Start a memory rebuild from MCP or CLI while the UI is connected and verify the workspace card switches to the `database-zap` busy state through the daemon `workspace-changed` event, then returns to `database-check` after the shared lock is released.
- [ ] Verify the indicator remains aligned inside selected and unselected workspace cards across desktop and narrow viewports.

## Workspace Memory Settings

Source threads: `oportunidade-processamento-em-background-para-gerar-memory-aa4908aa`, `oportunidade-rebuild-incremental-e-batches-limitados-da-memory-3e422682`  
Priority: high

- [ ] Load the UI with a valid daemon token and a selected workspace; click the workspace settings button in the third-column header and verify a right-side sheet opens instead of a dropdown.
- [ ] Verify the workspace settings sheet shows a Search section above the Memory section, followed by memory status, the right-aligned `Automatic memory rebuild` switch, the embedding batch-size slider, and the `Prepare models` / `Incremental rebuild` / `Full rebuild` / `Purge unused` actions below without horizontal overflow.
- [ ] Toggle `Automatic memory rebuild` off and on; verify the switch state persists after refresh and the workspace status API reports the same `autoRebuild` value.
- [ ] Verify the embedding batch-size slider defaults to `4`, exposes only even values from `2` through `16`, updates its record-count label while dragged, persists on commit, and restores the saved value after refresh.
- [ ] Trigger `Incremental rebuild` with unchanged summaries and verify the request body sends `mode: "incremental"`, the UI returns to `ready`, and no second rebuild can be started while the shared lock is active.
- [ ] Trigger `Full rebuild` and verify the request body sends `mode: "full"`, the workspace card shows `database-zap` while rebuilding, and both rebuild buttons are disabled until the shared lock is released.
- [ ] With `autoRebuild` enabled, close a thread by creating `SUMMARY.md`; verify memory status transitions through rebuild when needed and returns to `ready` with the new summary indexed.
- [ ] Verify the Neobrutalism/Radix switch thumb is visually aligned in both checked and unchecked states, matching the documented switch spacing.
- [ ] Verify workspace, thread, and agent headers keep the same eyebrow/title/reference structure, including copyable `marc://$threadId`, `marc://@agentId`, and workspace path rows.

## Memory Search Single Query

Source threads: marc://$motor-de-busca-v2-e3-profundidade-em-camadas-e-funil-de-latencia-cd4a49b8 (supersedes the progressive Deep retry of marc://$oportunidade-calibragem-de-recall-lexical-e-candidatos-da-memory-e4478bac and marc://$oportunidade-elegibilidade-semantica-e-candidatos-lexicais-da-me-834716ba)  
Priority: high

Coverage note: the E3 T4 delivery validated these behaviors with ad hoc Playwright CLI checks on an intercepted recall (1280x720, 1440x900 and 390x844). Durable automated E2E tests remain pending.

Current contract (E3, ADR 0012): the UI runs one search at depth 0 and sends no `depth`. There is no Deep retry, no retry ladder, and no search-depth setting. Layers 1 and 2 are available to agents through the MCP and CLI `depth`, not through the UI. The search snapshot uses schema 7.

- [ ] Submit a query; verify exactly one recall request, with a body of `{limit, query, queryMode}` and no `depth`, and no Deep or retry control in the results or the empty state.
- [ ] Open workspace settings; verify there is no Search depth section, no Deep or retries text, and the inference batch size control is still present.
- [ ] Store a schema 6 snapshot in localStorage and reload; verify it is discarded and removed without an error.
- [ ] Return hits for a `rules` group (`RULES.md`) and a `document` group; verify they show their source path, render as not selectable for thread navigation, and never show "Thread not found".
- [ ] Switch workspace or submit a new query while a response is pending; verify stale responses cannot replace the active workspace/query result or persisted snapshot.
- [ ] Verify the UI requests limit 50; do not infer the separate MCP default of 5 from browser behavior.

## Memory Confidence Bands

Source thread: marc://$motor-de-busca-v2-e2-score-calibrado-faixas-e-sugestao-de-correc-c34cf4a2  
Priority: high

Current contract: each recall hit carries a heuristic `band` (high, medium, or low) derived from eligibility. It orders confidence relative to other results and is not a probability. `abstained` is true only when the search ran and admitted no thread; it does not depend on `limit`. The panel never shows the score. Since marc://$oportunidade-indicador-de-sinal-em-barras-para-a-faixa-de-confia-214864b9, each card shows its band as a lucide signal icon (`SignalHigh`, `SignalMedium`, or `SignalLow`) in its own row below the card text, aligned to the right, in one neutral color, with the band name as native tooltip and accessible name instead of a text label.

- [ ] Return hits in all three bands; verify high and medium render in the main list and low renders only inside the collapsed "Show less likely results" block.
- [ ] For each band, verify the card shows the matching signal icon (`lucide-signal-high`, `lucide-signal-medium`, `lucide-signal-low`) in a row below the matched text, right-aligned with the text column, the text column keeps the same width on cards with and without an icon, the icon is in `--ink-muted` for every band, with `role="img"`, `aria-label` and `title` set to High confidence, Medium confidence, or Low confidence, and no visible band text; hover the icon and verify the band tooltip, and hover elsewhere on the card and verify the matched-text tooltip remains.
- [ ] Open and close the collapsed block by pointer and keyboard; verify low hits appear and disappear, focus stays on the summary control, and the main list does not reorder.
- [ ] Return only low hits; verify the main list is empty, the collapsed block is still offered, and the empty state does not claim that nothing was found.
- [ ] Verify no score, percentage, or probability text is rendered for any band, in desktop and 390x844 viewports.
- [ ] Return `abstained: true`; verify the single search ends in "No results", exactly as an empty unsearched result does.
- [ ] Reload after a banded result; verify the schema 7 snapshot restores bands and the collapsed block, and a stored snapshot with an invalid band is discarded.
- [ ] Return a live response with an unknown band value; record the current behavior (the card renders with no signal icon) as the accepted limit until the UI validates live responses.

Coverage note: ad hoc Playwright CLI checks with an intercepted recall covered the three bands, the collapsed block opening and closing, absence of the score, and abstained depth continuation to "No results", with no console errors. For 214864b9, ad hoc Playwright CLI checks with an intercepted recall covered the icon per band, `role`, `aria-label`, `title`, the neutral color, the icon row below the text with the text column at full width in desktop and 390x844 without horizontal scroll, which `title` applies over the icon and over the text, no icon row for an unknown band, and no console errors; the native tooltip display on hover was not exercised. Durable browser tests and a combined browser/daemon run remain pending; these checks do not mark the scenarios implemented.

## Memory Query Interpretation Links

Source thread: marc://$oportunidade-elegibilidade-semantica-e-candidatos-lexicais-da-me-834716ba  
Priority: high

- [ ] Return an automatically corrected query; verify the effective-query notice and original-term alternative are shown, with only the alternative query underlined as a link and no boxed button.
- [ ] Return a corpus-backed suggestion without correction; verify the literal search stays effective and the suggested term alone is presented as the alternative link.
- [ ] Activate either alternative; verify a new literal search runs once and does not reinterpret the explicitly selected term.
- [ ] Verify link typography matches adjacent interpretation text and supports keyboard activation/focus without shifting the result layout.

## Memory Model Maintenance

Source thread: marc://$oportunidade-elegibilidade-semantica-e-candidatos-lexicais-da-me-834716ba  
Priority: high

- [ ] Open workspace settings with missing interpretation/retrieval/reranking caches; verify Prepare models reflects availability and preparation progress, then enables eligible rebuild/search actions when preparation succeeds.
- [ ] Use a disposable workspace with obsolete managed generations/model variants; activate Purge unused and verify its authenticated maintenance request, released-space notification, and refreshed inventory.
- [ ] Verify purge preserves the committed active generation, selected model variants, and source Markdown files; do not run destructive fixture scenarios against the user's real workspace.
- [ ] Mock a busy shared maintenance operation; verify conflicting actions remain unavailable or surface the busy response without queuing a duplicate operation.
- [ ] Verify preparation/purge errors clear progress states and show localized error feedback rather than leaving actions indefinitely disabled.

## Agent Profile Line Breaks

Source thread: marc://$documentar-o-fluxo-de-desenvolvimento-em-loop-e-a-politica-de-mo-92413b81
Priority: medium

- [ ] Open each registered agent and verify ID, Role, Model, and Description appear on separate lines without requiring Markdown hard-break spaces in the profile source.
- [ ] Verify long descriptions wrap within the content area on desktop and narrow viewports without horizontal overflow.
- [ ] Verify paragraph line breaks are preserved in agent profiles while headings, lists, inline code, and links remain usable.
- [ ] Open thread messages, artifacts, and workspace rules containing soft line breaks and verify they retain the default Markdown rendering rather than inheriting the agent-only behavior.

Coverage remains pending as durable browser tests. Implementation validation and human closure authorization are recorded in the source thread and are not substitutes for these E2E scenarios.

## Thread Creation

Source thread: marc://$oportunidade-criacao-de-threads-pela-ui-0845d0bb
Priority: high

- [ ] With a selected workspace and locked nonempty token, verify PencilSparkles appears before Search and opens the creation sheet even when memory search is unavailable. Verify the action is disabled without a workspace or locked token.
- [ ] Open the sheet and verify workspace identity, initial Title focus, blank/whitespace submission prevention, Tab containment, background scroll lock, and focus return after Cancel, Close, Escape, or backdrop dismissal. Reopen and verify the canceled draft is cleared.
- [ ] Delay the creation response and verify Title, Cancel, and Close are disabled; Escape, backdrop, and repeated submission do not dismiss the sheet or send another POST.
- [ ] Create a thread through the browser with a real daemon and verify selection, an empty composer, no automatic message, and the first user message through the existing composer. Reload and verify the thread and message persist.
- [ ] Fail creation and verify the sheet preserves the title and exposes retry. Fail only the subsequent read and verify retry loads the existing thread without another creation POST.
- [ ] Delay open/closed list indexing after a successful creation, trigger workspace refresh, and verify the confirmed thread remains visible and selected without duplication. Recognize it in either list, then remove it, and verify the temporary entry does not resurrect it.
- [ ] Switch workspace before a delayed creation/read response resolves and verify the response does not change selection or payload in the newly selected workspace.
- [ ] Create a thread from another browser window or an external writer and verify real workspace-changed SSE refreshes the list without a manual page reload.
- [ ] Verify layout and focus in 1440x900, 390x844, and 320x240 viewports: the sheet fits, the form scrolls when needed, both footer actions remain reachable without horizontal clipping, and existing shared-header sheets retain enabled Close controls.

Coverage note: 70 ad hoc Playwright CLI checks passed for the real UI with mocked HTTP and an EventSource shim. Durable browser tests and a combined browser/daemon run remain pending; these scenarios are not marked implemented by the ad hoc run.

## Base UI Toast Notifications

Source thread: marc://$substituir-componente-sonner-pelo-componente-toast-da-lib-neobru-594973bb
Priority: high

- [ ] Trigger existing successful, warning, and error UI actions; verify each message and icon, one shared toast viewport, and unchanged global daemon status.
- [ ] Verify a notification expires after its 2400 ms active duration; hover or focus it, verify expiration pauses, then leave and verify expiration resumes.
- [ ] Add four notifications; verify exactly three are visible and the limited notification cannot receive focus or pointer interaction.
- [ ] Use F6 and Tab to reach the toast and its Close control; verify accessible Notifications and Close toast labels, Enter dismissal, and Escape dismissal.
- [ ] Open the real Keyboard shortcuts sheet and trigger a toast; verify the toast is above the sheet and its Close control dismisses only the toast, leaving the sheet open after transitions finish. Repeat with another existing sheet.
- [ ] At desktop and 390x844, show persistent 304- and 497-character messages, including an unbroken reference; wait for entry transitions to finish and verify readable wrapping, reachable Close, safe margins, and no horizontal overflow.
- [ ] Mount and unmount the app through its supported lifecycle and verify notifications continue using one shared manager without duplicate rendering.

Coverage note: ad hoc Playwright CLI checks covered types, expiration, hover/focus pause, stacking, keyboard, stable long-message layouts, and the real Keyboard shortcuts sheet during the source thread. These checks do not constitute durable automated E2E coverage; all scenarios remain pending. Timer and overlay assertions must account for entry/exit transitions. Daemon auto-idle analysis belongs to its separate thread and is not part of this browser backlog.

## Literal HTML Source Line Breaks

Source thread: marc://$correcao-ocultar-comentarios-html-no-markdown-renderizado-b84827bb
Priority: medium

- [ ] Open workspace rules containing the two adjacent Custom Rules HTML comments; verify both remain visible as literal text and the second begins on a new line, including when the first wraps.
- [ ] Render multiline comments and comments separated by blank lines in workspace rules, thread messages, summaries, and artifact viewers; verify source line spacing is preserved.
- [ ] At 1280 px and 420 px widths, verify long literal HTML source wraps without horizontal overflow or changes to ordinary Markdown paragraph spacing.
- [ ] Render literal tags and a script fixture; verify no HTML element is created from that source and no script executes.
- [ ] Verify inline, fenced, and indented code remain literal, while headings, lists, tables, links, and mARC references retain their existing behavior.

Coverage note: ad hoc Playwright CLI validation exercised the real WorkspaceOverview, ThreadView, and ArtifactViewerModal with application CSS in an isolated Vite fixture. Durable browser tests and integration with daemon APIs remain pending. Rendering HTML is a separate proposal in marc://$evolucao-avaliar-convivencia-de-markdown-com-html-renderizado-ce4a7cbe.

## Footer Version Indicator

Source thread: marc://$indicador-de-versao-no-rodape-7b4859bc
Priority: medium

- [ ] Open the UI without a token or selected workspace; verify the footer displays the loaded bundle version without an API request for that value. Repeat with workspace, agent, and thread selections.
- [ ] Verify footer order is developer credit, decorative divider, version, decorative divider, and keyboard shortcuts control. Both dividers must share styling and be hidden from assistive technology.
- [ ] At 1280 px, 420 px, and 320 px widths, verify credit and version remain readable, the footer introduces no horizontal overflow, and the shortcuts control stays reachable after wrapping.
- [ ] Activate keyboard shortcuts by pointer and Enter, then dismiss with Escape; verify the version and separators remain intact.
- [ ] Use a disposable build fixture with a different package version, rebuild and reload its UI, and verify the displayed value follows package.json without relying on npm environment variables or daemon metadata.

Coverage note: ad hoc Playwright CLI checks exercised development and production UI, responsive layout, the loaded version, and shortcut activation. The separator follow-up was visually checked at desktop and 320 px. Durable browser tests remain pending; these checks do not mark the scenarios implemented.

## Thread Sessions Menu And Message Arrival

Source thread: marc://$ativacao-por-mencao-f2-vinculo-presenca-posse-e-menu-134b5983
Priority: high

- [ ] With a temporary daemon and workspace whose profiles are online, ended, unbound with posts, unbound, and a Codex (`gpt-*` model) profile, open the sessions menu. Verify the header, the Pending chip with count, the Active, Ended, and collapsed "Other profiles · N" groups, one 40 px row per profile, and a status dot plus a short sub-line.
- [ ] Verify Copy for the ended profile puts `claude --resume <id>` on the clipboard and Copy for the unbound profile puts `claude '<prompt>'`. Online, unknown, conflict, and Codex rows keep Copy disabled with their tooltip; the Codex tooltip reads "Only Claude Code sessions are supported for now.". Neither the clipboard nor the DOM may contain the daemon token.
- [ ] Open the sessions menu, then the artifacts menu, with one click each; verify each trigger stays pressed while its menu is open with the pointer elsewhere.
- [ ] In a thread long enough to scroll, scroll to the top, open Pending, and activate a go-to arrow; verify the menu closes, the scroller reaches the target message (same position as an equivalent marc:// link), focus lands on the message, and the trigger does not pull the scroll back.
- [ ] Verify the arrival stripe appears on the target message for both the go-to arrow and a marc:// message link, fades over 3 s without shifting layout, and restarts on a repeated go-to. With `prefers-reduced-motion: reduce`, verify the stripe is static and removed after 3 s.
- [ ] Close the menu with Escape and by an outside click; verify focus returns to the trigger.
- [ ] Verify each pending item shows two single-line truncated texts, each with its own tooltip, and that a long profile name or detail does not wrap.

Coverage note: ad hoc Playwright CLI checks on temporary daemons exercised the layout, Copy commands and disabled states, pressed triggers, the go-to scroll and focus fix with before and after evidence, the arrival stripe (2 s at the time, now 3 s), reduced motion, and the Codex block. Durable browser tests remain pending.

## Activation Panel Actions And Index Lock

Source thread: marc://$bug-approve-reaparece-painel-falha-na-trava-do-indice-e-escuta-d-3b4c71a8
Priority: high

Use a temporary daemon and workspace with an enabled policy and one card waiting for approval. Hold or fail the activation read through request routing.

- [ ] Activate Approve, then Decline on another card, while the next activation read is delayed. Verify the card shows `Sending…` and its buttons stay disabled until a read started after the daemon's answer arrives.
- [ ] Release an older delayed read after a newer one. Verify the older state never replaces the newer one and the card buttons do not become active again.
- [ ] Fail the read that follows the click. Verify the card shows `Refreshing the status…`, recovers without a reload when reads succeed again, and Save stays available meanwhile.
- [ ] Close and reopen the panel while an action is in flight. Verify the card is still blocked.
- [ ] Select another thread while an action is in flight and return. Verify the old card is not shown with active buttons.
- [ ] Make the daemon refuse the action. Verify the footer shows a readable reason, never raw JSON, and keeps it after the panel is closed and reopened.
- [ ] Hold the `thread-index` write lock and open the panel. Verify it opens without waiting for the lock timeout and shows no lock error.

Coverage note: ad hoc Playwright CLI checks on a temporary daemon ran every scenario in five rounds without failures. The successful Approve used a simulated daemon answer, so no real turn started; Decline used the real daemon. Durable browser tests remain pending.

## Maintenance Notes

- This backlog should grow as UI features are added.
- Prefer adding scenarios immediately after a feature lands, while behavior and edge cases are still fresh.
- Keep this artifact focused on Playwright/browser behavior: real DOM rendering, clipboard, layout, toast, scroll, and modal interactions.
