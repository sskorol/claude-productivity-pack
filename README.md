# Claude Code Productivity Toolset

An agentic productivity setup for non-coding tasks in Claude Code — Google Workspace, video transcription, and browser automation.

## What's included

**Agents** (specialized AI assistants for specific tasks):

| Agent | Purpose |
|---|---|
| `workspace` | Daily productivity: Gmail, Calendar, Sheets, Docs, Drive, Chat, Playwright |
| `workspace-setup` | Guided setup for all tools on a new machine |
| `video-transcribe` | Transcribe and summarize videos from Google Drive, Vimeo, YouTube, or Loom |

**Skills** (reusable instructions loaded into agents):

| Skill | Purpose |
|---|---|
| `video-transcribe` | Step-by-step video download + transcription with `mlx_whisper` |
| `drive-video-download` | Download protected Drive videos (`canDownload: false`) via live browser session |

## Prerequisites

- macOS with Apple Silicon (M-series) — `mlx_whisper` is Apple Silicon only
- [Claude Code](https://code.claude.com) installed
- [Brave](https://brave.com) or [Chrome](https://www.google.com/chrome/) (for protected Drive video downloads)
- Node.js 22+, Homebrew

## Install

```bash
git clone https://github.com/sskorol/claude-productivity-pack
cd claude-productivity-pack
bash setup.sh
```

This copies agents and skills into `~/.claude/` so Claude Code picks them up.

Then open Claude Code in the cloned folder and ask:

```
Run the workspace-setup agent to set up my machine
```

The agent will walk you through:

1. Installing system dependencies (Node.js 22+, ffmpeg, yt-dlp, uv)
2. Google Workspace CLI + OAuth setup
3. GWS skills (100+ Gmail, Calendar, Sheets, Docs, Drive, Chat workflows)
4. Playwright + Chromium for browser automation
5. Chrome CDP skill for interacting with your live browser session (Brave or Chrome)
6. `mlx_whisper` for on-device video transcription (~3 min/hour on M4 Pro)

## Usage examples

Ask Claude Code naturally — no slash commands needed:

```
Summarize my inbox
Schedule a 1:1 with Alex on Friday at 2pm
Transcribe this recording and summarize it in English: https://drive.google.com/...
Take a screenshot of this page and extract the table data
```

## Structure

```
claude-productivity-pack/
├── README.md
├── setup.sh              # copies agents + skills to ~/.claude/
├── agents/
│   ├── workspace.md          # daily productivity agent
│   ├── workspace-setup.md    # machine setup agent
│   └── video-transcribe.md   # video transcription agent
└── skills/
    ├── video-transcribe/     # transcription instructions (public)
    │   └── SKILL.md
    └── drive-video-download/ # CDP-based protected video download (private)
        ├── SKILL.md
        └── scripts/
            └── download.mjs
```

## Notes

- **Google auth**: `workspace-setup` handles OAuth. Re-run auth anytime with `gws auth login` in your own terminal (not from Claude Code — it opens a browser).
- **Protected Drive videos**: requires Brave or Chrome running with remote debugging enabled (`brave://inspect/#devices` or `chrome://inspect/#devices` → toggle on). The `drive-video-download` skill intercepts the streaming URL via Chrome DevTools Protocol.
- **Transcription model**: `whisper-large-v3-turbo` (~1.5 GB, downloaded on first use, cached at `~/.cache/huggingface/hub/`).
