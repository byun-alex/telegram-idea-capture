// Telegram idea-capture — Cloudflare Worker
//
// Always-on receiver for the Telegram webhook. Telegram pushes every message
// here the instant it's sent; the Worker stashes the raw update in KV so it
// survives even with Alex's PC off, then a local Claude session pulls + files
// them whenever he runs "ingest". Nothing expires, nothing is lost.
//
// Endpoints:
//   POST /tg              Telegram webhook target. Auth: X-Telegram-Bot-Api-Secret-Token header.
//   GET  /pull?token=...  Return all pending updates as JSON.        Auth: PULL_TOKEN.
//   POST /ack?token=...   Delete filed updates by id. Body {"ids":[...]}. Auth: PULL_TOKEN.
//   GET  /                Health check.
//
// Secrets (set via `wrangler secret put`):
//   WEBHOOK_SECRET  shared with Telegram's setWebhook secret_token; proves a push is really from Telegram.
//   PULL_TOKEN      protects /pull + /ack so only Alex's machine can read/clear ideas.
//   BOT_TOKEN       (optional) bot token; if set, the Worker replies "caught" on Telegram instantly.
//
// KV binding: TG_KV. One key per message: `msg:<zero-padded update_id>` (padding keeps
// lexicographic order == arrival order, and dedups if Telegram re-delivers).

const PAD = 15;
const key = (id) => `msg:${String(id).padStart(PAD, "0")}`;

async function ackReply(env, chatId) {
  if (!env.BOT_TOKEN || chatId == null) return;
  try {
    await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: "✅ caught — will file it next session" }),
    });
  } catch {
    /* ack is best-effort; never block capture on it */
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    // 1. Telegram push
    if (request.method === "POST" && path === "/tg") {
      if (request.headers.get("X-Telegram-Bot-Api-Secret-Token") !== env.WEBHOOK_SECRET) {
        return new Response("forbidden", { status: 403 });
      }
      let update;
      try {
        update = await request.json();
      } catch {
        return new Response("bad json", { status: 400 }); // won't happen from Telegram; still safe
      }
      if (update && update.update_id != null) {
        // Stamp when we received it (Telegram's date is send time; both are useful).
        update._captured_at = new Date().toISOString();
        await env.TG_KV.put(key(update.update_id), JSON.stringify(update));
        const msg = update.message || update.edited_message || update.channel_post;
        if (msg && msg.chat) await ackReply(env, msg.chat.id);
      }
      // Always 200 so Telegram considers it delivered and doesn't retry-storm.
      return new Response("ok");
    }

    // 2. Pull pending updates
    if (request.method === "GET" && path === "/pull") {
      if (url.searchParams.get("token") !== env.PULL_TOKEN) {
        return new Response("forbidden", { status: 403 });
      }
      const listed = await env.TG_KV.list({ prefix: "msg:" });
      const updates = [];
      for (const k of listed.keys) {
        const v = await env.TG_KV.get(k.name);
        if (v) updates.push(JSON.parse(v));
      }
      updates.sort((a, b) => (a.update_id || 0) - (b.update_id || 0));
      return Response.json({ ok: true, count: updates.length, updates });
    }

    // 3. Ack (delete) filed updates
    if (request.method === "POST" && path === "/ack") {
      if (url.searchParams.get("token") !== env.PULL_TOKEN) {
        return new Response("forbidden", { status: 403 });
      }
      let ids = [];
      try {
        ids = (await request.json()).ids || [];
      } catch {
        ids = [];
      }
      let deleted = 0;
      for (const id of ids) {
        await env.TG_KV.delete(key(id));
        deleted++;
      }
      return Response.json({ ok: true, deleted });
    }

    if (path === "/") return new Response("tg-idea-capture worker up");
    return new Response("not found", { status: 404 });
  },
};
