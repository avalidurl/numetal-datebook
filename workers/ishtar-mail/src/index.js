const FROM = { email: 'ishtar@numetal.xyz', name: 'Ishtar' }
const BATCH = 50

function denied(request, env) {
  const auth = request.headers.get('authorization') || ''
  return !env.MAIL_HOOK || auth !== `Bearer ${env.MAIL_HOOK}`
}

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') return new Response('POST only', { status: 405 })
    if (denied(request, env)) return new Response('unauthorized', { status: 401 })
    let msg
    try { msg = await request.json() } catch { return new Response('bad json', { status: 400 }) }
    const to = typeof msg.to === 'string' ? msg.to.trim() : ''
    const bcc = Array.isArray(msg.bcc)
      ? msg.bcc.filter((a) => typeof a === 'string' && a.includes('@')).map((a) => a.trim())
      : []
    if (msg.cc || !to.includes('@') || 1 + bcc.length > BATCH) return new Response('batch', { status: 400 })
    const subject = String(msg.subject || '').slice(0, 998)
    if (!subject) return new Response('missing subject', { status: 400 })
    const payload = { from: FROM, to, subject }
    if (bcc.length) payload.bcc = bcc
    if (typeof msg.html === 'string') payload.html = msg.html
    if (typeof msg.text === 'string') payload.text = msg.text
    try {
      const result = await env.EMAIL.send(payload)
      return Response.json({ ok: true, id: result?.messageId || null })
    } catch (err) {
      return new Response(err && err.code ? String(err.code) : 'send failed', { status: 502 })
    }
  },
}
