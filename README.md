# telegram-idea-capture

A **zero-loss idea inbox**: text an idea to a Telegram bot from anywhere, and it is captured the instant you hit send — even with your computer off — then filed into your notes later in one batch.

The catching half runs 24/7 on a **Cloudflare Worker + KV**. The filing half runs locally, on demand, when you sit down at your machine. That split is the whole design: capture has to be bulletproof and always-on; sorting is cheap to do in a batch at your desk.

## Why this exists

Ideas arrive away from your desk — on a train, mid-video, scrolling — and get lost. The naive fix (a script that polls Telegram every few minutes) needs something always awake to do the asking. Nothing was, so messages sat in Telegram's queue and **expired after 24 hours**. That was the leak.

The earlier attempt to run the poller as a scheduled cloud agent hit a harder wall: the cloud sandbox had **no outbound internet**, so it could not reach Telegram at all. That dead end is what forced the webhook design below — and it is the main engineering lesson of the project.

## How it works

```
 You (phone, anywhere)
   │  text an idea to the bot
   ▼
 Telegram servers ── push the message instantly (webhook)
   │
   ▼
 Cloudflare Worker (always on) ──► stores it in KV (a tiny cloud notepad)
   │                               and texts you back "caught"
   │
   │   ...time passes, your PC can be off...
   │
   ▼
 You, at your PC: run the ingest step
   ├─ pull everything from the Worker   (GET  /pull)
   ├─ sort each idea into the right note
   ├─ log every one to an audit file
   └─ tell the Worker "filed, drop these" (POST /ack)
```

- **Webhook, not polling.** One public URL is registered with Telegram once; Telegram then *pushes* every message the moment it is sent. No schedule, no PC-on requirement.
- **KV as a durable buffer.** Each message is written to `msg:<zero-padded update_id>`. Zero-padding keeps lexicographic key order equal to arrival order, and using `update_id` as the key **dedupes** automatically if Telegram re-delivers.
- **Auth on every endpoint.** The webhook verifies Telegram's `X-Telegram-Bot-Api-Secret-Token`; `/pull` and `/ack` are gated behind a separate pull token so only the owner's machine can read or clear the queue.
- **Best-effort ack.** If a bot token is configured, the Worker replies "caught" on Telegram instantly — wrapped so a failed reply never blocks capture.
- **Always returns 200 to Telegram** so it marks the update delivered and does not retry-storm.

## The Worker

`webhook/worker.js` is ~100 lines, no dependencies, four endpoints:

| Method | Path | Purpose | Auth |
| --- | --- | --- | --- |
| POST | `/tg` | Telegram webhook target; buffers the update in KV | `WEBHOOK_SECRET` header |
| GET | `/pull` | Return all pending updates as JSON | `PULL_TOKEN` |
| POST | `/ack` | Delete filed updates by id (`{"ids":[...]}`) | `PULL_TOKEN` |
| GET | `/` | Health check | none |

Secrets are never committed — they are set with `wrangler secret put` (`WEBHOOK_SECRET`, `PULL_TOKEN`, optional `BOT_TOKEN`). See `webhook/SETUP.md` for the ~10-minute deploy and `how-it-works.md` for the full plain-English walkthrough.

## Deploy

```bash
cd webhook
npm install -g wrangler
wrangler login
wrangler kv namespace create TG_KV      # paste the printed id into wrangler.toml
wrangler secret put WEBHOOK_SECRET
wrangler secret put PULL_TOKEN
wrangler secret put BOT_TOKEN            # optional; enables the "caught" reply
wrangler deploy                          # prints your Worker URL
```

Then register the webhook with Telegram's `setWebhook` (URL = `<worker-url>/tg`, `secret_token` = your `WEBHOOK_SECRET`).

## Stack

Cloudflare Workers · Cloudflare KV · Telegram Bot API · Wrangler · vanilla JS (no runtime dependencies).

## Notes

This is the capture layer of a larger personal-knowledge workflow; the local "ingest" step that files pulled messages into notes is driven separately. The Worker here is self-contained and reusable for any "buffer webhook events durably until I pull them" use case.
