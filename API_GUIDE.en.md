# Getting started: download → get an API key → ask the AI when stuck

> For first-time Tonari users who have never set up an LLM API before. No coding required — just follow along.
> **Never share your API key (the `sk-…` string) with anyone or paste it into a public place.**

---

## 0. Stuck? Ask the AI inside the workbench first 🛟

**Tonari has AI living inside it.** Once an API is connected, it is not only a chat persona: it can **read workspace files, open Settings, run checks, edit code and inspect errors**. So:

> **Puzzled, misconfigured, seeing an error, can't find a button — just tell the AI inside the workbench.** It solves most day-to-day problems by itself:
> - "My API returns 401 — check my settings and tell me what's wrong."
> - "Open the Party panel and show me how a classmate joins."
> - "The PDF I dropped in can't be read — take a look."
> - "The side preview won't load — check the error for me."

If it cannot help (for example the API is not connected yet, or the app will not start), open an **Issue** on GitHub with a screenshot, version number and the error text — **never include your API key**.

> ⚠️ Without an API key the workbench AI is only an "offline persona" and cannot take actions. Connect one provider first (step 2 below), or follow this guide by hand.

---

## 1. Download and install

1. Open the repository's **Releases** page (right-hand side of the GitHub repo).
2. Find the latest release (currently **v0.34.0**) and under **Assets** download:
   - **`Tonari-Setup-0.34.0.exe`** — installer (recommended; you can pick the install folder).
   - **`Tonari-Portable-0.34.0.exe`** — portable single file, just double-click.
   - `SHA256SUMS.txt` — checksums (optional).
3. If Windows shows **"Windows protected your PC / Unknown publisher"**: click **More info → Run anyway**. The builds are not code-signed; they are not malware.
4. After installing, open the app and click **▸ Workbench** at the top.
5. Prefer the web build? Open `index.html` in Edge / Chrome (or `npx serve .`), but the **local folder bridge, LAN Party hosting and the desktop pet only work in the desktop app**.
6. Run from source (Node 20+):

   ```bash
   cd desktop
   npm ci
   npm start
   ```

---

## 2. First, why do I need an API key?

- **Tonari itself is free** and does not include any AI vendor account.
- In **⚙ API settings** you fill in **your own API key** for the characters you want to use — like inserting a SIM card into a phone.
- **APIs are pay-as-you-go** (billed per token), not a subscription — and not the same as a ChatGPT / Claude web subscription. Many providers give a small sign-up credit; check their pages for current details.
- **The ten characters are configured independently.** Names such as DeepSeek / Claude / GPT are just card skins: you can point any character at any provider, or share one key across several characters.
- Without a key you can still browse the deck and play the story games; the workbench just runs in "offline persona" mode and cannot use tools.

**Easiest order for newcomers outside mainland China:**

1. **OpenRouter** — one key, hundreds of models from many vendors; simple sign-up, pay as you go;
2. **DeepSeek** — very low cost, OpenAI-compatible;
3. **Google Gemini** — AI Studio keys are free within quota limits (check current limits);
4. **OpenAI** · **Anthropic Claude** · **xAI Grok** — official keys, paid;
5. **Ollama** — run a small model locally for free (needs enough RAM / VRAM).

> Built-in presets for Chinese providers (SiliconFlow, Qwen / Alibaba Bailian, Zhipu GLM, Kimi / Moonshot, Doubao / Volcano Ark) exist too; their consoles are mostly Chinese — see [API_GUIDE.md](API_GUIDE.md) for step-by-step screenshots-free walkthroughs.

---

## 3. The five common steps (same for every vendor)

1. **Sign up / sign in** on the vendor's developer platform (links below).
2. Complete any required **verification** (phone, ID or payment method, depending on the vendor and region).
3. Find the **API Keys / API key management** page → **Create** a new key.
4. **Copy** the key immediately (it is usually shown in full only once; `sk-…`-style). Keep it somewhere safe.
5. Back in Tonari: **▸ Workbench → ⚙ API settings** (top) → choose the character under **"Configure for"** → pick the **Preset** → paste the **API key** → **Save & connect** → send "Hi" to test.

- The preset fills in **Base URL** and **Model** for you — no need to change them.
- After saving, the model label in the workbench header changes from "offline persona" to connected. A normal reply means success.
- Unsure which model? Keep the preset default, or click **Fetch model list** and choose from the models your key can access.

---

## 4. Getting an API key, provider by provider

> Console URLs and menu names are as of December 2026. Vendors rename things occasionally — if a menu is missing, search the console for "API key". **Prices and free quotas are set by each vendor; this guide quotes no amounts.**

### ① OpenRouter (aggregator — one key for many models)

- Site: <https://openrouter.ai/> → sign in → top-right menu **Keys** → **Create Key** → copy.
- Prepay in USD; pick models from many vendors (preset default `deepseek/deepseek-chat-v3-0324`, changeable).
- In Tonari: Preset **OpenRouter** → paste key → save.

### ② DeepSeek (low cost, OpenAI-compatible)

- Site: <https://platform.deepseek.com/> → sign in → left **API keys** → **Create API key** → copy.
- Top up a small amount under **Top up / Billing** first.
- In Tonari: Preset **DeepSeek** → paste key → save (preset model `deepseek-flash`).
- Note: a DeepSeek chat-app subscription is **not** the same thing as API credit; the API platform is billed separately.

### ③ Google Gemini (free tier available)

- Site: <https://aistudio.google.com/apikey> → sign in with a Google account → **Create API key** → copy.
- Google AI Studio usually offers a free tier with rate limits (check current terms); availability depends on your region.
- In Tonari: Preset **Google Gemini** → paste key → save (preset model `gemini-2.5-flash`).

### ④ OpenAI

- Site: <https://platform.openai.com/api-keys> → sign in → **Create new secret key** → copy.
- Requires a supported region and an international payment method.
- In Tonari: Preset **OpenAI** → paste key → save (preset model `gpt-4o-mini`).

### ⑤ Anthropic Claude

- Site: <https://console.anthropic.com/settings/keys> → sign in → **Create Key** → copy.
- Requires a supported region and payment method.
- In Tonari: Preset **Anthropic Claude** → paste key → save (preset model `claude-sonnet-4-5`).

### ⑥ xAI Grok

- Site: <https://console.x.ai/> → sign in → **API Keys** → **Create API Key** → copy.
- Requires a supported region and payment method.
- In Tonari: Preset **xAI Grok** → paste key → save (preset model `grok-4`).

### ⑦ Ollama (local models — free, offline, needs a decent machine)

- Download: <https://ollama.com/download> (Windows / macOS / Linux).
- In a terminal, pull a model, for example: `ollama pull qwen2.5:7b` (about 4–5 GB download).
- In Tonari: Preset **Ollama (local)** → keep Base URL `http://localhost:11434/v1` → API key can be anything (e.g. `ollama`, or leave empty) → model name = the one you pulled → save.
- Speed and quality depend on your hardware (16 GB RAM or more recommended; a 7B model wants roughly 6–8 GB of free RAM / VRAM). Strong points: free, and nothing leaves your computer.

### ⑧ Any other OpenAI-compatible endpoint (self-hosted or proxy)

- In API settings choose **Custom (OpenAI-compatible)** and fill in the Base URL, model name and key your provider gives you.
- ⚠️ Avoid "free shared keys" or unknown relay sites — your conversations and key may be logged by a third party.

---

## 5. Verifying the connection & common errors

| Symptom | Likely cause | What to do |
|---|---|---|
| Stays on "offline persona" | Not saved, or wrong character selected | Check "Configure for" is the character you are talking to; paste the key again and click **Save & connect**; send "Hi" |
| **401 / invalid api key** | Key copied wrong, stray spaces, key deleted | Copy it again from the console (no spaces); make sure the preset matches the vendor |
| **402 / insufficient balance / quota** | No credit / free quota used up | Top up or switch provider; some vendors require verification first |
| **403** | Model not enabled for your account / region or permission limit | Use the preset's default model; check whether the vendor requires enabling the model or region access |
| **404 model not found** | Wrong model name / expired endpoint | Click **Fetch model list** and re-pick; for custom endpoints confirm the model ID is still online |
| **429 / too many requests** | Rate limit hit | Wait a few seconds; Tonari retries a few times with backoff and can fall back to another configured character |
| **Timeout / network error** | Cannot reach the vendor | Check network / proxy; some vendors need a compatible region; try another provider |
| **Replies are very slow** | "Reasoning: max" is on | Lower the reasoning effort in API settings, or turn thinking off |

Still stuck? **Tell the AI in the workbench**: "My DeepSeek API returns 401 — check my settings." It can read the settings and help you debug (works once an API is connected).

---

## 6. Safety notes (please read once)

- **An API key is like your wallet password**: do not screenshot it into group chats, do not commit it to repos or Issues, do not share it with classmates. Tonari stores keys only on your machine (plaintext in local storage — on shared computers use separate OS accounts or clean up before handing it over).
- **Pay-as-you-go**: start with a small top-up or free credit; most vendors let you set spending limits and view usage in their consoles.
- **Do not use other people's keys, shared keys, or shady free endpoints** — conversations may leak, or your account may be banned / abused.
- **Never send your key to anyone who offers to "set it up for you"**, including chat AIs. The workbench AI only needs you to type the key into the API settings field — never paste it into the chat.
- Minors should use paid APIs with a parent's knowledge and consent.
