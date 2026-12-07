import { afterEach, describe, expect, it, vi } from "vitest";
import { dispatchHtml, docReadyEmail, resendAddContact, resendSend, resendSendBroadcast } from "../src/newsletter/resend";
import type { Env } from "../src/env";

const cfg = {
  RESEND_API_KEY: "re_test",
  RESEND_AUDIENCE_ID: "aud_1",
  NEWSLETTER_FROM: "Ishtar <ishtar@numetal.xyz>",
  ISHTAR_MAIL_URL: "https://ishtar-mail.test/",
  ISHTAR_MAIL_HOOK: "hook_test",
} as Env;

afterEach(() => vi.restoreAllMocks());

describe("dispatchHtml", () => {
  it("includes the title, description and read link, and escapes HTML", () => {
    const h = dispatchHtml({ title: "A <b>post</b>", description: "x & y", url: "https://ishtar.numetal.xyz/blog/p" });
    expect(h).toContain("A &lt;b&gt;post&lt;/b&gt;");
    expect(h).toContain("x &amp; y");
    expect(h).toContain("https://ishtar.numetal.xyz/blog/p");
  });
});

function listDb(rows: Array<{ email: string }> = []) {
  return {
    prepare() {
      return {
        bind() { return this },
        async run() { return { meta: { changes: 0 } } },
        async all() { return { results: rows } },
        async first() { return { n: rows.length } },
      }
    },
  }
}

describe("resendAddContact", () => {
  it("no-ops (skipped) when the database is unset", async () => {
    expect((await resendAddContact({} as Env, "a@b.com")).skipped).toBe(true);
  });
  it("stores the contact in D1 and does not call Resend", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const r = await resendAddContact({ ...cfg, DB: listDb() } as unknown as Env, "A@B.com");
    expect(r.ok).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("docReadyEmail", () => {
  it("is in Ishtar's voice and carries the agents-not-people line", () => {
    const m = docReadyEmail();
    expect(m.subject).toMatch(/dating doc/i);
    expect(m.html).toContain("bound to your wallet");
    expect(m.html.toLowerCase()).toContain("agent");
    expect(m.text.toLowerCase()).toContain("agent");
    expect(m.text).toContain("Ishtar");
  });
  it("greets by display name when given (escaped)", () => {
    const m = docReadyEmail({ displayName: "A <b>x</b>" });
    expect(m.html).toContain("A &lt;b&gt;x&lt;/b&gt;");
  });
});

describe("resendSend (transactional)", () => {
  it("no-ops (skipped) when the mail Worker is unset", async () => {
    expect((await resendSend({} as Env, { to: "a@b.com", subject: "s", text: "t" })).skipped).toBe(true);
  });
  it("posts one recipient to the ishtar-mail Worker", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, id: "e1" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const r = await resendSend(cfg, { to: "a@b.com", subject: "Hi", html: "<p>h</p>", text: "h" });
    expect(r.ok).toBe(true);
    expect(r.id).toBe("e1");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(String(url)).toBe("https://ishtar-mail.test/");
    const headers = init.headers as Record<string, string>;
    expect(headers.authorization).toBe("Bearer hook_test");
    expect(JSON.parse(String(init.body))).toMatchObject({ to: "a@b.com", subject: "Hi" });
  });
  it("fails soft (never throws) when fetch rejects", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("network down"); }));
    const r = await resendSend(cfg, { to: "a@b.com", subject: "s", text: "t" });
    expect(r.ok).toBe(false);
  });
});

describe("resendSendBroadcast", () => {
  it("fails soft when the mail Worker is unset", async () => {
    expect((await resendSendBroadcast({} as Env, { subject: "s", html: "<p>h</p>" })).ok).toBe(false);
  });
  it("sends one batch through ishtar-mail, one To and the rest Bcc", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, id: "e1" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const env = { ...cfg, DB: listDb([{ email: "b@c.com" }, { email: "a@b.com" }]) } as unknown as Env;
    const r = await resendSendBroadcast(env, { subject: "Hi", html: "<p>h</p>" });
    expect(r.ok).toBe(true);
    expect(r.recipients).toBe(2);
    expect(r.batches).toBe(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(String(url)).toBe("https://ishtar-mail.test/");
    const body = JSON.parse(String(init.body));
    expect(body.to).toBe("a@b.com");
    expect(body.bcc).toEqual(["b@c.com"]);
    expect(body.html).toContain("/api/newsletter/unsubscribe");
  });
});
