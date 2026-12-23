# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.11.1] - 2026-12-23

### Fixed
- Repeated taps on an answered permission request could allow the next one. An
  answered request now leaves the screen at once, and Allow on a new request
  only works after a second without taps.

## [1.11.0] - 2026-12-23

### Changed
- Phone approvals are opt-in. `npm run agent:install` now only fills the Claude
  screen and leaves Claude Code's permission prompts as they are. Add Allow and
  Deny on the phone with `npm run agent:install -- --approvals`.
- If you already use phone approvals, include `-- --approvals` when you run the
  install again; without it they are turned off.

## [1.10.1] - 2026-12-22

### Fixed
- The Dev screen fits in landscape without scrolling: running servers sit beside
  the title, and each pull request takes two lines. A long list scrolls inside
  its own card.
- A sideways swipe that starts on a list now changes screens.

## [1.10.0] - 2026-12-22

### Added
- Demo mode: `npm run demo` shows every screen with made-up data. Nothing in it
  reads or controls the Mac, and only the computer it runs on can open it.
- A demo recording and screenshots in the README, a "How it works" section,
  and tests on GitHub Actions for every push and pull request.

## [1.9.0] - 2026-12-09

### Added
- Quick capture: a + button next to Ask Claude adds a note (`- text`) or a
  task (`- [ ] text`) to the end of the Log section of today's daily note.
  Nothing already in the note changes. A missing note is made from your daily
  template.
- `CAPTURE_HEADING` and `DAILY_TEMPLATE` settings.

## [1.8.0] - 2026-12-06

### Added
- Approve Claude Code from the phone: when you've been away from the Mac for
  30 seconds, a session's permission request shows on the Claude screen with
  what it wants to run and Deny / Allow buttons (Allow takes two taps). It
  answers that one request as it is; unanswered after 5 minutes, or when you
  touch the Mac, it goes back to the terminal.
- `npm run agent:install` adds the approve hook next to the existing ones.

### Changed
- The Claude screen is no longer show-only; see the Security section of the
  README for what the phone can and can't do.

## [1.7.0] - 2026-12-06

### Added
- Night mode: from 21:00 to 07:00 a dim red tint covers every screen and
  the phone's screen stays on, for a phone on its charger by the bed.
- Moon button in the status bar that turns night mode on or off until the
  next 21:00 or 07:00.

## [1.6.0] - 2026-12-04

### Added
- Health card on the Mac screen: CPU, memory, startup disk and battery as
  small bars, with battery cycles and condition, and how long the Mac has
  been up. A part the Mac can't read is left out.
- `GET /api/mac/health` for the same readings.

### Changed
- The Mac screen fits the phone without scrolling: parts stretch or shrink
  to the space there is, and short screens get compact power tiles.
- The shortcuts card hugs its buttons and says when its shortcuts aren't set
  up on the Mac yet.

## [1.5.0] - 2026-12-04

### Added
- Microphone tile on the Mac screen: one tap mutes the Mac's microphone
  (input volume to 0) and turns red; another tap puts the level back.
- Shortcuts card on the Mac screen: buttons that run Apple Shortcuts listed
  by id in `shortcuts.json`, such as Dark mode and Do Not Disturb. Shortcuts
  that don't exist on the Mac show dimmed and are never started.
- `SHORTCUTS_FILE` setting for a shortcuts list somewhere else.

### Changed
- The Mac screen's power tiles are a 2×2 grid: Microphone, Keep awake, Lock
  and Sleep.

### Fixed
- Commands that read from stdin (`claude`, `shortcuts`) now always run with it
  closed, so they can't wait forever.

## [1.4.0] - 2026-12-03

### Added
- Mac screen, the fourth screen: volume down, up and mute in the same steps
  as the Mac's volume keys; Keep awake (stops idle sleep for up to two
  hours, ends if mac-dock stops); Lock, which turns the display off and shows
  as Display off when the Mac doesn't ask for the password straight away;
  and Sleep, which needs a second tap and warns while Claude is working.

### Fixed
- "Needs you" on the Claude screen says "Has a question for you" when
  Claude asks a question, instead of naming its internal tool.

## [1.3.0] - 2026-11-30

### Added
- Claude screen, between Home and Dev: rings for how much of the 5-hour and
  weekly Claude usage is used, with time until each resets (amber at 80%,
  red at 95%); a "Needs you" card when a session waits for an approval;
  every open Claude Code session marked Working, Waiting on you or Idle,
  with a flag for turns running over 20 minutes; tasks finished in the last
  12 hours with how long they took; and an Open on Mac button that brings
  the Claude app forward. The screen fits the phone without scrolling.
- `npm run agent:install` and `agent:uninstall` add or remove mac-dock's
  background hooks in Claude Code's settings (with a backup first). The
  hooks keep only the event, session id, project folder and tool name.
- `CLAUDE_PATH` setting for Claude Code outside `~/.local/bin`.

### Changed
- The Dev screen is now the third screen.

## [1.2.0] - 2026-11-30

### Added
- Running section on the Dev screen: dev servers listening on a port, shown
  as pills with project, port and runtime, and hidden when nothing runs.
  Stop asks for a second tap. Only language runtimes (node, python, ruby,
  ...) are listed; system services, databases and mac-dock itself are not.

### Changed
- Pull requests refresh every 30 seconds instead of every minute.

## [1.1.0] - 2026-11-30

### Added
- Dev screen: swipe left from Home to see your open pull requests and the
  ones waiting on your review, with CI checks, review state and drafts. Tap
  one to open it on GitHub. It refreshes every minute while showing, and has
  a refresh button. Uses the GitHub CLI (`gh`) signed in on the Mac.
- Home and Dev are full screens that swipe sideways, with dots at the bottom.
- `GH_PATH` setting for a GitHub CLI outside Homebrew's usual folders.

## [1.0.0] - 2026-11-30

First stable release: every v1 feature is done and tested on an iPhone. App
launcher, today's schedule, status bar, Ask Claude, home-screen app, token
auth and the background service.

### Added
- README with setup, adding the app to the iPhone home screen, the background
  service, choosing apps, the daily note format, configuration and security.

## [0.10.0] - 2026-11-29

### Added
- A light haptic tick when tapping an app, a page dot, Today, a task,
  closing the sheet or Ask Claude. On iPhone this needs iOS 18 or later
  with System Haptics on; other browsers use the vibration API.

## [0.9.0] - 2026-11-29

### Added
- The app tray swipes between pages like the home screen, with page dots
  you can also tap. Landscape shows 8 apps per page with bigger icons;
  portrait keeps 12.

### Changed
- Opening an app bounces its icon like the Mac Dock, then shows a glowing
  dot under it; a failed launch shakes the icon. This replaces the square
  spinner overlay.

## [0.8.0] - 2026-11-29

### Changed
- Redesigned the dock: glass cards, a large rounded clock and a background glow
  that follows the time of day.
- The home screen shows an Up next card and a Today card with a progress ring;
  the full task list opens in a sheet.
- Apps sit in a frosted tray with Ask Claude as a pill below it.
- Landscape (StandBy) uses two equal columns that share top and bottom edges.
- Schedule headings no longer show emoji.

### Added
- App tiles show launching, launched and failed states.

## [0.7.0] - 2026-11-29

### Added
- Background service: `npm run service:install` starts mac-dock at login with
  no terminal open and restarts it if it crashes (a per-user LaunchAgent).
  Also `service:uninstall`, `service:status`, `service:restart` and `service:logs`.
- Stable iPhone address using the Mac's `.local` name, which keeps working when
  the router gives the Mac a new IP address.
- `npm run link` prints the sign-in links and token.

### Changed
- The access token is printed only in an interactive terminal, never into the
  background service's log file.

## [0.6.0] - 2026-11-29

### Added
- Installable web app: manifest, home-screen icons and Apple full-screen tags,
  so Add to Home Screen opens it without Safari's bars.
- StandBy-style landscape layout: a large clock and the schedule on the left,
  apps and Ask Claude on the right.

### Changed
- Heading emoji get consistent spacing, and long-press previews and page
  bounce are turned off so it feels like a native app.

### Fixed
- Static files are revalidated on every load, so the home-screen app no longer
  risks running stale code after an update.

## [0.5.0] - 2026-11-29

### Added
- Ask Claude button under the apps. It opens https://claude.ai, which iOS
  hands to the Claude app when it is installed.

## [0.4.0] - 2026-11-28

### Added
- Status bar: a large clock and date, the Mac's battery level (charging and low
  states, time remaining), and an online indicator that turns red when the Mac
  stops answering.
- `GET /api/status` with the server time and battery, read from `pmset -g batt`.

## [0.3.0] - 2026-11-28

### Added
- Today's schedule, read-only, from the Obsidian daily note at
  `<VAULT_PATH>/<DAILY_FOLDER>/YYYY-MM-DD.md` (the Mac's local date).
  Tasks are grouped by heading, and lines starting with a time
  (`09:30`, `9:30am`, `14:00-15:30`) form a sorted timeline.
- `DAILY_FOLDER` setting (default `01 Daily`).

## [0.2.0] - 2026-11-28

### Added
- App launcher: a grid of the apps in `apps.json`. Tap a tile to open the app on the Mac.
  The server only opens allowlisted apps, by id, with `open -a` through `execFile` (no shell).
- Real Mac app icons on the tiles, converted from each app's `.icns` and cached in `.cache/icons`.

### Fixed
- The server now exits with a clear message when its port is already in use,
  instead of printing its URLs and quitting silently.

## [0.1.0] - 2026-11-28

### Added
- Express server bound to the local network that prints its LAN URL on startup.
- Access token auth: a random token is generated into `.env` on first start.
  Every `/api/*` request needs it as an httpOnly cookie or bearer header.
- Sign-in by link (`?token=...` sets the cookie and strips the token from the URL)
  or by pasting the token on the sign-in screen.

[Unreleased]: https://github.com/sithija-jayasinghe/mac-dock/compare/v1.5.0...HEAD
[1.5.0]: https://github.com/sithija-jayasinghe/mac-dock/compare/v1.4.0...v1.5.0
[1.4.0]: https://github.com/sithija-jayasinghe/mac-dock/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/sithija-jayasinghe/mac-dock/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/sithija-jayasinghe/mac-dock/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/sithija-jayasinghe/mac-dock/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/sithija-jayasinghe/mac-dock/compare/v0.10.0...v1.0.0
[0.10.0]: https://github.com/sithija-jayasinghe/mac-dock/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/sithija-jayasinghe/mac-dock/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/sithija-jayasinghe/mac-dock/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/sithija-jayasinghe/mac-dock/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/sithija-jayasinghe/mac-dock/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/sithija-jayasinghe/mac-dock/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/sithija-jayasinghe/mac-dock/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/sithija-jayasinghe/mac-dock/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/sithija-jayasinghe/mac-dock/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/sithija-jayasinghe/mac-dock/releases/tag/v0.1.0
