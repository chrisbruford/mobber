# Linked sources

[Engineering guide](README.md) · [Checkpoints](checkpoints.md) · [Operator steps](../README.md#link-sources-for-claude)

Linked sources let Claude read files, folders and MCP servers while it answers a checkpoint or a question. Without them, a request has no tools and only sees the text in **Preview text**.

## What is saved, and where

| Where | Contents |
| --- | --- |
| `~/.mobber/sources.json` (mode 0600) | Name, path or address, sign-in type and chosen tools for each source |
| macOS Keychain, service `Mobber` | The token for a server, stored under the source ID |
| Session in browser storage | `linked`: the IDs that are on in this session |

The list survives a restart and is shared by all sessions on this Mac. Each session keeps its own choice. A new session copies the choice from the session that was open. A source that you add is on in the current session only. Older sessions, the example board and the tour have none. The tour shows fictional sources on its sample checkpoint.

The browser sends IDs. It never receives a token. Paths come from the macOS file window, so a page cannot ask the server to read a path of its choice.

## Follow a request

```mermaid
sequenceDiagram
    actor Op as Operator
    participant UI as Desk.vue
    participant Node as server.ts
    participant Src as sources.ts
    participant CLI as Claude Code
    Op->>UI: Send to Claude
    UI->>Node: POST /checkpoint with source IDs
    Node->>Src: prepareSources()
    Src->>Src: List blocked files, copy single files, read tokens
    opt Challenge with Investigate in depth
        par Up to three separate checks
            Node->>CLI: Full discussion and one question
            CLI-->>Node: Findings with references
        end
        Node->>Node: Keep findings that evidence supports
    end
    Node->>CLI: Start with chosen sources only
    alt A server is off, or a chosen tool now makes changes
        Node-->>UI: Error, and Claude never sees the prompt
    else Ready
        Node->>CLI: Prompt
        loop Each file or tool result
            CLI-->>Node: Result
            Node-->>UI: Name of what Claude opened
        end
        CLI-->>Node: Answer, changes and references
        Node->>Node: Remove references that Claude did not open
        Node-->>UI: Final answer
    end
    Node->>Src: Delete temporary files
```

[`sources.ts`](../sources.ts) owns the saved list, the Keychain, the file rules and the launch settings. [`claude.ts`](../claude.ts) starts the CLI. [`evidence.ts`](../evidence.ts) records what the tools returned.

## What Claude can read

A request with sources drops `--safe-mode`, because safe mode also blocks MCP servers. It uses `--restricted` with no settings files, so the operator's own hooks, plugins, permissions and `CLAUDE.md` do not load. Claude starts in `~/.mobber/claude`, an empty folder.

- **Folders** are read in place with `Read`, `Grep` and `Glob`. Mobber blocks `.env*`, `.git` and everything Git ignores, in this repo and in every repo inside it. It builds that list for each request. If Git fails, Mobber sends nothing. A file that becomes ignored while Claude is working is not blocked until the next request.
- **Single files** are copied to a temporary folder for the request, because Claude can only be limited to folders. The copy is deleted when the request ends.
- **MCP servers** are limited to the tools that the operator chose. `allowedMcpServers` names each address, so no other server loads. `ToolSearch` keeps tool descriptions out of the prompt until Claude needs them.

Tools that a server labels as making changes cannot be chosen. Mobber reads the labels again before each request and stops if a chosen tool changed. The labels are the server's own claim, so use a read-only token when the server accepts one.

| Sign-in | How it works |
| --- | --- |
| Token | Passed to Claude in its environment, never on the command line. Mobber cannot check that it is read-only. |
| Claude's sign-in | For servers that only have a browser sign-in. Offered for the connectors that are signed in to Claude. It may also allow changes, so the chosen tools are the only limit. |
| None | For a server that needs no sign-in. |

Servers that run as a local command are not supported. Mobber hides servers whose address holds a login or a query, because those can contain a secret. A secret in the path of an address would still show in the operator window.

## Evidence

Claude puts citations in `references`, on the answer and on each change and challenge. Mobber keeps a reference only when a tool returned it **in this request**:

- A file line must have been printed by `Read`, or by a `Grep` that showed line numbers.
- A ticket or page must have its ID or title in a result from that server. Mobber matches text only, so a result that says "BILL-99 not found" also counts.

For a ticket or page, Claude also gives a title and a short quote. Mobber keeps each one only if a result about that item has the same words. A result is about an item when it, or the call that asked for it, names the ID. A result that lists several items counts for all of them.

Mobber removes other references. A proposed change with no transcript line and no remaining reference is left out, and the review says how many. This shows that Claude saw the text. A person still decides whether it supports the point.

In the operator window, **Sources (n)** opens the evidence for an answer, a challenge or a design item: what someone said, the lines of a file, and the title and quote of a ticket or page. A source saved without a title or quote shows only where it came from. Both Markdown exports and **Show on projector** name each source, for example `billing-service/src/charge.ts:12`, but leave out the lines and quotes. A page that only has a long ID is named by its title. The live board shows only the item text, to save space. Nothing reaches the projector until the operator shows it or applies it to a shared design.

## Briefing and Investigate in depth

**Briefing** appears under **Ask Claude** when a source is on. It works before anyone speaks.

**Investigate in depth** appears for **Challenge**. It starts separate conversations for the code (files and folders), tickets (MCP servers) and past decisions. Each gets the full transcript and is not saved. The final answer gets their supported findings. If one check fails, the review says so. If all fail, the final answer still reads the sources itself.

A request with sources can run for up to 10 minutes. Other requests keep the 3-minute limit.

## Turning a source off

Turning a source off stops new reads. The Claude conversation still remembers what it read. Use **Advanced context** to start a fresh conversation.

## Check a change

- [`pnpm test`](../test/sources.test.ts) uses fake `claude`, `security` and `osascript` commands and a temporary home folder.
- [`pnpm test:design`](../test/design.check.ts) covers the dialogs, the choice for each session, the request panel and projector privacy.
- [`pnpm test:sources`](../test/sources.check.ts) uses the real CLI and Keychain with fictional files, symlinks that lead outside a linked folder and a local server. It uses some of your Claude subscription and takes about a minute. Run it after a Claude Code update.
