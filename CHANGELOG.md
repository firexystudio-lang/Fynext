# Changelog

All notable changes to Fynext are documented in this file.

## [1.1.0] - 2026-12-23

### Security

- Git tools no longer pass paths through a shell. A crafted `git_diff` path could run any command without approval, even in Plan mode.
- Plan mode rejects command substitution, chaining, programs called by path, and Git options that write files, on every platform.
- Risky commands, writes outside the workspace or into `.git`, and local network addresses ask in every permission mode.
- Pressing "always" allows one command in one folder. Before, it switched off every approval for the session.
- Links inside the workspace can no longer be used to leave it, and repositories cannot supply their own `git.exe`.
- Updated `cross-spawn` to a patched version, and `tar` to its latest 7.x release.

### Added

- Speech: `/voice` listens and sends what you say, and F2 writes one spoken message into the box. Gemini, OpenAI, or Groq write it down with your key and no download, or Whisper does it on your computer; `/voice engine` chooses. It works in Turkish and many other languages. A spoken no declines; a yes always needs the keyboard.
- Computer mode on Windows: after `/computer`, Fynext only carries out commands on your desktop. It sees the screen, opens apps, clicks, and types, without files, commands, or project tools. It is off by default, asks once for each new program, never touches terminals or password managers, and stops when the mouse is pushed into the top left corner.
- Fynext can see the pages it builds: `page_view` opens them in a hidden window of the installed browser, on desktop and mobile, and reports script errors, missing files, and layout problems. `/preview` opens a page in your own browser.
- Estimated costs for API engines in the status line, `/budget` with totals per day and week, and a daily limit that asks before it is passed.
- The logo forms from letters and digits that fly in from both sides, and now and then comes apart and forms again. New messages fade in, a light travels around the input box while Fynext works, finished steps flash once, and numbers count up. Only colours move, never text, and everything rests while Fynext waits. `"animations": false` in the settings turns this off.
- `/engine claude-code` keeps the program open between steps and sends only what is new, which is faster and uses less of the plan.
- Changed JavaScript and JSON files are checked for syntax at once. `/check on` also runs the project's own `tsc`, `eslint`, `ruff`, `go vet`, or `cargo check` after changes and sends errors back to the model.
- MCP: browser sign-in for remote servers (`/mcp login`), prompts as `/server:prompt`, resources, pictures from tools, and the older SSE connection.
- Skills: folders with a `SKILL.md` that the model loads when a task matches, or that you run with `/name`. Skills written for Claude Code work, including those in `.claude/skills`.
- `/engine claude-code` uses the installed Claude Code program and its own login. `/login` opens that sign-in from Fynext; it also accepts a `claude setup-token` token in `CLAUDE_CODE_OAUTH_TOKEN`. `/models` lists each version, and `/model opus 5.5` picks one. Fynext's tools and approvals stay in charge.
- MCP servers over stdio and HTTP, with approval per tool and per project server (`/mcp`, `.mcp.json`).
- Sub-agents: read-only agents run in parallel, workers can edit; all changes stay undoable.
- Background commands with `/jobs`; they stop when Fynext exits.
- Image attachments through `@file`, `Alt+V`, `/image`, or a pasted path.
- Long pastes show as `[Pasted text #1 · 60 lines · 844 characters]`, also in terminals that do not mark pasted text, where each line used to be sent separately.
- Approval panel with the full command or a diff, "always allow", and a field to say what to do instead.
- Permission modes `ask`, `edits`, and `auto` (`Shift+Tab`, `/permissions`, `--permission-mode`).
- Task list, question tool, live command output, elapsed time, and context gauge.
- Queueing and steering while a task runs, `/rewind`, `/resume`, `/context`, `/doctor`, `/remember`, `/code`, `/mouse`, `/shortcuts`, and custom commands.
- Prompt history across sessions with `Ctrl+R`, `Ctrl+G` editor, large-paste placeholders, fuzzy file and list search.
- `-p`, `--continue`, `--resume`, `--json`, `--plan`, `fynext doctor`, and a first message on the command line.
- Syntax highlighting, line-numbered diffs, and the themes `tokyonight`, `catppuccin`, `nord`, and `gruvbox`.
- System prompt guidance against needless refusals, and a retry when a model claims it cannot use tools it has.

### Fixed

- Local models with a small context (such as Gemma in Lumen) no longer fail with "The default context shift strategy did not return a history that fits the context size". They get a short system prompt (`config/system_prompt_local.txt`), only the tools the request needs, and room is kept for the answer. If a prompt still does not fit, it is shortened and sent once more.
- MCP tools reach local models only when the request names the server or tool, or says "mcp".
- Reply text in the light theme follows the theme colour, so it stays readable on dark terminals.
- OpenAI-compatible providers received tool history in the wrong format, which broke tasks after the first tool call.
- Fynext starts without Ollama again and never downloads a model without asking.
- Lumen downloads resume automatically again after network drops.
- Retired default cloud models were replaced, and an existing model is chosen when a default is retired.
- `/review` always reported no findings. `fs_edit` changed `$$` and `$&` and failed on Windows line endings. `fs_glob` skipped files. Git information created a `NUL` file on Linux.
- The screen redraws only changed rows, which removes flicker.

### Added earlier

- Direct API providers for OpenAI, Anthropic, Google Gemini, Groq, DeepSeek, Mistral, xAI, and OpenRouter, including streaming, native tool calls, model listing, and secure API key management.
- Fynext Ported ESP32: expressive robot face firmware for the ESP32-2432S08 (CYD) with animated eyes, eyebrows, blinking, touch gaze and RGB LED moods.
- USB serial bridge (`src/robot/face-bridge.js`) with auto port detection, reconnect and command throttling.
- `/face on|off|ports|port|test|emotion|status` command and automatic emotion hooks for agent events.
- `robotFaceEnabled`, `robotFacePort` and `robotFaceBaud` settings.
- Firmware documentation in `firmware/fynext-ported-esp32/` and `docs/robot-face.md`.

## [1.0.0]

### Added

- Interactive command palette with `Ctrl+P` / `Ctrl+N` and searchable slash commands.
- `@path` workspace file mentions with live suggestions and `Tab` completion.
- `!command` shell passthrough from the prompt.
- Session change tracking with `/changes`, `/undo`, and `/redo`.
- Five built-in themes (`fynext`, `dark`, `light`, `solarized`, `mono`) and `/theme`.
- Colored git diffs through `/diff`.
- Thinking detail toggle with `/details on|off` and `Ctrl+T`.
- `/compact` conversation summarization and `/export` to Markdown or JSON.
- `/editor` for opening files in an external editor.
- Desktop notification bell for completed tasks, configurable via `notifications`.
- Configurable key bindings with `/keybind` and persisted `keybinds` settings.
- `/init` workspace bootstrap that generates `AGENTS.md`.
- Workspace `AGENTS.md` instructions are included in the system prompt.
- Plain-terminal fallback with sanitized output for non-TTY sessions.

### Changed

- Reorganized the project into `bin/`, `src/cli/`, `src/agent/`, `src/ai/`, `src/tools/`, `src/context/`, `src/history/`, `src/config/`, `src/setup/`, `src/workflow/`, and `src/ui/`.
- Consolidated duplicate modules into single canonical files per responsibility.
- Moved the CLI entry point to `bin/fynext.js` and orchestration to `src/cli/main.js`.
- Extended the configuration defaults with generation, UI, editor, notification, and keybinding options.
- Improved hallucinated tool-call detection so valid tool names and safe fallbacks are parsed correctly.

### Fixed

- Restored parsing of tool calls that appear as plain text in model output.
- Prevented duplicate approval prompts for tool calls already approved by the agent.
- Preserved ANSI formatting in slash-command results only when explicitly requested, keeping plain output safe.

### Tests

- Added coverage for change tracking and undo/redo.
- Added coverage for the command palette, `@` mentions, and input history.
- Full suite runs with `npm test`.
