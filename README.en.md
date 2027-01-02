# Tonari — you work, it works; you wait, you play

> 简体中文：[README.md](README.md) · 日本語：[README.ja.md](README.ja.md)

**Ten AI girls, each wired to their own API, living in an anime card deck — plus a real agent that touches files. While it writes your code, go play a card game or beat a classmate at LAN Gomoku.**

> 🎞 **GIF ahead** (13s: deck → steer mid-task → game). GitHub image loading can be slow: if you see blank space here, it is still downloading in the background — give it 1–2 minutes and it will appear.

![Tonari demo: deck → steer mid-task → game](docs/screenshots/demo.gif)

![Tonari deck](docs/screenshots/en-deck.png)
![Tonari workbench](docs/screenshots/en-workbench.png)
![Tonari party](docs/screenshots/en-party.png)

> GIF and screenshots come from a clean clone with the built-in original placeholder art (the original illustrations are not redistributable). Drop your own 3:4 PNGs into `assets/chars/` to replace them — no code changes.

## Why it is not "just another chat client"

| | Typical AI chat client | Tonari |
|---|---|---|
| Cast | One model, one list of chats | 10 character cards, each with its own API key and personality; pack 2–4 of them into a "card pack" to relay or cross-check each other |
| Work | Mostly talk | Multi-step agent: read/write workspace files, edit code, run shell / Node / Python, search the web, MCP connectors — every tool call shown as a card, approvals first |
| Mid-task | Wait it out, or stop everything | **Press Enter to steer**: the half-written reply is kept, your new instruction joins the same turn, and a fresh bubble continues with the adjusted plan (`Alt+Enter` queues instead) |
| While waiting | Stare at the spinner | Play: *City of a Thousand Cores* (28-day story), a card-battler deckbuilder, LAN Gomoku — or drop in your own HTML mini-game |
| Multiplayer | Barely exists | **LAN Party**: rooms with chat, file transfer, phone QR upload, Gomoku with auto-saved moves and no member cap |
| Extending | Small, or fork the source | **Plugin studio**: a few lines of JS add commands / hooks / panels / tools, live on save, run in an iframe sandbox with rollback on error |
| Data | Accounts and cloud | Local-first: keys, chats, saves stay on your PC (keys are stored in plaintext locally — don't use it on a shared machine) |

> Honest limits too: no original illustrations and no pet clips (copyright — original placeholders ship instead); game text is Chinese-only for now; only Windows was tested.

## Team packs · Hand-off by drag · LAN Party (27s)

> 🎞 **GIF ahead** (27s: team pack → drag-to-hand-off → LAN Party). Same as above — if it is blank, wait 1–3 minutes (it is a 4 MB file) and it will appear.

![Build a team pack → drag a card to hand off → LAN party](docs/screenshots/demo-team.gif)

- **Team packs**: draw 2–4 AIs from the deck into a pack (e.g. `DeepSeek × Claude × Qwen`) and name it; attach the whole crew to any conversation in one click.
- **Hand-off across AIs**: in the workbench, **drag a card from the pack strip onto a reply** — that AI immediately continues from the previous one's result (same thread, full context; drop on the input box to just switch speakers). Or turn on **Group chat** and one message is answered by the whole pack in turn.
- **LAN Party**: host a room on the same Wi-Fi, send classmates the address + password — chat, file sharing, phone QR upload, and a Gomoku table (moves auto-saved, no member cap).

> The UI in the GIF is Chinese; switch to English under Settings → General → Language. The GIF is a scripted demo: the joining classmate and the moves are performed by a script, and the invite address is a placeholder LAN IP.

> **🛟 Stuck? Ask the AI inside the workbench first.** Once an API is connected, the workbench AI is not just a chat persona — it can read workspace files, open settings, run checks, edit code and inspect errors, so it solves most day-to-day problems itself (try: "my API returns 401, check my settings"). If the app will not start or no API is connected yet, open an Issue on GitHub (never paste your API key).
>
> **🆕 First time here / need an API key?** Read **[API_GUIDE.en.md](API_GUIDE.en.md)** (English, step by step): download & install → how to get a key for OpenRouter, DeepSeek, Google Gemini, OpenAI, Anthropic Claude, xAI Grok, Ollama (local) or any OpenAI-compatible endpoint → common error table. (Chinese-provider walkthroughs — SiliconFlow, Qwen, GLM, Kimi, Doubao — are in [API_GUIDE.md](API_GUIDE.md), Chinese.)
>
> **📥 Download:** grab `Tonari-Setup-0.35.0.exe` / `Tonari-Portable-0.35.0.exe` from this repository's **Releases** page. Git only holds source; installers are built by GitHub Actions.
>
> **⚖️ Licence boundary:** code and original content are MIT (© 2026 Tonari contributors). Neither this repository nor the official installers ship the card illustrations or pet animation clips — those slots show original placeholders, and you can drop in your own assets (see `THIRD_PARTY_NOTICES.md`).

## Highlights

- **Workbench (Agent)**: connect each character to its own API (OpenAI-compatible: DeepSeek / OpenAI / Grok / Qwen / GLM / Kimi / OpenRouter / Ollama; Anthropic Claude; Google Gemini). The agent reads and writes workspace files, edits code, runs shell / Node / Python, browses the web, keeps todos, and shows every tool call as a card. Before sensitive actions it asks: Deny · Allow once · Allow all in this chat · Always allow this tool · Full access.
- **Steer mid-task (0.34)**: while the AI is thinking, streaming or running tools, press **Enter** to interject right away — the streaming reply is cut and kept, your message joins the current turn, and a new bubble continues with the adjusted plan. **Alt+Enter** queues for after the turn instead. Plugins get `ctx.workbench.steer(text)`.
- **Side preview & workspace**: web pages written by the AI run in an inline side panel; files live in a virtual workspace or a real local folder through the built-in bridge.
- **Party (LAN only)**: host a password-protected room on one PC, friends on the same Wi-Fi join by address (UDP discovery included). Chat, swap files, view images / text / audio / video / PDF in place, drag room files straight into the AI input, and play LAN games (built-in Gomoku; moves are auto-saved to the host and local storage, and a room has no cap on concurrent members). The host can show a **phone QR code**: scan it to upload photos or files from a phone without installing anything.
- **Deck & story games**: collect character cards with 2.5D motion, card packs for multi-AI relay work, and a story city with mystery cases and a ledger game. (Game text is Chinese for now.)
- **Games workshop**: swap any built-in game slot for your own single-file HTML mini-game, share it locally as `.wbgame` or a share code, or write a multiplayer game with `window.WBParty`.
- **MCP connectors, plugin sandbox (iframe), file snapshots & rollback, scheduler, multi-profile, long-term memory.**
- **0.35 hardening**: sandboxed path checks against symlink escapes, CRLF-safe `edit_file`, no silent fallback to the virtual workspace on bridge timeouts, stricter read-only command list, storage-write failure warnings, and a small `node --test` suite in `tests/`.

## Download & run

- **Installer / Portable**: download from the **Releases** page (v0.35.0: `Tonari-Setup-0.35.0.exe` for install, `Tonari-Portable-0.35.0.exe` to run without installing). A `SHA256SUMS.txt` is attached too.
- **Web build**: open `index.html` in Edge / Chrome (no install; the local bridge, LAN hosting and desktop pet require the desktop app).
- **From source**: `cd desktop && npm ci && npm start` (Node 20+; the first run downloads Electron).
- **No API key yet?** Follow [API_GUIDE.en.md](API_GUIDE.en.md) — or install first, open the workbench, and ask the AI to walk you through it (once an API is connected).

> The Windows builds are **not code-signed**, so SmartScreen may warn you the first time. Choose "More info → Run anyway".

## First steps

1. Open **▸ Workbench** → **⚙ API settings** → choose the character → pick a provider preset → paste your key → **Save & connect**. Without a key it talks as an offline persona.
2. Switch the interface language any time: **⋯ → Language** or **Settings → General → Language** — 简体中文 / English / 日本語.
3. The agent can only touch the sandbox workspace until you connect a local folder: **🗂 Workspace** → pick a folder (or run the printed bridge command).
4. For LAN play: **👥 Party** → set a room name, nickname and password (≥ 4 chars) → share the shown address. Windows may ask to allow **Private networks** the first time.

## Languages (0.31)

- UI: 简体中文 · English · 日本語. Core surfaces are translated live: header & menus, workbench chrome, help dialog, settings navigation + General page, Party dock, file preview, games workshop, plus the agent's reply language.
- Still Chinese only for now: card stories, Qianhe City / mystery game content, detailed pages in Settings other than General, system-tray menu, the phone upload web page, and the changelog. Contributions are welcome.

## Privacy & honest limits

- Local-first: chats, keys, decks, saves live in this browser / on this computer (IndexedDB via a storage shim). Nothing is sent to the author.
- API keys are stored **in plaintext** in local storage / the app's user data folder; use separate OS accounts on shared machines and never share a profile export.
- LAN Party traffic is **plain HTTP + SSE inside your own LAN**; rooms exist only while the host app is open; files are staged on the host and cleared when the room closes.
- Tool safety checks (command blocklist, path checks) are **heuristics**, not an OS sandbox; plugin isolation is an iframe sandbox with CSP, not a process sandbox; snapshots are capped (40 copies / 80 MB). Review each tool call before approving it — especially after the AI has read untrusted web pages or files.
- Fully automated multi-device testing is limited: the desktop side was exercised on Windows 11; macOS / Linux builds are untested.

## Build from source

```bash
# web build: just serve the folder, e.g. npx serve .   (or double-click index.html)

cd desktop
npm ci
npm start                       # run the Electron app
npm run build:win               # build installer + portable into desktop/dist
# in mainland China you may need:
#   ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
#   ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/
```

Python bridge (optional): `python bridge/agent_bridge.py --root "D:\your-folder"` then connect from the app.

## Docs

| Document | What's inside |
|---|---|
| [API_GUIDE.en.md](API_GUIDE.en.md) | Beginner guide (English): install, API keys for international providers, error table |
| [API_GUIDE.md](API_GUIDE.md) | Beginner guide (Chinese, includes Chinese providers) |
| [CHANGELOG.md](CHANGELOG.md) | Version history |
| [RELEASE_NOTES_v0.35.0.md](RELEASE_NOTES_v0.35.0.md) | Release notes for v0.35.0 |
| [CONTRIBUTING.md](CONTRIBUTING.md) · [SECURITY.md](SECURITY.md) · [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) | Contributing, security policy, code of conduct |
| [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) | Third-party components and asset licences |
| [OPEN_SOURCE_GUIDE.md](OPEN_SOURCE_GUIDE.md) | Maintainer release handbook (Chinese) |
| [docs/HOW_TO_PLAY.md](docs/HOW_TO_PLAY.md) | Full feature walkthrough, art notes, file layout, roadmap (Chinese) |
| [docs/HISTORY.md](docs/HISTORY.md) | Version-by-version development log from 0.7 to 0.34 (Chinese, ~220 KB) |

## Credits & licenses

- **Code and original project content**: MIT, © 2026 Tonari contributors (see `LICENSE`). Third-party components and asset licences: `THIRD_PARTY_NOTICES.md`.
- **Character art**: the original `assets/chars/*.png` is **not in this repository** (unknown licence). A clean clone automatically falls back to original geometric placeholder SVGs (`assets/chars/_placeholder/`, MIT). Drop your own 3:4 PNGs with the same names into `assets/chars/` to replace them — no code changes needed.
- **Desktop pet animation clips**: this repository and the official Release **ship no pet clips**. `desktop/clips/` contains only a README, and the desktop pet falls back to the original static placeholder `desktop/pet-fallback.svg` (MIT). To animate it, drop your own 640×360 transparent WebM files (names listed in `desktop/clips/README.md`) into that folder.
- **QR code**: `qrcode-generator` (MIT, header kept in `js/qrcode.js`).
- Fonts are system fonts only; no CDN resources are loaded. See [docs/HOW_TO_PLAY.md](docs/HOW_TO_PLAY.md) for the full walkthrough and [docs/HISTORY.md](docs/HISTORY.md) for the detailed development log (both Chinese), and `CHANGELOG.md` for the concise version history.
