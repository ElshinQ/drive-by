# Drive-by

![Drive-by](.claude-plugin/icon.png)

Never lose an ask in a long Claude Code session.

Drive-by logs what you ask for as a list. The agent closes an ask only with proof, or drops it with a reason. It stays out of your way: a status line, a pane when you open it, and one reminder to the agent for each open ask.

![The drive-by pane in a terminal](docs/pane.png)

## Why it exists

In a long session you talk to the agent while it works. You give feedback, then a comment, then you notice something else. Hours later, some of those asks are lost: compacted out of the context, misread, or never done. Nothing tells you which.

The agent's own task list does not fix this. That list is the agent's plan. Drive-by is a list of *your* asks, captured by a hook, so it does not depend on the agent to notice them.

## What it does

| Part | What happens |
|---|---|
| Capture | Each message you type becomes a task (`D-1`, `D-2`, ...), also one you type while the agent works. Slash commands, app notices and short replies ("ok", "thanks", "B") are skipped. A pasted block is stored as `[pasted text]`; beside only a few words its first 200 characters are kept, and a message that is all paste is kept as it is. A queued message that you pull back is dropped when you send it again, or with your next message after that turn. |
| Plain questions | "Where are the logs?" closes itself when the turn that read it ends with an answer. If the answer itself ends with a question to you, it closes with the turn after your reply. If you interrupt the answer, it stays open as an ask. A request worded as a question ("Can you fix it?", "Why is it still red?") is logged as an ask. Where the wording does not show it, the note asks the agent to log the work. |
| Closing | The agent closes a task with proof (a file and line, a commit, a test run) or drops it with a reason. In the terminal that is one row: `■ D-3 done · tests pass, src/app.ts:41`. |
| Reminder | If a turn ends with an open ask, the agent is told once, inside the same turn. The same ask is not raised again unless the conversation is compacted. There is no reminder while the agent waits for your answer or for a sub-agent. |
| Status line | `2 open asks`. Nothing when all is clear. |
| Pane | `/drive-by` opens it: open asks with Done and Drop, closed asks with their proof, what was left open earlier in this project, and other projects folded away. The desktop app also draws a small pixel car that parks when all is clear. It stops for reduced motion. |

It works in the terminal and in the desktop app. In a script run (`claude -p`) nobody is there to ask, so it adds no tools, no notes and no tasks.

## Commands

| Type | To |
|---|---|
| `/drive-by` | Open the pane |
| `/drive-by list` | Print this session's open asks, and those left open earlier in this project |
| `/drive-by all` | Print the open asks of every project |
| `/drive-by done D-3` | Close a task yourself (`D-3, D-4` for several) |
| `/drive-by drop D-3` | Drop a task |
| `/drive-by add <text>` | Log an ask without sending it to the agent |

You can use them while the agent works. The answers are shown to you only, not to the agent.

## Install

At the prompt of a terminal session:

```
/plugin install drive-by --marketplace ElshinQ/drive-by
```

From a shell:

```bash
claude plugin install drive-by --marketplace ElshinQ/drive-by
```

In the desktop app: click + next to the prompt box, then Plugins, Add marketplace with `ElshinQ/drive-by`, then Add plugin.

Choose the user scope to have it in every session. A session that is already running picks it up with `/reload-plugins`.

## Update

From a shell:

```bash
claude plugin update drive-by@drive-by
```

Then type `/reload-plugins` in each open session, or start a new one. [CHANGELOG.md](CHANGELOG.md) says what changed.

**From version 1.** Reload every open session. One that still runs version 1 saves to the old list, and version 2 stops reading that list once it has saved its own. Your old open asks are under `/drive-by all`.

## Options

| Option | Default | Effect |
|---|---|---|
| `remindAtTurnEnd` | `true` | Tell the agent once about each ask that is still open when a turn ends. |
| `skipShortReplies` | `true` | Do not log short replies ("ok", "thanks", "go ahead", "lgtm"). |
| `openAtStart` | `false` | Open the pane at the start of each session. |

Set them in `/config`, or in `settings.json` under `pluginConfigs["drive-by"].options`.

## Exactly what it sends to the agent

**A hidden note on an ask.** Your text is not changed. The first ask in a conversation carries the full note, and so does the first one after a compaction:

> [drive-by] Logged as D-*n*. When all of it is done, call mcp__drive-by__close once with proof, before your final reply. If a part must wait, split it with mcp__drive-by__add (from: "D-*n*"). If it needs no work, call mcp__drive-by__drop with a reason. This is bookkeeping: do not mention it in your reply.

Every later ask carries the short one:

> [drive-by] Logged as D-*n*. Close or drop it the same way.

A plain question carries this one:

> [drive-by] Logged as D-*n*, a plain question. Just answer it: it closes by itself, with no tool call. Only if it asks for work, log that work with mcp__drive-by__add (from: "D-*n*"). Do not mention this in your reply.

**The reminder.** It lists each ask that is still open, cut to 80 characters, and continues the same turn. Claude Code shows it as "Stop hook says":

> [drive-by] Still open: D-*n* "your words" - close with proof, drop with a reason, or say in one line what it waits for. Do not repeat your last reply.

Turn it off with `remindAtTurnEnd: false`.

**The tools.** It answers its own four: `mcp__drive-by__list`, `mcp__drive-by__add`, `mcp__drive-by__close` and `mcp__drive-by__drop`. The agent can close only tasks of the project it works in. It also watches one tool of the desktop app, `mcp__ccd_turn__wrap_up`, only to see whether the turn ends on a question to you. It never blocks or changes another tool.

**The cost.** The notes above, one extra tool call for most asks, and one short continuation of a turn that leaves an ask open.

## Where the list is kept

- One list on your machine, in Claude Code's plugin store. It holds your words (each task cut to 600 characters), the project folder and the session id. All your sessions share it and number their tasks in one row, and two sessions can write at the same time.
- Each session shows its own asks. Asks left open earlier in the same project are listed below them. The agent is reminded only about this session's asks.
- Open tasks are kept until you close them. Closed tasks are kept up to the newest 500.
- The plugin makes no network calls. The agent reads your tasks through the notes, the reminder and its tools, as part of the conversation.

**A list from version 1.** It is carried over whole and shown under other projects, because version 1 did not store where a task came from. The old copy is not changed.

## Limits

- It is built on Claude Code's function-hooks plugin API, which is in early access. A Claude Code release can change that API. Version 2.0.0 was tested on Claude Code 2.1.354. [Open an issue](https://github.com/ElshinQ/drive-by/issues) if it breaks.
- One message is one task. The agent splits it only when its parts finish at different times.
- Plain questions and short replies are recognised in English. In other languages they are logged as asks, and the agent drops them.
- If a new message has a line that starts with the exact text of one still queued, the queued one shows as dropped until the agent reads it. Then it opens again.

## Develop

```bash
claude plugin validate .
claude plugin test .
```

| File | Holds |
|---|---|
| `hooks/register.tsx` | The hooks: what is captured, when the agent is told, the tools and the command |
| `hooks/tasks.ts` | The list and the store |
| `hooks/text.ts` | Reading a message, and every word the mod says |
| `hooks/draw.tsx`, `hooks/scene.ts` | The pane, the tool rows and the pixel scene |
| `types/index.d.ts` | What a task holds, and the state the mod keeps |
| `tests/` | The tests, and `world.ts`, the fake session they run in |

## Licence

MIT. See [LICENSE](LICENSE).

Made by Noor Elshin.
