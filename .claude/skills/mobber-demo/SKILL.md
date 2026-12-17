---
name: mobber-demo
description: Record a local MP4 walkthrough of Mobber's living design document, or adapt the existing tour to demonstrate a workflow. Use for demos and screencasts with fictional content.
---

# Record a Mobber walkthrough

Use the project root with dependencies installed, agent-browser, Chromium and ffmpeg on PATH. Run `pnpm test:design --record`. The video goes to `.mobber/tour/design.mp4`. Save an earlier take elsewhere before reusing the path.

The [tour](../../../test/design.check.ts) starts an isolated app, opens the sample discussion and shows a cited suggestion. The operator edits a point, omits another, then revises the design as the retention window changes. Recording stops before restoration and session isolation checks. The example uses scripted replies and no live subscription or room audio. Say so when presenting it.

When the story changes, choose one operator task, set up only its fictional evidence, and update the actions and assertions together. Hold on the outcome with `scene()`. Use a visible state to wait for the app, reserving pauses for reading time. Check the video for legibility and a clear ending. Verify its duration and dimensions with `ffprobe -v error -show_entries stream=width,height:format=duration .mobber/tour/design.mp4`.

Keep the recording local unless the user asks to share it. Never use a real meeting, a personal browser profile or a live Claude login as demo data.
