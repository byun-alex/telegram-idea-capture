# How the Telegram idea-catcher works (plain English)

Written so you can reread it later and actually understand the whole thing. No jargon left undefined. Updated 2026-07-04, when the webhook went live.

## The 10-second version

You text an idea to your Telegram bot. A tiny always-on program on the internet (a **Cloudflare Worker**) catches that text the instant you send it and holds onto it. Later, when you sit down and say "ingest the telegram bot," Claude on your PC grabs everything that piled up, sorts each idea into the right place in your vault (Sparks / To-Dos / Ideas Hub / Journal), and clears the pile. **Nothing is ever lost, even if your PC is off when you text.**

## Is it a 24/7 live catcher now?

**Yes — the *catching* part is 24/7.** Telegram's servers and the Cloudflare Worker both run around the clock, with your PC off, asleep, whatever. The moment you hit send, the idea is safely stored in the cloud.

**The *sorting* part is not automatic — it runs when you ask.** Claude only files things into your vault when you run "ingest" on your PC (because that's where your vault lives). So the rhythm is: text ideas anytime from anywhere → they wait safely in the cloud → you drain them into the vault whenever you sit down. That split is on purpose: catching has to be bulletproof and always-on; sorting is cheap to do in a batch when you're at your desk.

## What's a webhook? (and why we switched to one)

There are two ways to get your messages out of Telegram:

- **Polling** = *your side keeps asking.* A program on your side calls Telegram every few minutes: "any new messages? any new messages?" Problem: something has to be awake and asking. Nothing was, so messages sat in Telegram's queue and **expired after 24 hours** — that was the old leak that lost your ideas.
- **Webhook** = *Telegram tells you the instant it happens.* You register one public web address with Telegram. Every time you text the bot, Telegram immediately **pushes** that message to your address. No schedule, no asking, no PC-on. It's a phone that rings when a message arrives, instead of you walking to the mailbox to check every 10 minutes.

We switched to a webhook. That's the fix. The public address it pushes to is our Cloudflare Worker.

## What's Cloudflare? What's a Worker? Why is it free?

- **Cloudflare** is a big internet infrastructure company. Loads of websites route through it. Among other things, it lets you run small programs on its servers, spread across the world, so they're always on and fast. You made a free account for exactly this.
- **A Worker** is one of those small programs. Ours (`tg-idea-capture`) is about 100 lines: it receives the Telegram push, stashes the message, and hands it over when your PC asks. It has no server you rent or maintain — Cloudflare runs it for you.
- **Why free:** Cloudflare's free tier allows up to 100,000 Worker requests per day. You'll send maybe a handful of texts a day. You are nowhere near any paid limit, and there's no card on the account. It's free because your usage is a rounding error to them, and they hook people who later grow into paid needs. You won't.
- **Wrangler** is just Cloudflare's command-line tool for putting the Worker onto their servers (`wrangler deploy`). You already used it. It's a deploy tool, nothing more — you don't need it running day to day.

Where the caught messages wait: a Cloudflare **KV store** — think a tiny cloud notepad tied to the Worker. Messages sit there (they don't expire) until your "ingest" pulls them and clears them.

## The full flow

```
 You (phone, anywhere)
   │  text an idea to @your_capture_bot
   ▼
 Telegram servers ── push the message instantly (webhook)
   │
   ▼
 Cloudflare Worker (always on)  ──►  stores it in KV (the cloud notepad)
   │                                  and texts you back "✅ caught"
   │
   │   ...time passes, your PC can be off...
   │
   ▼
 You, at your PC: "ingest the telegram bot"
   │
 Claude on your PC
   ├─ pulls everything from the Worker  (GET /pull)
   ├─ sorts each idea into the right vault file
   ├─ logs every one to idea-inbox.md (the audit list)
   ├─ tells the Worker "filed, you can drop these"  (POST /ack)
   └─ git commit + push
```

## What runs where

| Piece | Where it lives | On when? |
| ----- | -------------- | -------- |
| The bot | Telegram's servers | 24/7 (Telegram) |
| The catcher (Worker + KV) | Cloudflare's servers | 24/7 (Cloudflare) |
| The sorter | Claude on your PC | only when you run "ingest" |
| Your vault | your PC / the git repo | — |

So the only thing that needs your PC is draining the pile into the vault. Catching never does.

## The pieces and their secret keys

- **Bot token** (`secret.token`) — the password for the bot. Anyone with it can act as the bot. Kept out of public places; revocable in Telegram's @BotFather if it ever leaks.
- **WEBHOOK_SECRET** — a shared password between Telegram and the Worker, so the Worker knows a push is really from Telegram and not some random stranger hitting the address.
- **PULL_TOKEN** — the password your PC uses to pull/clear messages, so only you can read your ideas out of the cloud.

These three live in `webhook/secrets.local.txt` on your PC (never committed to git). The Worker keeps its own copies on Cloudflare (set once with `wrangler secret put`).

## Cost, honestly

$0. Telegram is free. Cloudflare Workers free tier is 100k requests/day; you use a few. No card on file. If you somehow blew past the free tier (you can't, at this volume) it would refuse rather than bill you.

## How "ingest" works under the hood (for a future Claude session)

Values in `webhook/secrets.local.txt`. Live URL: `https://tg-idea-capture.<your-subdomain>.workers.dev`.
1. Pull: `curl -s "$WORKER_URL/pull?token=$PULL_TOKEN"` → JSON of waiting messages.
2. Sort each into the vault per the rules in `idea-bot.md`; log every one to `idea-inbox.md`.
3. Clear: `curl -s -X POST "$WORKER_URL/ack?token=$PULL_TOKEN" -H "Content-Type: application/json" -d '{"ids":[<update_id>,…]}'`.
4. Commit + push.

(While a webhook is set, the old `getUpdates` polling won't work — Telegram only allows one method at a time. Dedup is handled by the Worker keying each message by its Telegram `update_id`.)

## If capture ever seems dead

Check the Worker is up: open `https://tg-idea-capture.<your-subdomain>.workers.dev/` in a browser — it should say "tg-idea-capture worker up". Then check the webhook is still registered: Claude can run `getWebhookInfo`. Most likely culprit if it breaks: the workers.dev subdomain the Worker is served on.
