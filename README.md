<div align="center">

**English** · [Türkçe](README.tr.md)

<img src="assets/readme/logo.gif" alt="Fynext starting in a terminal: letters and digits fly in and form the logo" width="860" />

### The coding agent that lives in your terminal

Reads your project, writes the code, runs the tests, and asks before anything risky.<br/>
Use a local model, your own API key, or your Claude plan.

![Version](https://img.shields.io/badge/version-1.1.0-ff9d2e?style=for-the-badge&labelColor=1c1c1c)
![Node.js](https://img.shields.io/badge/node-%E2%89%A5%2020-72cd9a?style=for-the-badge&labelColor=1c1c1c)
![Platform](https://img.shields.io/badge/Windows%20%C2%B7%20Linux%20%C2%B7%20macOS-6faee1?style=for-the-badge&labelColor=1c1c1c)
![License](https://img.shields.io/badge/license-MIT-f07878?style=for-the-badge&labelColor=1c1c1c)

[**Install**](#install) · [**What it does**](#what-it-does) · [**Engines**](#pick-your-engine) · [**Guide**](docs/guide.md) · [**What's new**](CHANGELOG.md)

</div>

## Install

You need [Node.js](https://nodejs.org) 20 or later.

```bash
npm install -g github:firexystudio-lang/Fynext
```

Open a project folder and start it:

```bash
fynext
```

Then type `/engine` to choose a model, and say what you want.

## See it work

<p align="center">
<img src="assets/readme/demo.gif" alt="Fynext reads a file, shows the change as a diff, waits for a yes, and runs the tests" width="860" />
</p>

## What it does

<table>
<tr>
<td width="50%" valign="top">
<img src="assets/readme/safety.png" alt="Fynext asks before it runs a command that deletes files" />
<h3>🛡️ Nothing risky without you</h3>
Commands and edits are shown in full first. Risky ones ask in every mode, and <b>No</b> is preselected. <code>/undo</code> and <code>/rewind</code> bring your files back.
</td>
<td width="50%" valign="top">
<img src="assets/readme/plan.png" alt="Plan mode with a table of problems and changes" />
<h3>🧭 Plan first, build after</h3>
Press <kbd>Tab</kbd> for PLAN: Fynext reads and thinks but changes nothing. Press it again and it gets to work.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="assets/readme/computer.png" alt="Computer mode types a shopping list in Notepad" />
<h3>🖥️ Computer mode <sup>new</sup></h3>
<code>/computer</code> on Windows: say “open Firefox” and it does just that. It asks once per program and stays out of terminals and password managers.
</td>
<td width="50%" valign="top">
<img src="assets/readme/voice.png" alt="Fynext listens while the message box fills with spoken words" />
<h3>🎙️ Talk to it <sup>new</sup></h3>
<code>/voice</code> or <kbd>F2</kbd>, in Turkish, English, and many more. Use Gemini, OpenAI, or Groq, or keep your voice on your own computer.
</td>
</tr>
</table>

**And also**

| | |
| :-- | :-- |
| 👀 **Sees what it builds** | Opens your page on desktop and mobile, then fixes what looks wrong. |
| 🔌 **MCP servers** | GitHub, databases, and more, local or remote with sign-in. |
| 🧠 **Skills** | Folders with a `SKILL.md`. Skills written for Claude Code work as they are. |
| 🤝 **Sub-agents** | Large jobs are split up, and readers run side by side. |
| ✅ **Automatic checks** | `tsc`, `eslint`, `ruff`, `go vet`, and `cargo check` after each change. |
| 💸 **Cost limit** | `/budget 5` asks before an API engine goes over five dollars a day. |
| 🖼️ **Images** | Paste a screenshot with <kbd>Alt</kbd>+<kbd>V</kbd>. |
| ⚙️ **Background commands** | Dev servers keep running while Fynext reads their output. |
| 🤖 **A robot face** | An ESP32 screen that shows what Fynext is [up to](docs/robot-face.md). |

## Pick your engine

<p align="center">
<img src="assets/readme/engines.png" alt="Menu with eleven model engines" width="760" />
</p>

| | Engine | You need |
| :-- | :-- | :-- |
| 🏠 **Local** | `ollama`, `lumen` | [Ollama](https://ollama.com/download), or nothing extra with Lumen. Your code stays on your computer. |
| ⭐ **Claude plan** | `claude-code` | [Claude Code](https://code.claude.com/docs/en/setup), then `/login` |
| ☁️ **API key** | `openai` `anthropic` `gemini` `groq` `deepseek` `mistral` `xai` `openrouter` | A key, saved with `/apikey` in the credential store of your system |

Cloud engines receive the messages and files of your task, under the terms of that provider.

## Nine themes

<p align="center">
<img src="assets/readme/themes.png" alt="The themes tokyonight, catppuccin, gruvbox, and nord" width="860" />
<br/><sub>tokyonight · catppuccin · gruvbox · nord. Switch with <code>/theme</code>.</sub>
</p>

## Good to know

| Key | |
| :-- | :-- |
| <kbd>Tab</kbd> | Switch between BUILD and PLAN |
| <kbd>Shift</kbd>+<kbd>Tab</kbd> | Choose what may run without asking |
| <kbd>Esc</kbd> | Stop · twice to go back in time |
| <kbd>/</kbd> <kbd>@</kbd> <kbd>!</kbd> | Commands · attach a file · run a shell command |
| <kbd>?</kbd> | Every shortcut |

```bash
fynext "explain this project"        # open with a first message
fynext -p "summarize src/" --plan    # print the answer and exit
fynext --continue                    # carry on where you stopped
fynext doctor                        # check the installation
```

📖 Everything else is in the **[guide](docs/guide.md)**.

## Contribute

Bugs and ideas are welcome in [Issues](https://github.com/firexystudio-lang/Fynext/issues). Computer mode and speech are brand new, so reports about them help most. To change the code, fork it, run `npm test`, and open a pull request.

<div align="center">
<br/>

**If you like Fynext, give it a ⭐**

[Website](https://firexy.ct.ws) · [Email](mailto:mfiretechh@gmail.com) · [GitHub](https://github.com/firexystudio) · [MIT License](LICENSE)

<sub>Made with ❤️ by FirexyTeam</sub>

</div>
