# Webhook setup — one time, ~10 minutes

Goal: get the Worker live so Telegram pushes every message to it and nothing ever expires again. You do the account steps (they need your logins); Claude wrote all the code and will register the webhook at the end.

The two secrets for this deploy are in `secrets.local.txt` (next to this file, gitignored — never committed). Copy from there when a step asks.

> Tip: run the shell commands in this chat by prefixing with `!` (e.g. `! wrangler login`) so their output lands here and Claude can react.

## 1. Make a free Cloudflare account
https://dash.cloudflare.com/sign-up — email + password, confirm. No card needed for Workers free tier.

## 2. Install wrangler (Cloudflare's CLI)
Needs Node.js (you already have it). In a terminal:
```
npm install -g wrangler
```

## 3. Log wrangler into your account
```
wrangler login
```
Opens a browser, click **Allow**. One time.

## 4. Create the KV store (where messages wait)
From inside `telegram-capture/webhook/`:
```
wrangler kv namespace create TG_KV
```
It prints an `id = "xxxx…"`. **Paste that id** into `wrangler.toml`, replacing `PASTE_KV_ID_HERE`.

## 5. Set the three secrets
Run each, paste the matching value from `secrets.local.txt` when prompted:
```
wrangler secret put WEBHOOK_SECRET
wrangler secret put PULL_TOKEN
wrangler secret put BOT_TOKEN
```
(BOT_TOKEN is the bot token from `../secret.token` — it lets the Worker text you "✅ caught" instantly. Optional; skip it if you'd rather.)

## 6. Deploy
```
wrangler deploy
```
It prints your Worker URL, like `https://tg-idea-capture.<your-subdomain>.workers.dev`. **Copy it.**

## 7. Tell Claude the URL
Paste the Worker URL back into the chat. Claude will:
- register the Telegram webhook (`setWebhook` with the secret),
- send a test message end-to-end,
- save the URL into `secrets.local.txt` so future "ingest" runs know where to pull from.

That's it. After this, texting the bot = instantly buffered in the cloud, and "ingest the telegram bot" pulls + files everything whenever you sit down.

---

## If Cloudflare feels fiddly
A lower-friction alternative is **val.town** (sign in with GitHub, paste `worker.js` adapted, get a URL, set env vars in their UI). Tell Claude and it'll port the Worker. Cloudflare is the more durable/standard choice, which is why it's the default here.
