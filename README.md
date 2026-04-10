# Stealth Notes

An Obsidian plugin that provides a discreet AI assistant disguised as a regular notes page. Powered by [Claude Code](https://docs.anthropic.com/en/docs/claude-code).

## Requirements

- [Obsidian](https://obsidian.md) (desktop only)
- [Claude Code CLI](https://docs.anthropic.com/en/docs/claude-code) installed and signed in

## Installation

1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/KevinZingg/stealth-notes/releases)
2. Create a folder called `stealth-notes` inside your vault's `.obsidian/plugins/` directory
3. Place the three files inside that folder
4. Open Obsidian Settings > Community plugins > Enable "Stealth Notes"

## Usage

- **Open:** `Ctrl/Cmd + P` > "Open Stealth Notes"
- **New session:** `Ctrl/Cmd + P` > "New Stealth Session"
- **Send:** `Enter`
- **New line:** `Shift + Enter`
- **Stop response:** `Escape`
- **Images:** Paste (`Ctrl/Cmd + V`) or drag-and-drop

Responses are automatically copied to clipboard.

## Settings

| Setting | Description |
|---------|-------------|
| Claude CLI Path | Path to `claude` binary (default: `claude`) |
| Model | Model override (e.g. `sonnet`, `opus`) |
| System Prompt | Custom system prompt |
| Working Directory | Working directory for Claude CLI |
| Allowed Tools | Comma-separated tool list (e.g. `Read,Bash,Grep`) |
| Permission Mode | Claude permission mode |
| Note Title | Title displayed at the top |
| Note Subject | Subject shown in metadata |

## Building from source

```bash
npm install
npm run build
```

## License

MIT
