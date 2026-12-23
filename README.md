<div align="center">

**English** · [Türkçe](README.md)

<a href="https://firexy.ct.ws">
  <img src="https://firexy.ct.ws/images/Team.png" alt="FirexyTeam logo" width="140" />
</a>

# Fynext

**Local Code Agent AI**

An AI-powered local agent for intelligent code analysis and management.

![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20Linux%20%7C%20macOS-1f2937?style=flat-square)
![Node.js](https://img.shields.io/badge/node-%3E%3D20-339933?style=flat-square&logo=node.js&logoColor=white)
![Python](https://img.shields.io/badge/python-%3E%3D3.8-3776AB?style=flat-square&logo=python&logoColor=white)
![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen?style=flat-square)

[Overview](#overview) · [Features](#features) · [Getting Started](#getting-started) · [Contributing](#contributing) · [Contact](#contact)

</div>

---

## Overview

Fynext is an advanced AI agent that runs in your local environment. It is designed to automate code analysis, project management, and development workflows.

It is an open-source solution that runs securely on your computer.

## Features

| Feature | Description |
| :-- | :-- |
| **Intelligent Code Analysis** | Analyzes your codebase and provides suggestions for improvement. |
| **Project Management** | Understands and organizes your project’s file structure. |
| **Local Execution** | With Ollama or Lumen everything runs on your machine. Cloud providers are optional and send your messages to the provider you choose. |
| **Lumen engine** | Run quantized GGUF models locally with llama.cpp, without requiring Ollama. |
| **Direct API providers** | Connect to OpenAI, Claude, Gemini, Groq, DeepSeek, Mistral, xAI, or OpenRouter with streaming and tool calling. |
| **Fast Processing** | Runs fast thanks to optimized performance. |
| **Targeted Solutions** | Customizable for specific tasks. |
| **Command Palette** | Search and run slash commands with `Ctrl+P` / `Ctrl+N`. |
| **Workspace Mentions** | Attach files to the conversation with `@path` suggestions. |
| **Shell Passthrough** | Run local commands directly with `!command`. |
| **Undo / Redo** | Track file changes and reverse them with `/undo` and `/redo`. |
| **Themes & Diff View** | Nine built-in themes and colored git diffs. |
| **Readable Code** | Syntax-highlighted code blocks; short ones open, long ones collapse. Click a header to toggle or copy it. |
| **Permissions** | Every command and every change to an existing file is shown first, with a diff. Allow it once, always allow it in this folder, or decline and say what to do instead. |
| **Live Task List** | Longer jobs show their steps, elapsed time, and live command output. |
| **Steering** | Keep typing while Fynext works; follow-ups join the task at the next step. |
| **Rewind** | Go back to an earlier message and restore the files as they were (`/rewind` or `Esc Esc`). |
| **MCP Servers** | Add tools such as GitHub, a database, or a browser from any MCP server, local or over HTTP. |
| **Sub-Agents** | Large tasks are split up; agents that only read run at the same time and report back. |
| **Background Commands** | Dev servers and watchers keep running while Fynext reads their output. |
| **Images** | Attach a screenshot with `@shot.png`, `Alt+V`, or by pasting its path. |
| **Custom Commands** | Turn a Markdown file in `.fynext/commands/` into your own slash command. |
| **Compact & Export** | Summarize context with `/compact`, export chats with `/export`. |
| **Fynext Ported ESP32** | Drive an ESP32-2432S028 robot face with animated eyes and expressions over USB serial. |

### Fynext Ported ESP32

Fynext can become the brain of a small robot face. The ESP32 renders its face
while Fynext sends session, task, progress, and response events over USB serial.
Touch makes the robot look at your finger.

- Firmware: [`firmware/fynext-ported-esp32/`](firmware/fynext-ported-esp32/)
- Guide: [`docs/robot-face.md`](docs/robot-face.md)
- Setup: `/port fynext esp32`, `/face ports`, `/face port COM5`

### Slash commands

| Command | Description |
| :-- | :-- |
| `/help` | List commands and shortcuts. |
| `/engine [provider]` | Switch between Ollama, Lumen, OpenAI, Claude, Gemini, Groq, DeepSeek, Mistral, xAI, and OpenRouter. |
| `/apikey [provider]` | Add or remove provider API keys using the operating system credential vault. |
| `/gpu [auto\|cpu]` | Show or set Lumen GPU usage. `cpu` is slower but more stable. |
| `/model`, `/models` | Switch models or choose a downloadable Lumen GGUF model. |
| `/review`, `/plan`, `/build`, `/mode` | Review, plan, or build workflows. |
| `/changes`, `/undo`, `/redo` | Inspect and reverse file changes made by tools. |
| `/diff [path]` | Show a colored git diff. |
| `/theme [name]` | List or switch themes. |
| `/port fynext esp32` | Enable and activate the Fynext ESP32 face for each conversation. |
| `/face [on\|off\|ports\|port\|test]` | Control the ESP32 robot face bridge. |
| `/details on\|off` | Toggle thinking details (`Ctrl+T`). |
| `/compact` | Summarize the conversation to reduce context. |
| `/export [file]` | Export the conversation as Markdown or JSON. |
| `/copy [n]` | Copy the last (or nth) code block to the clipboard. |
| `/editor [file]` | Open a file in the configured editor. |
| `/init [--force]` | Create or refresh `AGENTS.md` for the workspace. |
| `/keybind [action key]` | Show or change TUI key bindings. |
| `/permissions [ask\|edits\|auto\|reset]` | Choose what may run without asking. |
| `/resume`, `/history`, `/new`, `/clear`, `/exit` | Manage conversations and the session. |
| `/rewind` | Go back to an earlier message and restore files. |
| `/context` | Show what fills the context window. |
| `/doctor` | Check the engine, API key, model, Git, and terminal. |
| `/mcp [add\|remove\|reconnect]` | Connect and manage MCP servers. |
| `/jobs` | Show or stop background commands. |
| `/image` | Attach the picture on the clipboard (`Alt+V`). |
| `/commands` | List your own commands. |
| `/skills` | List skills, or create one. |
| `/voice` | Speak instead of typing. |
| `/computer` | Computer mode: Fynext uses your desktop on command. |
| `/preview` | Open a page of this project in your browser. |
| `/budget` | Show costs, or set a daily limit. |
| `/check` | Check types and lint after every change. |
| `/remember <rule>` | Save a project rule to `AGENTS.md`. |
| `/code auto\|collapsed` | Choose how code blocks open. |
| `/mouse on\|off` | Turn the mouse off to select text normally. |
| `/shortcuts` | Show every keyboard shortcut (or press `?`). |

### TUI shortcuts

| Shortcut | Action |
| :-- | :-- |
| `Enter` | Send the prompt. |
| `Tab` | Switch between Plan and Build modes. |
| `Shift+Tab` | Cycle permissions: ask, auto-accept edits, auto-approve. |
| `Esc` | Stop the running task. |
| `Esc Esc` | Clear the message, or rewind. |
| `Ctrl+R` | Search earlier messages. |
| `Ctrl+G` | Write the message in your editor. |
| `Alt+Enter` / `Ctrl+J` | Insert a new line. |
| `Ctrl+P` / `Ctrl+N` | Open the command palette. |
| `Ctrl+Up` / `Ctrl+Down` | Walk through input history. |
| `Ctrl+T` | Expand or collapse tool output. |
| `Ctrl+Y` | Copy the last code block to the clipboard. |
| `Ctrl+O` | Start a new conversation. |
| `Ctrl+L` | Redraw the screen. |
| `Ctrl+C` | Stop the running task; press twice to exit when idle. |
| `!command` | Run a shell command from the prompt. |

### Permissions

| Mode | Runs without asking | Asks |
| :-- | :-- | :-- |
| `ask` (default) | Reading, searching, new files in the workspace | Commands, changes to existing files, moving, deleting |
| `edits` | The above, plus edits in the workspace | Commands, deleting |
| `auto` | Almost everything | Risky actions |
| Plan mode | Reading and a short list of read-only commands | Those commands (in `ask` and `edits`) |

Risky actions ask in every mode and are never offered as "always allow":
deleting recursively, discarding Git work, force-pushing, running downloaded
code, elevated privileges, writing outside the workspace or into `.git`, and
opening addresses on your local network. Commands you always allow are stored
per folder in your own settings, never in the project.

### MCP servers

```text
/mcp add files npx -y @modelcontextprotocol/server-filesystem .
/mcp add docs https://example.com/mcp
/mcp
```

Servers you add are stored in your Fynext settings under `mcpServers`, where
you can also set `env` or `headers`; `${NAME}` is replaced by an environment
variable. A project can list servers in `.mcp.json`. Fynext shows the exact
command and asks before it starts one of those, and asks again when it changes.

Every MCP tool asks before it runs unless you allow that tool in that folder.
MCP tools are not available in Plan mode. Servers that need an OAuth sign-in
are not supported yet; use a token in `headers`.

### Images

Images work with cloud models that can see and with Ollama vision models.
Lumen models receive only the text. PNG, JPEG, GIF, and WebP up to 5 MB.

### Custom commands

Save `.fynext/commands/release.md` (or `commands/release.md` next to your
Fynext settings for all projects) and run `/release 1.2.0`:

```markdown
---
description: Prepare a release
---
Update the version to $1, add a changelog entry, and run the tests. Notes: $ARGUMENTS
```

### Checks after changes

Fynext parses each JavaScript or JSON file it changes and tells the model at
once when it is broken. It can also run the tools your project already uses:
`tsc`, `eslint`, `ruff`, `go vet`, and `cargo check`. They run code and settings
of the project, so Fynext asks once per folder. Change it with `/check on` and
`/check off`.

### Seeing pages

After building or changing a page, the model can look at it with `page_view`:
Fynext opens the file or your local dev server in a hidden window of Chrome,
Edge, Brave, or Chromium with an empty profile, takes desktop and mobile
screenshots, and collects errors. It asks before the first time. The model needs
to support images; others still get the list of problems. `/preview` opens the
page in your own browser.

### Speech

`/voice` turns the microphone on: speak, and Fynext writes your words into the
box and sends them after a short pause. Type anything to keep a message from
being sent. F2 writes one spoken message into the box without sending it.

- Say "durdur" or "stop" to stop the task, "hayır" or "no" to decline a question,
  and "dinlemeyi kapat" or "stop listening" to turn the microphone off. A yes
  always needs the keyboard, because anyone in the room could say it.
- The first time, choose who writes down your words; `/voice engine` changes it.
  Google Gemini, OpenAI, and Groq need no download, only a key (the same one as in
  `/apikey`). They receive the sound of what you say, not the silence between, and
  may charge for it; `/budget` does not count this.
- "This computer" uses Whisper: private, free, and offline after one download
  (about 560 MB, or 1 GB on disk).
- This works with every model engine. Claude takes no sound from other programs,
  so with `/engine claude-code` one of these listens and Claude answers.
- The language follows your system; change it with `/voice en` or `/voice tr`.
  `"voiceModel": "small"` in the settings picks a model that needs less memory.

### Computer mode (Windows)

`/computer` (or `/cc`) switches to a mode of its own next to BUILD and PLAN. In it
Fynext only does what you say on this computer: it sees the screen, opens apps,
clicks, and types. Just say "open Firefox" or "write a shopping list in Notepad".
It has no access to files, commands, or your project there, and the coding modes
have none to your desktop. Tab leaves the mode and comes back; `/computer off`
ends it.

- It is off by default, and Fynext asks once for each new program, in every
  permission mode. In programs that can start others, such as Windows Explorer or
  VS Code, each text, key, and double click needs a yes.
- Terminals, password managers, the registry editor, the task manager, and
  Windows security windows are off limits. Password fields are never filled in.
- Screenshots go to the model you use, so close private windows first.
- It waits while you use the mouse or keyboard. Push the mouse into the top left
  corner of the screen to stop at once, or type `/computer off`.
- Programs that run as administrator do not accept its input.

### Costs

The status line shows the estimated cost of this session for API engines.
`/budget` shows today and the last seven days, and `/budget 5` sets a daily limit
of five dollars, after which Fynext asks before going on. Prices come from
OpenRouter's public list, which is downloaded once a day when an API engine is
in use; set your own in the settings, in dollars per million tokens:
`"prices": { "my-model": { "input": 1, "output": 4 } }`. These are estimates;
the bill of your provider is what counts.

### Remote MCP servers

`/mcp add docs https://example.com/mcp` connects a remote server. If it wants a
sign-in, run `/mcp login docs` and approve it in the browser; the token is kept
in the credential store of your system, and `/mcp logout docs` deletes it. A
server that does not register apps by itself needs a `"clientId"` in its entry
in the settings. Prompts of a server appear as `/server:prompt`.

### Skills

A skill is a folder with a `SKILL.md` that explains how to do one kind of task.
Fynext shows the model only the names and descriptions; the model loads the
instructions when a request matches. You can also run a skill yourself with
`/name`. `/skills` lists them and `/skills new <name>` creates one.

```markdown
---
name: release-notes
description: Writes release notes. Use when the user asks for a changelog or a release.
---
1. Read the commits since the last tag.
2. Group them as described in reference/style.md.
```

| Folder | Available in |
| :-- | :-- |
| `.fynext/skills/`, `.claude/skills/`, `.agents/skills/` | this project |
| `skills/` next to your Fynext settings, `~/.claude/skills/`, `~/.agents/skills/` | every project |

Skills made for Claude Code work as they are. Scripts in a skill run through
`shell_exec`, so they need the usual approval, and `allowed-tools` in a skill
does not lift it. Add `disable-model-invocation: true` for a skill that only you
may start. Small local models see a skill when the request names it.

### Scripts and one-shot tasks

```bash
fynext "explain this project"        # open with a first message
fynext -p "summarize src/" --plan    # print the answer and exit
fynext -p "list TODOs" --json        # machine-readable result
fynext --continue                    # carry on in this folder
fynext doctor                        # check the installation
```

Without a terminal nobody can approve anything, so actions that need approval
are declined.

## Possible Additions

Fynext can be extended in several useful directions to make it more powerful for everyday development workflows:

- **Project-aware AI summaries**: Add automatic summaries for repositories, modules, and folders so the agent can explain architecture quickly.
- **Task automation workflows**: Support repeatable workflows such as "run tests", "build project", "generate changelog", and "open PR summary" with guided steps.
- **Better code review support**: Detect bugs, risky patterns, performance issues, and security concerns before a change is merged.
- **Multi-model switching**: Allow quick switching between local and remote LLM providers with saved preferences per workspace.
- **Context indexing**: Create a searchable local index of project files and documentation to help the agent answer codebase-specific questions faster.
- **Git integration**: Add review of diffs, commit messages, branch comparisons, and branch-specific file recommendations.
- **Autonomous planning mode**: Allow Fynext to propose execution plans before modifying code, especially for larger refactors.
- **Documentation generation**: Auto-generate README, API docs, and inline comments from code structure and conventions.
- **User-friendly plugins**: Expose a lightweight extension system for custom tools, commands, and workspace presets.

These additions would make Fynext more useful as an everyday local engineering assistant while keeping its focus on privacy, local execution, and developer control.

## Getting Started

### Requirements

| Component | Version | Status |
| :-- | :-- | :-- |
| Operating system | Windows, Linux, or macOS | Required |
| Node.js | 20 or later | Required |
| Python | 3.8 or later | Optional |

### Installation

Install Fynext globally via npm:

```bash
npm install -g github:firexystudio-lang/Fynext
```

### Using Lumen

Fynext keeps Ollama as the default engine. In the CLI, switch to Lumen and choose a model:

```text
/engine lumen
/models
/model gemma-4-e2b-it-q4_0
```

Gemma 4 E2B Q4_0 (about 2.65 GiB) is the default Lumen model. The catalog also retains Qwen2.5 Coder 1.5B Q4_K_M (about 1.04 GiB) and Q5_K_M (about 1.20 GiB) as smaller alternatives. Fynext asks before downloading, verifies each GGUF file's SHA-256, and can resume an interrupted download. Gemma 4 is provided under Apache-2.0; see the [model card](https://huggingface.co/google/gemma-4-E2B-it). Lumen uses llama.cpp's native function-calling interface, with automatic GPU detection and CPU fallback. Gemma E2B is a compact model; larger Ollama models may provide stronger results, at the cost of more memory and storage.

Models are stored in the Fynext user configuration directory under `models/lumen`. Set `FYNEXT_MODEL_DIR` to use another location. Ollama remains available with `/engine ollama`.

### Using API providers

Fynext also supports direct API connections to OpenAI, Anthropic Claude, Google
Gemini, Groq, DeepSeek, Mistral, xAI, and OpenRouter. API providers use the same
agent tools and streaming conversation flow as Ollama. API calls leave your
computer and are subject to the selected provider's privacy and billing terms.

Add a key from the interactive terminal with `/apikey <provider>`. Fynext
prompts for the key without displaying it and stores it in the operating
system's credential vault:

```powershell
npm start -- --provider openai
```

In the Fynext prompt, save the key and choose a model:

```text
/apikey openai
/models
```

You can check which keys are configured with `/apikey` and remove one with
`/apikey remove openai`. Alternatively, provide an API key through its
environment variable before starting Fynext; for example, in PowerShell:

```powershell
$env:OPENAI_API_KEY = "your-key"
npm start -- --provider openai
```

You can also start with another provider using `--provider anthropic`,
`--provider gemini`, `--provider groq`, `--provider deepseek`, `--provider
mistral`, `--provider xai`, or `--provider openrouter`. To switch providers
inside an interactive session, use `/engine <provider>`; set the provider's
key with `/apikey <provider>` or set its environment variable first.

Supported provider IDs and environment variables:

| Provider | `/engine` ID | Environment variable |
| :-- | :-- | :-- |
| OpenAI | `openai` | `OPENAI_API_KEY` |
| Anthropic Claude | `anthropic` | `ANTHROPIC_API_KEY` |
| Google Gemini | `gemini` | `GEMINI_API_KEY` |
| Groq | `groq` | `GROQ_API_KEY` |
| DeepSeek | `deepseek` | `DEEPSEEK_API_KEY` |
| Mistral | `mistral` | `MISTRAL_API_KEY` |
| xAI Grok | `xai` | `XAI_API_KEY` |
| OpenRouter | `openrouter` | `OPENROUTER_API_KEY` |

#### Claude subscription (`claude-code`)

`/engine claude-code` uses the official [Claude Code](https://code.claude.com/docs/en/setup)
program installed on your computer, with your own Claude plan. Claude Code
signs in by itself; Fynext never reads or stores that login. Type `/login` in
Fynext to open its sign-in in the browser, or create a token with `claude setup-token` and set it for
Claude Code:

```powershell
setx CLAUDE_CODE_OAUTH_TOKEN "your-token"
```

Open a new terminal afterwards. Fynext's own tools, approvals, and diffs are
used; the tools of Claude Code are switched off. A subscription token is not an
API key and cannot be entered with `/apikey`. Usage follows the terms and limits
of your Claude plan.

`FYNEXT_API_KEY` can be used as a fallback for the currently selected provider.
Keys entered with `/apikey` are stored in the operating system credential
vault, not in Fynext's settings file. `/models` retrieves the model catalog
from the selected provider.

### Project structure

```text
bin/            CLI entry point
src/cli/        main orchestration and TUI wiring
src/agent/      intent routing and tool status formatting
src/ai/         Ollama client and tool-call parsing
src/tools/      filesystem, git, web, and shell tools
src/context/    project memory and conversation context
src/history/    chat history and change tracking (undo/redo)
src/ui/         screen, theme, text helpers, plain fallback
src/config/     defaults and settings persistence
src/setup/      first-run setup
src/workflow/   feature roadmap and workflow presets
test/           node:test suites and fixtures
config/         system prompt and user settings
```

Run the test suite with `npm test`.

### Running on Termux (Experimental)

> [!WARNING]
> **Notice for curious Termux users**
>
> With all required packages in place, Fynext starts without issues on Termux; this has been tested by the developer. However, on devices that are not flagship-class, the phone has been observed to freeze completely and the system UI to stop responding.
>
> This method is experimental. Before trying it, save any open work and close background apps.

## Feature Roadmap

Fynext now includes the full recommended feature set as a practical roadmap for the project, with a mix of shipped capabilities and planned extensions.

| Feature | Status | Notes |
| :-- | :-- | :-- |
| Project-aware AI summaries | ✅ Implemented | Builds a project memory snapshot in `.fynext/project-memory.json` and keeps key files, languages and git details ready. |
| Task automation workflows | ✅ Implemented | Built-in commands support review, status checks, planning and build-oriented flows. |
| Better code review support | ✅ Implemented | `/review` and project memory analysis flag risky patterns, TODOs and secret-like strings. |
| Multi-model switching | ✅ Implemented | The config supports multiple model profiles and can switch with `/model`. |
| Context indexing | ✅ Implemented | Workspace metadata is cached for faster project-aware answers. |
| Git integration | ✅ Implemented | Git branch, status and recent commits are surfaced through `/git` and `/project`. |
| Autonomous planning mode | ✅ Implemented | `/plan` mode is available for read-only analysis and safe recommendations. |
| Interactive TUI productivity | ✅ Implemented | Command palette, `@` file mentions, shell passthrough, themes, keybindings and notifications. |
| Change tracking and undo | ✅ Implemented | File mutations are recorded per session and can be reversed with `/undo` or reapplied with `/redo`. |
| Context control | ✅ Implemented | `/compact` summarizes long conversations and `/export` writes Markdown or JSON transcripts. |
| Documentation generation | 🟡 Planned | Useful for README, API docs and inline code explanations. |
| User-friendly plugins | 🟡 Planned | Configurable presets and custom workflow extensions can be layered on top of the existing tool system. |

### Built-in workflow presets

The project now ships with reusable action sets for common engineering tasks:

- Review & risk check → `/project` → `/review` → `/git`
- Build & validate → `/mode build` → `npm test` → `npm run build`
- Changelog summary → `/git` → `git log --oneline -10` → summarize changes
- PR summary → `/project` → `/git` → review changed files → summarize impact

## Contributing

Your contributions are greatly appreciated. Use the **Issues** section for bug reports and suggestions, and follow the steps below to contribute code:

1. **Fork** the repository.
2. Create a feature branch:

   ```bash
   git checkout -b feature/feature-name
   ```

3. **Commit** your changes:

   ```bash
   git commit -m "A short, descriptive commit message"
   ```

4. **Push** your branch to the remote repository:

   ```bash
   git push origin feature/feature-name
   ```

5. Open a **Pull Request** on GitHub.

## Contact

**FirexyTeam**

- **Website:** [firexy.ct.ws](https://firexy.ct.ws)
- **Email:** [mfiretechh@gmail.com](mailto:mfiretechh@gmail.com)
- **GitHub:** [@firexystudio](https://github.com/firexystudio)

## Support

If you find Fynext useful, please consider supporting the project by giving the repository a ⭐.

---

<div align="center">

<sub>Made with ❤️ by FirexyTeam</sub>

</div>
