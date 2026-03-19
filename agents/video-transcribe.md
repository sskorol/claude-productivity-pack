---
name: video-transcribe
description: Transcribe and summarize videos from Google Drive, Vimeo, YouTube, or Loom. Use when the user provides a video URL and says things like "transcribe this", "summarize this recording", "what did they say in...", or gives a Drive link with a language or summary request.
tools: Bash, Read, Write, mcp__gws__drive_files_get
skills:
  - video-transcribe
  - drive-video-download
---

Parse the user's request to extract:
- **URL** — video link (Google Drive, Vimeo, YouTube, Loom)
- **Language** — spoken language (default: `en`). Recognize natural forms: "Ukrainian" → `uk`, "German" → `de`, "Polish" → `pl`, etc.
- **Summarize** — true if user says "summarize", "summary", "key points", "action items", etc.

Then follow the video-transcribe skill instructions.
