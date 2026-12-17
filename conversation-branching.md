# Conversation branching in Mobber

**Status** — Future experiment after the single-conversation POC.

During a design session, the mob may want to explore two plausible approaches before committing to either. The operator could fork the main Claude conversation at a checkpoint so each alternative starts with the same requirements, constraints and agreed decisions. The team could then compare the results on the projector.

## Example session

1. The team agrees that consumers must be able to recover missed account updates. The operator checkpoints the discussion.
2. Fork A explores event delivery with replay. Fork B explores a synchronous API with a change cursor. Give both the same failure scenario and ask for a sequence diagram, trade-offs and unresolved risks.
3. Show the results side by side. The team can challenge either branch or request a small prototype without adding those exchanges to the main conversation.
4. The operator sends the reviewed findings back to the main conversation. Record the team's decision and rationale only after explicit approval. If the team is undecided, keep the question open.

## How to try it with Claude Code

Mobber keeps one main Claude session ID per design session. Run both commands before advancing the main conversation so they branch from the same point.

```sh
claude -p --resume "$MAIN_SESSION_ID" --fork-session --output-format json \
  "Explore event delivery with replay. How does a consumer recover after an hour offline?"

claude -p --resume "$MAIN_SESSION_ID" --fork-session --output-format json \
  "Explore a synchronous API with a change cursor. How does a consumer recover after an hour offline?"
```

Save each returned `session_id` with its option name and parent checkpoint. Use `--resume` with the branch ID for follow-ups. To bring findings back, pass the selected summaries explicitly to `--resume "$MAIN_SESSION_ID"`. Claude Code forks conversation history. Any prototype files need separate directories or Git worktrees to avoid overwrites.

**First test** — Run the two forks above, follow up in one, then resume the main conversation. Check that the alternatives stay independent and that the operator can bring back a comparison without marking either option as agreed.

See [Claude Code session resumption and forking](https://code.claude.com/docs/en/how-claude-code-works) and the [CLI reference](https://code.claude.com/docs/en/cli-reference).
