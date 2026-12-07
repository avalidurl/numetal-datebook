/**
 * Ishtar newsletter list. Rows live in D1, sealed the same way as the waitlist.
 * A broadcast reads active rows and sends them through the ishtar-mail Worker.
 */
import type { Env } from "../env";
import { hmacHex, open, seal } from "../crypto/box";

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const UNSUB = "https://api.ishtar.numetal.xyz/api/newsletter/unsubscribe"
const BATCH = 50

const CREATE = `CREATE TABLE IF NOT EXISTS newsletter_subscribers (
  email_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
)`

export async function ensureNewsletter(env: Env): Promise<void> {
  await env.DB.prepare(CREATE).run()
}

function cleanEmail(email: string): string | null {
  const clean = email.trim().toLowerCase()
  return EMAIL.test(clean) && clean.length <= 200 ? clean : null
}

async function upsert(env: Env, email: string, status: "active" | "unsubscribed", reactivate: boolean): Promise<boolean> {
  const clean = cleanEmail(email)
  if (!clean) return false
  await ensureNewsletter(env)
  const hash = await hmacHex(env, clean)
  const sealed = (await seal(env, clean)) ?? clean
  await env.DB.prepare(
    `INSERT INTO newsletter_subscribers (email_hash, email, status) VALUES (?1, ?2, ?3)
     ON CONFLICT(email_hash) DO UPDATE SET
       email = excluded.email,
       status = CASE
         WHEN ?4 = 1 THEN ?3
         WHEN newsletter_subscribers.status = 'unsubscribed' THEN 'unsubscribed'
         ELSE ?3
       END`,
  ).bind(hash, sealed, status, reactivate ? 1 : 0).run()
  return true
}

/** Signup. A person who asks again is active, including after an earlier unsubscribe. */
export async function addNewsletterContact(env: Env, email: string): Promise<{ ok: boolean; skipped?: boolean; status?: number }> {
  if (!env.DB) return { ok: false, skipped: true }
  try {
    const ok = await upsert(env, email, "active", true)
    return ok ? { ok: true, status: 200 } : { ok: false }
  } catch {
    return { ok: false }
  }
}

/** Always succeeds for a valid address. Does not say whether the address was on the list. */
export async function unsubscribeNewsletter(env: Env, email: string): Promise<{ ok: boolean }> {
  if (!env.DB) return { ok: false }
  try {
    return { ok: await upsert(env, email, "unsubscribed", true) }
  } catch {
    return { ok: false }
  }
}

export async function activeNewsletter(env: Env): Promise<string[]> {
  await ensureNewsletter(env)
  const rows = await env.DB.prepare(
    "SELECT email FROM newsletter_subscribers WHERE status = 'active'",
  ).all<{ email: string }>()
  const found = new Set<string>()
  for (const row of rows.results ?? []) {
    const opened = await open(env, row.email)
    const clean = opened ? cleanEmail(opened) : null
    if (clean) found.add(clean)
  }
  return [...found].sort()
}

/** Copy sealed newsletter waitlist rows and the old Resend audience. Counts only. */
export async function importNewsletterList(env: Env): Promise<{
  ok: boolean
  skipped?: boolean
  reason?: string
  waitlist?: number
  resend?: number
  active?: number
}> {
  if (!env.DB) return { ok: false, reason: "no database" }
  await ensureNewsletter(env)
  const copied = await env.DB.prepare(
    `INSERT INTO newsletter_subscribers (email_hash, email, status)
     SELECT email_hash, email, 'active' FROM waitlist
     WHERE kind = 'newsletter' AND email_hash IS NOT NULL AND length(email_hash) > 0
     ON CONFLICT(email_hash) DO NOTHING`,
  ).run()
  let resend = 0
  if (env.RESEND_API_KEY && env.RESEND_AUDIENCE_ID) {
    const r = await fetch(`https://api.resend.com/audiences/${env.RESEND_AUDIENCE_ID}/contacts`, {
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "user-agent": "ishtar-mail/1.0" },
    })
    if (!r.ok) return { ok: false, reason: `list ${r.status}`, waitlist: copied.meta?.changes ?? 0 }
    const body = (await r.json().catch(() => ({}))) as { data?: Array<{ email?: string; unsubscribed?: boolean }> }
    for (const contact of body.data ?? []) {
      if (!contact.email) continue
      const status = contact.unsubscribed ? "unsubscribed" : "active"
      if (await upsert(env, contact.email, status, false)) resend += 1
    }
  }
  const activeRow = await env.DB.prepare(
    "SELECT count(*) n FROM newsletter_subscribers WHERE status = 'active'",
  ).first<{ n: number }>()
  return { ok: true, waitlist: copied.meta?.changes ?? 0, resend, active: Number(activeRow?.n ?? 0) }
}

function withUnsubscribe(html: string): string {
  if (html.includes("/api/newsletter/unsubscribe")) return html
  return `${html}<p><a href="${UNSUB}">Unsubscribe</a></p>`
}

/** One To, the rest Bcc, 50 addresses at a time. Does nothing until the caller asks to send. */
export async function sendNewsletter(
  env: Env,
  msg: { subject: string; html: string },
): Promise<{ ok: boolean; recipients?: number; batches?: number; reason?: string }> {
  if (!env.ISHTAR_MAIL_URL || !env.ISHTAR_MAIL_HOOK) return { ok: false, reason: "mail not configured" }
  let emails: string[]
  try {
    emails = await activeNewsletter(env)
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : "list failed" }
  }
  if (!emails.length) return { ok: false, reason: "no subscribers" }
  const html = withUnsubscribe(msg.html)
  let batches = 0
  for (let i = 0; i < emails.length; i += BATCH) {
    const batch = emails.slice(i, i + BATCH)
    const r = await fetch(env.ISHTAR_MAIL_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${env.ISHTAR_MAIL_HOOK}`,
        "content-type": "application/json",
        "user-agent": "ishtar-mail/1.0",
      },
      body: JSON.stringify({ to: batch[0], bcc: batch.slice(1), subject: msg.subject, html }),
    })
    if (!r.ok) return { ok: false, recipients: emails.length, batches, reason: `send ${r.status}` }
    batches += 1
  }
  return { ok: true, recipients: emails.length, batches }
}
