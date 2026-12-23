# Working on Mobber

Read [VISION.md](VISION.md) before changing the product experience. Start with what the room needs to see and how the operator can stay in the discussion. [README.md](README.md) covers supported hardware, setup and the current workflow. Claude Code imports these instructions from `CLAUDE.md`.

## Where a change belongs

- `src/session.ts` owns transcript grouping, corrections, prompt snapshots and session export. `src/design.ts` handles document edits, revisions and design export. Keep these rules testable without Vue.
- [Transcript corrections](docs/corrections.md) use `src/corrections.ts` for evidence and rules, `src/useCorrections.ts` for scheduling and review, and `inference.ts` for local or Claude checks. `src/useModels.ts` loads the model lists cached by `discovery.ts`.
- `src/App.vue` persists sessions and controls projection. `src/board.ts` selects board content. Both views use `Board.vue`. `Transcript.vue` and `audio.ts` capture the room. `Desk.vue` coordinates checkpoints, questions, reviews and decisions. Keep operator controls off the shared screen.
- [Linked sources](docs/sources.md) use `sources.ts` for the saved list, Keychain, file rules and launch settings, `evidence.ts` to verify citations, and `src/useLinked.ts` for the choice in each session.
- `server.ts` serves the built app on loopback and checks local requests. `claude.ts` and `speech.ts` manage subprocesses. The Swift worker lives in `speech/`. Keep test fixtures out of the live server.

## Behaviour to protect

- Audio stays on this Mac. Voice references last for one active session. Use synthetic voices for checks. Keep recordings, downloads, real transcripts, credentials and Claude IDs out of Git and screenshots.
- Consecutive turns can share a paragraph. Preserve the underlying clips, times and stable line numbers for corrections and citations.
- Send checkpoints and questions only when the operator submits them. Keep the subscription check and keep transcript text separate from instructions. Tools stay disabled unless the operator turned on a linked source in this session. Mark only the captured lines as sent after a complete response. Recording can continue during a request.
- Model discovery and selection send no meeting text. Claude corrections require an explicit one-off request or opt-in to recurring checks. Never persist that remote permission, switch providers automatically, resume the checkpoint conversation or mark lines as sent during corrections.
- With linked sources, Claude can only read what the operator chose. Never allow a tool that makes changes, a personal Claude setting or another server. Keep tokens in the Keychain and out of the browser, arguments, files and errors. Keep only citations that a tool returned in the same request. Projected answers and documents name their references, but not the lines or quotes that Claude read. A projected or downloaded design also names the speaker and time behind each item, but not the words.
- Suggestions need review. Applying a design edit never records a decision. Start live board sharing only on explicit request, follow saved changes and keep drafts private. Single slides are snapshots. Clear the wall on session switch. Check both Markdown exports when content boundaries change.
- Existing browser sessions must still open. Exercise an older session with missing fields and a second independent session. Never clear an operator's browser data to fix a test.

## Verification

For [correction benchmarks](docs/correction-benchmark.md), import the unedited session export with `pnpm benchmark:corrections add <id> <file>`. Keep cases outside Git under `~/.mobber/benchmarks/corrections/`. Record only explicit human decisions as confirmed or rejected. Keep inferred and uncertain edits separate. Run `pnpm benchmark:corrections check` and `pnpm benchmark:corrections score` after labelling. Never send meeting text to Claude without explicit permission for the case and model.

Start with a failing example for a bug. Name the fault each test should catch and use the cheapest layer that observes it. Check results and side effects before the next action can hide them. After a refusal or cancellation, assert what stayed unchanged. Reuse a scenario when the setup and history match. Keep independent histories separate. Search for other callers and assertions that rely on the old behaviour.

| Change | Check |
| --- | --- |
| Session rules, prompts, validation or export | `pnpm test` with literal expected results. Cover failure and retry where state could be lost. |
| Transcript corrections or model choices | `pnpm test` and `pnpm test:design` with fictional excerpts and scripted providers. Check opt-in, cancellation, stale evidence and projector privacy. |
| Linked sources or Claude launch settings | `pnpm test`, then `pnpm test:sources` with the real CLI and fictional files. Check refused files and tools, cancel, and that no copy or process remains. |
| Vue or TypeScript | `pnpm build` for type checking and the production bundle. For design interactions run `pnpm test:design` with agent-browser. Check keyboard use and laptop widths. |
| Speech and attribution | `pnpm speech`, then `pnpm test:speech`. Check the Whisper override if shared code changed. For accuracy claims use the [replay guide](test/LocalSpeech/README.md) and distinguish scripted voices from room recordings. |

Use a separate browser session and port for rehearsals. A running server reads `dist/` from disk, so use the isolated UI check when someone is using Mobber. Keep command examples, setup notes and any affected walkthrough in step with the code.

## Pull requests

Explain what changes for the user, which checks you ran, what they prove and any remaining uncertainty.

**Every PR that changes the UI must embed screenshots in the PR description**, including PRs opened with `gh`. Use [mobber-ui](.claude/skills/mobber-ui/SKILL.md) with fictional data. Show the same interaction on the base and PR branches at the same viewport. For new UI, show the key states and result. Include the projector whenever its view changes. Inspect each image for privacy and readability, then verify it renders on GitHub. Refresh the screenshots after further UI changes.

## Project skills

- [mobber-ui](.claude/skills/mobber-ui/SKILL.md) checks the operator workflow and captures repeatable screenshots with fictional data.
- [mobber-demo](.claude/skills/mobber-demo/SKILL.md) records or updates the design walkthrough.
