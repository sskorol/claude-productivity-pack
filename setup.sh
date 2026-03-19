#!/bin/bash
# Siemens project — Claude Code setup for new team members
# Run once from the project root: bash setup/setup.sh

set -e
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

echo "==> Installing project skills and agents into ~/.claude..."
mkdir -p ~/.claude/skills ~/.claude/agents

cp -r "$SCRIPT_DIR/skills/drive-video-download" ~/.claude/skills/
echo "    ✓ drive-video-download (skill)"

cp -r "$SCRIPT_DIR/skills/video-transcribe" ~/.claude/skills/
echo "    ✓ video-transcribe (skill)"

for agent in "$SCRIPT_DIR"/agents/*.md; do
  cp "$agent" ~/.claude/agents/
  echo "    ✓ $(basename "$agent" .md) (agent)"
done

echo ""
echo "==> Done. Now open Claude Code in this project and ask:"
echo ""
echo "    \"Run the workspace-setup agent to set up my machine\""
echo ""
echo "    It will install: Node.js 22+, ffmpeg, yt-dlp, GWS CLI + auth,"
echo "    GWS skills, Playwright, Chrome CDP, and mlx_whisper."
echo ""
