# Mobber is the design room's whiteboard

**Walk in halfway through a session. Look at the projector. Can you join the discussion without asking someone to catch you up?**

You should be able to tell what we're designing, what the current proposal looks like, what we've agreed, what's unresolved and which question the room is working on right now. You should also know whether you're being recorded.

That's the test for Mobber. The goal is to help engineers make better decisions together while they can still change the design.

## A moment in the room

The team has been discussing account lifecycle events for 47 minutes. On the wall you see something like this.

```text
 Account lifecycle architecture                     Recording   00:47:12
 Exploring the architecture                          Last checkpoint 6m ago
 ──────────────────────────────────────────────────────────────────────────
 Current proposal   v3                       │ Agreed decisions
                                             │ ✓ Publish lifecycle events
              Account service                │ ✓ At-least-once delivery
                     │                       │
               AccountUpdated                │ Open questions
                     ▼                       │ • How long can we replay?
                 Event bus                   │ • Who owns schema changes?
                 ╱       ╲                   │
             Billing     CRM                 │ Risks
                                             │ ! Duplicate notifications
 ──────────────────────────────────────────────────────────────────────────
 Discussing now
 How does Billing recover after three days offline?
```

An engineer points to Billing and asks what happens when its last offset is older than the retained events. Another suggests a snapshot. The facilitator asks for a sequence diagram. The room traces the handover from snapshot to stream, spots a race and changes the proposal. Someone records why the team ruled out one alternative. The question on the wall changes. The facilitator has been able to take part throughout.

The layout can change. Preserve that experience.

## Design for two audiences

**The room comes first.** One shared, read-only surface gives everyone a common reference. Spend the space on the design itself. Make the current question legible from the back row. Give one diagram, alternative or example the floor when the team needs to inspect it, then return to the board with the discussion intact.

**The operator is an engineer in the conversation.** One laptop controls the session. Capture should need little supervision. Corrections, incoming suggestions, drafts and prompts belong on the laptop until the operator chooses to share. Make it obvious what's on the wall and how to clear it. The room should have something useful to look at while the operator is busy.

## The rhythm of a session

Move freely between these activities. Teams revisit the problem, change their minds and abandon experiments.

1. **Prepare.** Bring an objective, constraints and any existing design. Start with a question the team can answer together.
2. **Discuss.** With consent, capture speech locally in the background. Keep attribution and timestamps for when someone needs to check a detail. People can also type notes or work without a microphone.
3. **Checkpoint.** At a natural pause, ask what changed. Review the interpretation together. Correct misunderstandings, capture new constraints and surface contradictions. A checkpoint can be useful even if nobody wants engineering advice.
4. **Explore.** Invite AI in when the room has a question. Draw a flow, compare approaches, challenge a failure case or test a small example. Let the team ask follow-ups without restating the design. Exploring an idea makes no commitment to it.
5. **Decide.** A person records what the team agreed, why, what else it considered and the consequences. Keep uncertainty and dissent visible. A later decision can supersede an earlier one.
6. **Consolidate.** Leave with a design someone can implement, the reasoning behind it, useful diagrams or examples, and outstanding questions with owners. A team should be able to pick up where it left off.

## What to preserve as we build

- **Speech is evidence.** Keep the underlying transcript available for corrections and citations. A confident interpretation can still be wrong.
- **The living design is the team's current understanding.** The board, diagrams and written document should tell the same story. Review changes, keep versions and make mistakes reversible.
- **Agreement requires a human.** Showing a proposal, applying an edit or generating an ADR never implies approval. Keep alternatives distinct from agreed decisions.
- **AI waits for an invitation.** No scheduled interruptions. A checkpoint and an engineering question are independent actions. Use the current design, decisions and relevant discussion so the operator can make a short request.
- **The team controls disclosure.** Recording, sending context to an AI service and sharing with the room are separate choices. The whiteboard should still work without AI.

## How we judge a change

Rehearse with a fictional engineering problem before polishing another control. Ask a late arrival to describe the proposal and the open question. Ask the operator to challenge an idea, correct a misunderstanding and resume the discussion. Check what someone could mistake for a decision and what the projector might reveal by accident.

If the operator has to narrate the UI or stop contributing to keep it up to date, simplify the interaction. Success is a better engineering conversation and a design the team can explain.

This is the product direction. The [README](README.md) describes what works today. [Conversation branching](conversation-branching.md) explores one way to compare alternatives in future.
