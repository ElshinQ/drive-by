# Changelog

## 2.0.0 (30 December 2026)

Works in the desktop app again, and stays quiet.

**Update every open session.** Type `/reload-plugins` in each one. A session that still runs version 1 saves to the old list, and version 2 stops reading that list once it has saved its own.

### Fixed

- The desktop app logged almost nothing. Claude Code reports that app as "not interactive", so 1.3.2 took it for a script run.
- All projects and sessions shared one list. Each session now shows its own asks, then those left open earlier in the same project. Other projects are folded away.
- Logging and reminders go on after `/clear`.
- An ask that was still queued when the app quit stays open.
- Two sessions can write at the same time and neither loses a task.

### Changed

- The reminder is one line inside the same turn, once for each ask. It no longer starts a turn of its own.
- The pane opens only when you type `/drive-by`. Set `openAtStart` to have it open with each session.
- A plain question closes itself when it is answered. A request worded as a question is logged as an ask.
- In the terminal, a drive-by tool call is one row.
- The pane has a new compact layout. The pixel scene is drawn in the desktop app only.
- The agent can close only tasks of the project it works in, and is not told of a message that is still queued.

### Added

- `/drive-by done`, `drop`, `add`, `list` and `all`.
- The `openAtStart` option.

Tasks from version 1 are carried over and shown under other projects. The old copy is not changed.

## 1.3.2 (15 November 2026)

- A script run (`claude -p`) logs nothing and leaves the saved list alone.

## 1.3.1 (15 November 2026)

- Each task is raised once. Closing one no longer raises all the others again.

## 1.3.0 (15 November 2026)

- The list survives a restart of the app.

## 1.2.0 (15 November 2026)

- No reminder after a turn that ends on a question to you.

## 1.1.2 (14 November 2026)

- Changes for the plugin directory checks. The README says exactly what is sent to the agent.

## 1.1.0 (14 November 2026)

- First public version.
