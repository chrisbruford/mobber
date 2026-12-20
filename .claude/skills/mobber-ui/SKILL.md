---
name: mobber-ui
description: Rehearse Mobber's design workflow and capture repeatable operator screenshots with fictional checkpoints. Use for UI regression checks, visual review and every PR with UI changes.
---

# Review the operator UI

From the project root, use Node 24+, pnpm 10, agent-browser and its Chromium browser. Install project dependencies with `pnpm install --frozen-lockfile` if needed.

Run `pnpm test:design` for the interaction check. Add `--screenshots` to save operator and projector views under `.mobber/tour/`, including the context choices and challenge review. The script builds in `.mobber/ui/`, serves a separate loopback preview, supplies fictional replies and closes its own browser session. It needs neither a microphone nor Claude credentials. It tests the Vue client. It cannot validate live recognition or the Claude CLI.

Start with the projector shot. Can a late arrival read the current proposal, the agreed decisions and the discussion topic at 1280 × 720? Check that a draft never appears, sharing an answer replaces the board temporarily, and switching sessions clears the screen.

Inspect the relevant shots at their original size. Check for clipped actions, confusing selection states and content that should stay private. For a comparison, save the first set outside the output folder before rerunning. The same filenames are reused.

For another state, adapt the sample or the `scene()` calls in [the walkthrough](../../../test/design.check.ts) locally. Keep reusable cases, with assertions immediately after the relevant action. For example, check the accepted design after reload and inspect what the next prompt omits. Preserve separate browser histories for unrelated sessions. Keep temporary shots and one-off fixtures out of the commit.

## Screenshots for UI pull requests

Follow the [PR requirements](../../../AGENTS.md#pull-requests). Capture the base revision first, then repeat the same steps on the PR revision with the same data and viewport. Check for browser errors before comparing the images.

Embed the reviewed images with descriptive alt text under **Screenshots** in the PR body. Use GitHub attachments or publish only the selected images on a separate `pr-assets/<topic>` branch and link to the raw files by commit SHA. Keep review images out of the feature diff. Open the rendered PR and check every image loads.
