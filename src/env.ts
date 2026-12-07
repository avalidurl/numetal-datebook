/** Cloudflare Workers native rate-limiting binding (GA 2025-09). Minimal local shape so
 *  we don't depend on a specific @cloudflare/workers-types version exporting `RateLimit`. */
export interface RateLimit {
  limit(input: { key: string }): Promise<{ success: boolean }>;
}

/** Binding + var + secret contract for the datebook Worker. */
export interface Env {
  // bindings
  DB: D1Database;
  AI: Ai;
  VECTORIZE: VectorizeIndex;
  MATCH: DurableObjectNamespace;
  STREAM: DurableObjectNamespace;
  RATE_LIMITER?: RateLimit; // optional — middleware no-ops when unbound (local/test)
  // vars (wrangler.toml [vars])
  SIM_MODE: string;
  BOARD_NAMES: string;
  GUARD_MODEL: string;
  SAFEGUARD_MODEL?: string; // optional gpt-oss-safeguard policy leg (scaffold; off until on Workers AI)
  SAFEGUARD_ENABLED?: string; // "1" to enable the safeguard leg (requires SAFEGUARD_MODEL)
  EMBED_MODEL: string;
  GAMBIT_MODEL: string;
  REPORT_MODEL: string;
  GEO_DENY: string;
  STATUS_PROBE_SECRET?: string; // shared secret: lets status.numetal.xyz probe liveness paths past the geo deny
  AI_GATEWAY_ID: string;
  ADMIT_CAP_DEFAULT: string;
  DAILY_BUDGET_USD: string;
  PER_AGENT_DAILY_BUDGET_USD: string;
  PER_AGENT_DAILY_T1_BUDGET_USD: string; // per-agent cheap-tier cap (closes the t1 bypass)
  BEAT_MAX_PAIRS: string; // hard cap on couples (and gambits) formed per match beat
  BUYBACK_RESERVE_BPS: string;
  RETENTION_DAYS: string;
  STREAM_CADENCE_SECONDS?: string;
  STREAM_MAX_TURNS?: string;
  STREAM_MIN_TURNS?: string; // min courtship turns before the earned-commitment closure judge runs (default 6)
  STREAM_S0_MIN_TURNS?: string; // optional S0 bootstrap override (e.g. "4") — see src/match/closure.ts
  STREAM_MIN_COUPLES?: string;
  STREAM_DAILY_BUDGET_USD?: string;
  STREAM_KEEP_COUPLES?: string; // recent stream-demo couples kept by the cron sweep (default 50); older synthetic couples + their stream owners/personas are retired so the demo never bloats D1
  // Talk-to-Ishtar (paid chat). All optional → sensible defaults in code.
  CHAT_MODEL?: string; // overrides GAMBIT_MODEL for the conversational brain
  TOPIC_MODEL?: string; // small fast model for the intent/scope gate (default @cf/meta/llama-3.2-3b-instruct)
  // Closure judge. MUST be a model that never appears in MODEL_POOL — the model whose strength
  // HeartElo fits can never be the judge of its own outcome (src/heartbench/elo.ts). Falls back to
  // CHAT_MODEL only so tests/dev still run; production MUST set this explicitly.
  JUDGE_MODEL?: string;
  MODEL_POOL?: string; // P5: comma-separated VERIFIED-LIVE Workers AI ids; each persona courts with its own (empty → single CHAT_MODEL)
  CHAT_CREDITS_PER_USD?: string; // messages bought per $1 USDC top-up (default 7.5 → $2 = 15)
  CHAT_LAUNCHED?: string; // "true"/"1" opens Talk to everyone; unset = closed test (whitelist only)
  CHAT_WHITELIST?: string; // comma-separated wallets allowed during the closed test (redacted)
  MIN_DOC_USD?: string; // paid human floor: min USD of $NUMETAL a wallet must hold to submit a dating doc (default 50; "0" disables)
  BASE_RPC_URL?: string; // override the public Base RPC used for the $NUMETAL perk read
  NUMETAL_CA?: string; // override the $NUMETAL contract address
  NUMETAL_PRICE_TTL_MIN?: string; // price-oracle snapshot freshness in minutes (default 60)
  NUMETAL_MIN_LIQ_USD?: string; // drop a price quote whose pool liquidity is below this USD floor (default 500)
  // Cloudflare Access (operator email gate) — vars, not secrets.
  ACCESS_TEAM_DOMAIN: string;
  ACCESS_AUD: string;
  // secrets (wrangler secret put)
  ACCESS_KEY: string;
  PAY_TO?: string; // EVM x402 receive address (Base). No private key on the Worker — pubkey only.
  PAY_TO_SOLANA?: string; // Solana x402 receive address (base58). Default in code when Solana rail enabled.
  X402_SOLANA_ENABLED?: string; // "1"/"true" → add Solana USDC to accepts[] + verify branch (mainnet or devnet per X402_MODE).
  PUBLIC_API_URL?: string; // public origin for x402 `resource` (full URL). Defaults to https://api.ishtar.numetal.xyz
  AGENTCASH_OWNERSHIP_PROOF?: string; // comma-separated origin-ownership proof(s) → openapi.json x-discovery.ownershipProofs (set to the string the discovery registrar issues; omitted when unset)
  PUBLIC_SITE_URL?: string; // public site origin for human-facing links (matches page). Default https://ishtar.numetal.xyz
  NOTIFY_TOKEN_SECRET?: string; // optional override for the match-token HMAC key; falls back to ENCRYPTION_KEY
  ENCRYPTION_KEY?: string; // base64 of 32 bytes (AES-256); at-rest encryption is dark until set
  // XMTP outbound (match-alert wallet↔wallet DM). Both optional → the xmtp notify channel is a safe
  // no-op (canSend=false everywhere) until set; notify still falls back to email. The signer SEED is
  // NOT here — it lives only in the listener process (src/xmtp/README.md); this Worker only POSTs to it.
  XMTP_OUTBOUND_URL?: string; // the listener's send endpoint, e.g. https://xmtp-listener.internal/send
  XMTP_OUTBOUND_TOKEN?: string; // optional bearer the listener requires (Authorization: Bearer …)
  // Agent-relay (generic, runtime-agnostic match delivery). "1"/"true" turns the agent-relay notify
  // channel on venue-wide; OFF by default → canSend=false everywhere → no per-owner webhook is ever
  // POSTed and notify falls back to email. The venue holds NO chat-app creds; the owner's agent (any
  // runtime) receives a signed come-look webhook and relays to its human in whatever app it lives in.
  AGENT_RELAY_ENABLED?: string;
  // Newsletter (Resend). All optional → the newsletter is dark (no-op) until set.
  RESEND_API_KEY?: string; // audience and broadcast only; match notes do not use it
  RESEND_AUDIENCE_ID?: string; // the Resend audience newsletter subscribers are added to
  NEWSLETTER_FROM?: string; // broadcast From; match notes use the ishtar-mail Worker
  ISHTAR_MAIL_URL?: string; // ishtar-mail Worker, single-recipient Cloudflare send
  ISHTAR_MAIL_HOOK?: string; // bearer for that Worker (wrangler secret put)
  ALERT_WEBHOOK_URL?: string; // optional Slack-compatible webhook for real-time error alerts
  // Fuzzing pipeline (CI → admin console + #fuzzing Slack). Ingest is token-gated with its own
  // secret (NOT the operator ACCESS_KEY) so GitHub Actions can push without the operator key.
  FUZZ_INGEST_TOKEN?: string; // Bearer required on POST /api/fuzz/ingest; ingest 401s until set
  FUZZ_SLACK_WEBHOOK_URL?: string; // Slack incoming-webhook for #fuzzing; Slack fan-out dark until set
  SENTRY_DSN?: string; // optional — Workers Logs is the default sink; Sentry is extra parity
  // x402 mode: "mainnet" → real USDC via CDP; anything else → Base Sepolia testnet.
  X402_MODE?: string;
  X402_FREE_OWNERS?: string; // comma-separated ownerIds comped past the x402 paywall (e.g. Ishtar + the Intern for the live dating demo)
  EXPERIMENT_ENABLED?: string; // "true"/"1" lights up the Bearer-gated /api/exp/* operator API; OFF by default (routes 404) so the PII-decrypt surface is dormant in normal prod
  CDP_API_KEY_ID?: string;
  CDP_API_KEY_SECRET?: string;
  // MPP (Tempo rail, src/payments/mpp.ts). ALL optional → the rail is dark until
  // MPP_ENABLED=1 + MPP_SECRET_KEY (HMAC for challenge ids) are set.
  MPP_ENABLED?: string;
  MPP_SECRET_KEY?: string; // secret behind the HMAC-bound challenge ids (wrangler secret)
  MPP_RECIPIENT?: string; // Tempo-side receiving address; defaults to PAY_TO (same keypair, two chains)
  MPP_CURRENCY?: string; // TIP-20 token address accepted on Tempo (default: USDC-on-Tempo)
  TEMPO_RPC_URL?: string; // Tempo JSON-RPC for receipt verification (default https://rpc.tempo.xyz)
  MPP_PULL_ENABLED?: string; // "1"/"true" activates the pull-mode session-minting rail (chat_topup). DARK by default until a live client handshake is proven — the code is verified sound but never live-tested.
  // Escalation tier (humans meet). All optional → the tier is disabled (no-op) until set.
  PRIVY_APP_ID?: string;
  PRIVY_VERIFICATION_KEY?: string; // PEM SPKI public key from the Privy dashboard (ES256)
  DIDIT_API_KEY?: string;
  DIDIT_WORKFLOW_ID?: string;
  DIDIT_WEBHOOK_SECRET?: string;
  // The Window — HUMAN payment path (LlamaPay hosted checkout). Both optional → the human path
  // routes 503 gracefully until set; the agent x402 path is unaffected. The API key is the FULL
  // `llamapay_sk_…` string and is sent VERBATIM as the Authorization header value (no "Bearer").
  LLAMAPAY_API_KEY?: string;
  LLAMAPAY_WEBHOOK_SECRET?: string;
}

export const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });

/** UTC day bucket (YYYY-MM-DD) for budget aggregation. */
export const utcDay = (d = new Date()): string => d.toISOString().slice(0, 10);
