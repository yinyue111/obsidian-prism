---
name: model-dispatch
description: Dispatches coding, refactoring, unit-testing, parallel multi-model subcontracting, or code review tasks from the Antigravity main session to external third-party models (such as Claude Opus, GPT/Codex, DeepSeek, Qwen, or local Ollama) configured in Obsidian Prism. Activate whenever the user asks to delegate or assign tasks to external/mounted/custom models ("派任务给外挂模型", "让 claude-opus / gpt 写这部分", "多模型并行实现/对比/审查"), or when heterogeneous multi-model collaboration is requested.
---

# External Custom Model Task Dispatch (`obsidian-prism-models`)

Obsidian Prism provides an authenticated bridge between the Antigravity main session, configured third-party models, the local workspace, and the right-hand Copilot drawer via the **`obsidian-prism_obsidian-prism-models`** MCP server.

When `PrismDaemon` is active, dispatched tasks automatically pop open and stream Thinking blocks, tool calls, and red/green file diffs live in the right-hand Copilot drawer while returning structured results (`changedFiles`, `undoIds`, `content`) back to the main session.

## Available MCP Tools (`ServerName: "obsidian-prism_obsidian-prism-models"`)

Call these tools via `call_mcp_tool` with `ServerName: "obsidian-prism_obsidian-prism-models"`:

### 1. `list_custom_models` — Inspect Available External Models
Always call this first if you do not yet know the exact `id`, `displayName`, or `modelId` of enabled external models.
- **Arguments**: `{}`

### 2. `dispatch_coding_task` — Assign a Real Coding / Testing / Refactoring Subtask to One External Model
Runs a multi-step Agent loop (default `24` tool rounds, configurable `2`–`40`) with Antigravity System Prompt + Skills + Rules + workspace tools (`read_workspace_file`, `edit_workspace_file`, `write_workspace_file`, `search_in_workspace`, `run_terminal_command`).
- **Arguments**:
  - `workspaceRoot` *(required string)*: Absolute path to the active project workspace (e.g. `"/path/to/my-project"`).
  - `task` *(required string)*: Self-contained engineering specification (goal, target files, interfaces, acceptance criteria). External models do NOT automatically see your full main-session history unless you summarize relevant context in `task`.
  - `model` *(optional string)*: Target model `id`, `displayName`, or `modelId` (e.g. `"claude-opus-5-5"` or `"gpt-6.2-astra"`). Defaults to the active enabled model.
  - `title` *(optional string)*: Short task card title displayed in the right-hand Copilot drawer.
  - `allowedPaths` *(optional string[])*: Glob/prefix write-guard relative to `workspaceRoot` (e.g. `["src/ui/**", "test/ui.test.mjs"]`). Strongly recommended to prevent out-of-scope edits!
  - `reasoningEffort` *(optional enum)*: `"off" | "low" | "medium" | "high" | "xhigh" | "max"`. Use `"high"` or `"xhigh"` for complex coding, `"max"` for hardest architectural/debugging tasks, `"medium"` for routine edits.
  - `writeMode` *(optional enum)*: `"auto"` (default, applies edits directly and records `undoIds`) or `"confirm"` (pauses in the right-hand Copilot drawer for manual user Diff approval).
  - `allowTerminal` *(optional boolean)*: Defaults to `true`. Set `false` if the subtask must only edit files without running shell commands.

### 3. `dispatch_parallel_tasks` — Heterogeneous Multi-Model Parallel Subcontracting (1–4 Tasks)
Dispatches up to 4 independent subtasks concurrently across different external models (for example, assigning frontend component implementation to `claude-opus-5-5` and backend/unit tests to `gpt-6.2-astra`), guarded by per-file async mutex locks.
- **Arguments**:
  - `workspaceRoot` *(required string)*: Shared workspace root path.
  - `writeMode` *(optional enum)*: `"auto"` (default) or `"confirm"`.
  - `tasks` *(required array, 1–4 items)*: Each item accepts `{ title, model, task, allowedPaths, reasoningEffort, allowTerminal }`.
- **CRITICAL RULE FOR PARALLEL DISPATCH**: Assign **disjoint `allowedPaths`** to each parallel task (e.g. Task 1 owns `["src/frontend/**"]`, Task 2 owns `["src/backend/**", "test/**"]`) so two models never overwrite the same module logic simultaneously.

### 4. `get_dispatched_task` & `cancel_dispatched_task` — Long-Running / `max`-Effort & `confirm`-Mode Task Control
When a heavy `max`-effort consultation (`ask_custom_model`) or coding task (`dispatch_coding_task`) runs longer than `110s–115s`, it transitions seamlessly to background execution and returns `[RUNNING IN BACKGROUND]` (or `[AWAITING USER APPROVAL IN DRAWER]`) with a `taskId` instead of cutting off the stream:
- `get_dispatched_task`: `{ taskId, waitMs? }` — Long-polls up to `90s` (`<= 125s`) and returns the completed review/diff/summary once done. **IMPORTANT**: `max` / `xhigh` effort on Claude Opus or GPT-6 routinely streams 30,000–60,000 chars of `<thinking>` over 3–6 minutes before emitting the final text; as long as `<thinking>` chars or `toolEvents` are growing, keep calling `get_dispatched_task` and **DO NOT** prematurely call `cancel_dispatched_task`.
- `cancel_dispatched_task`: `{ taskId }` — Immediately aborts the in-flight stream and any pending tool steps (use only when the user explicitly asks to stop or abandon the task).

### 5. `undo_dispatched_edits` — Instant Atomic Rollback
Reverts one or more file edits recorded by `dispatch_coding_task` or `dispatch_parallel_tasks` in reverse chronological order.
- **Arguments**:
  - `undoIds` *(required string[])*: List of `undoId` tokens returned in `dispatch_coding_task` / `dispatch_parallel_tasks` output.

### 6. `ask_custom_model` & `compare_custom_models` — Read-Only Consultation & Multi-Model Review
Use these when no file modification is needed (architecture trade-offs, bug hypothesis generation, security audit, or side-by-side second opinions):
- `ask_custom_model`: `{ prompt, title?, model?, workspaceRoot?, systemPrompt?, reasoningEffort?, maxToolSteps? }` (when `workspaceRoot` is set, enables read-only file/search/skill lookup with default `8` tool steps, up to `40`; once local workspace files are read, outbound `fetch_web_url` is blocked to prevent data exfiltration)
- `compare_custom_models`: `{ prompt, models?, reasoningEffort? }`

## Standard Coordinator Workflow

1. **Discover Models**: Call `list_custom_models` once to confirm enabled external models.
2. **Partition Cleanly**: Define clear interfaces and non-overlapping `allowedPaths` before calling `dispatch_coding_task` or `dispatch_parallel_tasks`. Always pass the exact `workspaceRoot`.
3. **Verify Output**: After the external model completes its task, inspect `changedFiles`, run project tests/lints or `git status` / `git diff` from the main session to verify integration quality.
4. **Accept or Roll Back**: If verification fails and a clean retry is needed, call `undo_dispatched_edits` with the returned `undoIds` or apply targeted follow-up fixes.
