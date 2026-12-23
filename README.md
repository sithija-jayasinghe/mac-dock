# mac-dock

[![Tests](https://github.com/sithija-jayasinghe/mac-dock/actions/workflows/test.yml/badge.svg)](https://github.com/sithija-jayasinghe/mac-dock/actions/workflows/test.yml)
[![Release](https://img.shields.io/github/v/release/sithija-jayasinghe/mac-dock)](https://github.com/sithija-jayasinghe/mac-dock/releases)
![Node 22+](https://img.shields.io/badge/node-22%2B-339933)
[![MIT license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**Turn your iPhone into a control dock for your Mac.**

mac-dock is a small Node.js server that runs on your Mac and serves a web app
you add to your iPhone home screen. Put the phone on a stand next to the Mac
and it becomes a second screen for your day: your plan, your apps, your Claude
Code sessions, your pull requests, and the Mac's own controls, one swipe apart.

<p align="center">
  <img src="docs/demo.gif" width="520" alt="A tour of mac-dock: adding a task to today's note, allowing a Claude Code request, pull requests, Mac volume, and night mode">
</p>
<p align="center">
  <img src="docs/portrait.png" width="440" alt="The Home, Claude, Dev and Mac screens in portrait">
</p>

*Recorded from the built-in demo (`npm run demo`), which runs on made-up data.*

## What it does

**Home.** The time, the Mac's battery and whether the Mac is reachable. An
"Up next" card and a Today card with a progress ring, read from your Obsidian
daily note; tap Today to see every task by heading. A tray of Mac apps that
open with one tap (the icon bounces like the Mac Dock), from an allowlist you
control. A **+** button adds a note or a task to today's note, and Ask Claude
opens [claude.ai](https://claude.ai).

**Claude.** Your Claude Code sessions: how much of your 5-hour and weekly
usage is left, which session is waiting on you, which are working, and what
finished recently. When you're away from the Mac, allow or deny a session's
permission request from the phone.

**Dev.** Your open pull requests and the ones waiting on your review, with CI
checks and review state, plus the dev servers running on the Mac.

**Mac.** Volume and mute, a microphone mute for calls, buttons that run your
Apple Shortcuts, a health card (CPU, memory, disk, battery, uptime), Keep
awake, Lock and Sleep. Sleep takes a second tap and warns you while Claude is
working.

**Everywhere.** Full screen in portrait or landscape (a StandBy-style layout
for a phone on its side), dark, with big tap targets, a background glow that
follows the time of day and a haptic tick on taps. From 21:00 to 07:00 night
mode turns the dock a dim red and keeps the screen on, for a phone on its
charger by the bed.

## How it works

```mermaid
flowchart LR
  phone["iPhone<br/>home-screen web app"] -- "HTTP on your Wi-Fi<br/>token cookie" --> server["Express server<br/>on the Mac"]
  server --> apps["open -a<br/>(allowlisted apps)"]
  server --> vault["Obsidian<br/>daily note"]
  server --> gh["gh CLI<br/>pull requests"]
  server --> claude["claude CLI<br/>sessions and usage"]
  server --> mac["osascript, pmset,<br/>caffeinate, shortcuts"]
  hooks["Claude Code hooks"] -- "events" --> server
  hooks -- "approval requests<br/>(this Mac only)" --> server
```

A few choices that shape the code:

- **No shell, ever.** Every Mac command runs through `execFile` or `spawn` with
  fixed arguments. The phone sends an app's id, a checked number or on/off,
  never a command or an app name.
- **One token, kept out of sight.** A random token in `.env` guards every
  `/api` call. The sign-in link sets an httpOnly, SameSite=Strict cookie and
  then removes the token from the address bar. The page shell, manifest and
  icons stay public, so iOS can install the app.
- **Testable without a Mac.** `createApp()` takes every function that touches
  the Mac (launching apps, reading the battery, running `claude`, `gh` or
  `osascript`) as an argument, so the tests run against fakes with Node's
  built-in test runner.
- **Fails safe.** Phone approvals only answer a request the phone can show in
  full, only while you're away from the Mac, and hand it back to the terminal
  on any error, timeout or touch of the keyboard. Quick capture only ever adds
  one line to today's note.
- **Background service.** A per-user LaunchAgent starts it at login and
  restarts it after a crash. macOS gives background services different
  permissions, so the Mac commands were checked from inside one.
- **Small.** Plain HTML, CSS and JavaScript modules with no framework and no
  build step, and one runtime dependency (Express).

## Requirements

- A Mac with [Node.js](https://nodejs.org) 22 or later
- An iPhone on the same Wi-Fi network
- Optional: an [Obsidian](https://obsidian.md) vault with daily notes named
  `YYYY-MM-DD.md`
- Optional: the [GitHub CLI](https://cli.github.com) (`gh`), signed in with
  `gh auth login`, for the Dev screen
- Optional: [Claude Code](https://claude.com/claude-code), for the Claude screen

## Quick start

```bash
git clone https://github.com/sithija-jayasinghe/mac-dock.git
cd mac-dock
npm install
npm start
```

To look around first, run `npm run demo` instead and open the link it prints. It
shows every screen with made-up data, and nothing in it reads or controls your
Mac.

The first start creates a random access token and saves it to `.env`. The
terminal then prints the links to open on your iPhone.

## Set it up on your iPhone

1. Run `npm run link` on the Mac. It prints a sign-in link such as
   `http://your-mac.local:4321/?token=...`.
2. Open that link in Safari on the iPhone. It signs you in and removes the
   token from the address bar.
3. Tap Share, then **Add to Home Screen**.
4. Open **Mac Dock** from the home screen. If it asks for a token, paste the
   token that `npm run link` printed. You only need to do this once.

Use the Mac's `.local` name rather than its IP address: it keeps working when
your router gives the Mac a new IP address.

## Keep it running

To run mac-dock in the background, start it when you log in and restart it if
it crashes:

```bash
npm run service:install
```

This installs a per-user LaunchAgent. It works whenever the Mac is awake.

| Command | What it does |
| --- | --- |
| `npm run service:install` | Install and start the background service |
| `npm run service:status` | Show whether it is running and the iPhone address |
| `npm run service:restart` | Restart it, for example after editing `apps.json` |
| `npm run service:logs` | Show the last lines of the log |
| `npm run service:uninstall` | Stop it and remove it |

The token is never written to the service log. Use `npm run link` to see it.

## Choose your apps

Edit `apps.json`. Each entry has:

- `id`: a short name in lowercase letters, digits or dashes
- `label`: the name shown under the icon
- `app`: the application name as macOS knows it

```json
[
  { "id": "safari", "label": "Safari", "app": "Safari" },
  { "id": "chrome", "label": "Chrome", "app": "Google Chrome" }
]
```

Icons come from the apps themselves. Restart the server after editing.

## Your daily note

mac-dock reads today's note, `<VAULT_PATH>/<DAILY_FOLDER>/YYYY-MM-DD.md`, using
the Mac's local date. The only change it ever makes is quick capture, below.

- Tasks (`- [ ]` and `- [x]`) are grouped under their headings.
- A time at the start of a line puts it on a timeline, for example
  `- 09:30 Standup`, `- [ ] 14:00-15:30 Design review` or `- 7:15pm Gym`.
- The Up next card shows what is happening now, the next timed item, or the
  next open task.

### Quick capture

Tap **+** next to Ask Claude, type (or dictate) a line and tap **Add**. Choose
**Note** to add `- your text` or **Task** to add `- [ ] your text`; it
remembers your choice. The line goes at the end of the first section whose
heading starts with `📝 Log` (set `CAPTURE_HEADING` to use another), and tasks
show on the Today card straight away.

- It only adds one new line. Nothing already in the note changes.
- If today's note doesn't exist yet, it's made from your daily template
  (`DAILY_TEMPLATE`, inside the vault), with `{{date}}`, `{{date:FORMAT}}`,
  `{{time}}` and `{{title}}` filled in. Without a template, it starts a plain
  note.
- A line is at most 500 characters; line breaks become spaces.
- If Obsidian saves the note at the same moment, mac-dock reads it again and
  adds the line to the newest version.

## The Dev screen

The Dev screen asks GitHub through the `gh` command on your Mac, so it uses the
account you signed in with there and needs no extra token. It shows open pull
requests you wrote and open pull requests where your review is requested,
across all your repositories. It refreshes every 30 seconds while the Dev
screen is showing, and the server asks GitHub at most once every 30 seconds.

If `gh` is installed somewhere other than Homebrew's usual folders, set
`GH_PATH` in `.env` to its full path.

## The Claude screen

The session list comes from `claude agents --json` and usage from Claude
Code's `/usage` command, which is answered on the Mac without using any
tokens. Usage is checked at most once every three minutes.

To see approvals and finished tasks, add mac-dock's hooks to Claude Code once:

```sh
npm run agent:install
```

This backs up `~/.claude/settings.json`, then adds small background hooks that
note when a session asks for approval, when a tool runs and when a task
finishes. They don't change how Claude Code asks for permission. Your other
hooks stay as they are, and running it again changes nothing. The hooks write to
`.cache/agent/events.jsonl` and keep only the event name, session id, project
folder name and tool name, never your prompts, tool inputs or Claude's
messages. `npm run agent:uninstall` removes them all again. After updating
mac-dock, run the install again to add new hooks.

### Approving from the phone

This part is optional. To answer Claude's permission requests from the phone,
install the hooks with:

```sh
npm run agent:install -- --approvals
```

Running `npm run agent:install` without the flag turns it off again.

When a session asks for permission and you haven't touched the Mac's keyboard
or mouse for 30 seconds, the request waits for the phone instead of the
terminal. Its "Needs you" row shows what it wants to run (the command, file,
address or search) with **Deny** and **Allow**. Allow needs a second tap.

- Allow and Deny answer that one request, as it is. The phone can't change the
  request, choose "always allow" or add permission rules.
- If you don't answer within 5 minutes, or you touch the Mac, the request goes
  back to the terminal and Claude Code asks there as usual.
- While you're using the Mac, the hook answers at once and the terminal asks as
  usual. If you're watching Claude work without touching the Mac, the terminal
  prompt may only appear after the phone, a touch of the keyboard or mouse, or
  5 minutes.
- Only requests the phone can show in full are sent to it: commands up to
  1,000 characters, file paths, web addresses and searches. Edits show the
  file's path, not the change itself. Other tools (such as MCP tools) stay in
  the terminal.
- If mac-dock isn't running, the hook does nothing.
- Questions (`AskUserQuestion`) and plan approvals stay in the terminal; the
  phone shows them without buttons.
- The command or file path is kept in mac-dock's memory only while it waits,
  never on disk or in the log.

If `claude` is installed somewhere other than `~/.local/bin`, set
`CLAUDE_PATH` in `.env` to its full path.

## The Mac screen

- **Volume** moves in the same steps as the Mac's volume keys.
- **Microphone** mutes the Mac's microphone by turning its input volume to 0,
  and unmuting puts the level back. The tile turns red while muted.
- **Health** shows CPU and memory in use, free disk space, the battery level
  and its maximum capacity, and how long the Mac has been up. Bars turn amber, then red, when
  CPU, memory or disk run high or the battery runs low. It refreshes every 10
  seconds while the screen is showing.
- **Keep awake** stops the Mac from sleeping when idle, for up to two hours or
  until you turn it off. The screen can still turn off. It stops if mac-dock
  stops.
- **Lock** turns the display off. It shows as Lock when your Mac asks for the
  password as soon as the display sleeps (System Settings > Lock Screen), and
  as Display off when it doesn't.
- **Sleep** puts the Mac to sleep after a second tap. The phone loses the
  connection until the Mac wakes up.

### Shortcuts

Buttons that run shortcuts from the Shortcuts app on your Mac, so one tap can
turn on a Focus, switch dark mode or start your own routine. List them in
`shortcuts.json`:

```json
[
  { "id": "dark-mode", "label": "Dark mode", "shortcut": "Dark Mode" },
  { "id": "focus", "label": "Do Not Disturb", "shortcut": "Do Not Disturb" }
]
```

- `id`: lowercase letters, digits and dashes. The phone sends only this.
- `label`: the button text.
- `shortcut`: the shortcut's exact name in the Shortcuts app.

To make the two above in the Shortcuts app on the Mac: a shortcut named
**Dark Mode** with the action *Set Appearance* (Toggle Light/Dark), and one
named **Do Not Disturb** with the action *Set Focus* (Toggle Do Not Disturb).

A button for a shortcut that doesn't exist yet shows dimmed. Restart mac-dock
after changing `shortcuts.json` (`npm run service:restart`). Shortcuts that
ask a question or wait for input on the Mac don't work from the phone; they
stop after 30 seconds.

Media controls (play, pause, next) aren't included: they would need macOS
Accessibility permission for the background service.

## Night mode

Between 21:00 and 07:00 a deep red tint covers every screen, and the phone's
screen stays on. Tap the moon button in the status bar to switch it on or off
now; your choice holds until the next 21:00 or 07:00, then the schedule takes
over again. The choice is kept on the phone.

The Screen Wake Lock API needs HTTPS, which mac-dock doesn't use on your
network, so on the iPhone the screen is kept on by a tiny silent video that
plays on a loop while night mode is on. In Low Power Mode it waits for your
next tap to start. If the phone still locks, set *Settings → Display &
Brightness → Auto-Lock* to Never while it's on the charger.

## Configuration

Settings live in `.env`. See `.env.example` for all of them.

| Variable | Default | Meaning |
| --- | --- | --- |
| `ACCESS_TOKEN` | generated on first start | The token the iPhone signs in with |
| `PORT` | `4321` | Port to listen on |
| `HOST` | `0.0.0.0` | Address to listen on (all interfaces, so the iPhone can reach it) |
| `VAULT_PATH` | `~/Documents/Brain` | Your Obsidian vault |
| `DAILY_FOLDER` | `01 Daily` | Folder inside the vault with the daily notes |
| `APPS_FILE` | `apps.json` | The app allowlist |
| `SHORTCUTS_FILE` | `shortcuts.json` | The shortcuts the Mac screen can run |
| `GH_PATH` | Homebrew's `gh` | Full path to the GitHub CLI, if it is somewhere else |
| `CLAUDE_PATH` | `~/.local/bin/claude` | Full path to Claude Code, if it is somewhere else |

To change the token, set a new `ACCESS_TOKEN` in `.env`, restart, and sign in
again on the iPhone.

## Security

mac-dock is meant for your own home network.

- Every `/api` request needs the access token, sent as an httpOnly cookie or a
  bearer header. Without it the server answers 401. The page itself, the
  manifest and the icons are public.
- The iPhone sends only an app's `id`. The server looks it up in `apps.json`
  and runs `open -a <app>` without a shell, so it cannot run anything else.
- The daily note is only read, except that quick capture adds one line to
  today's note (or makes today's note). The phone sends only the text and
  whether it's a task; the file name comes from the Mac's date. The Dev screen
  only reads from GitHub.
- The Mac screen runs a fixed set of commands (`osascript` for volume and the
  microphone, `pmset`, `caffeinate`, `memory_pressure`, `system_profiler`, and
  `shortcuts run` for names listed in `shortcuts.json`). The phone sends only which control and a checked
  number or on/off, never a command.
- The Claude screen can only allow or deny one waiting permission request, as
  it is, and only while you're away from the Mac. Only the hook on the Mac
  itself can put a request up for approval (requests from other devices are
  refused), and the hook never allows anything on its own: without an answer
  from the phone, the terminal asks. Anyone with your token can approve, so
  keep the token private. A Claude session already allowed to run any command
  could read `.env` and approve itself, so don't rely on approvals to contain
  a session you've given free rein.
- Traffic is plain HTTP on your local network. Don't expose the port to the
  internet.

## Development

```bash
npm run dev   # restarts when files change
npm test      # runs the tests (node:test)
```

GitHub Actions runs the tests on macOS for every push to `main` and every
pull request.

Stop the background service first (`npm run service:uninstall`), or set a
different `PORT`, since both use the same port.

The server is Express with plain HTML, CSS and JavaScript in `public/`. There
is no framework and no build step.

```
server/   Express app, routes and helpers
public/   The web app (HTML, CSS, JS, icons, manifest)
scripts/  npm run link, the demo, the background service and the Claude Code hooks
docs/     The images in this README
test/     Tests and synthetic fixtures
.github/  The test workflow
```

## License

[MIT](LICENSE)
