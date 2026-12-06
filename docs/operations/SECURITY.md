# Security

Baseline security is required from v0.1.0.

- Sessions are database-backed, revocable, and represented by secure HTTP-only
  cookies. Only token hashes are stored.
- Passwords use a strong adaptive hash.
- `HouseholdMember` is the authorization boundary for household data.
- Unsafe requests require a trusted origin and CSRF validation.
- Paid capability checks are server-side.
- `INSTANCE_ADMIN_EMAIL` is required in production: only the account matching
  that normalized email at signup becomes the initial instance administrator.
  Outside production, when it is blank, the first registered user becomes
  administrator (in a serializable transaction).
- A production start validates its configuration and refuses to boot when a
  required secret is missing, shorter than 32 characters, still a template
  placeholder, or reused for another purpose. Secrets have no fallbacks.
- Destructive instance-administrator actions require a sign-in within the last
  15 minutes in addition to the administrator flag.
- A household gains a member only when that person accepts an invitation with
  a verified email. Only the owner can invite an administrator.
- The client address is read from `X-Forwarded-For` counting
  `TRUSTED_PROXY_HOPS` entries from the right, so the reverse proxy must append
  to (or overwrite) that header. See [DEPLOYMENT.md](DEPLOYMENT.md).
- TOTP secrets are encrypted at rest and bound to their user. Challenges, time
  steps and recovery codes are single-use under concurrency; enrolment needs
  the current password; changing two-factor state revokes other sessions.
- JSON request bodies are size-capped and statement imports are bounded in
  size, rows, PDF pages and text length.
- Mutations write append-only audit events.
- IP metadata is hashed with a dedicated server secret before persistence.
- Production errors do not expose Prisma errors, stack traces, or secrets.
- Response headers enforce a nonce-based content security policy with
  `'strict-dynamic'` (no inline scripts without the request nonce), HSTS,
  framing and MIME-sniffing protection, strict referrer behavior, and
  restricted browser capabilities. API responses are `no-store` with
  `default-src 'none'`.
- Sign-in enforces an account-targeted lockout layered on the IP rate limit:
  after a configurable number of consecutive failures (`LOGIN_LOCKOUT_THRESHOLD`,
  default 5) the account locks for an escalating, time-based backoff
  (`LOGIN_LOCKOUT_BACKOFF_MINUTES`, default 15/30/60/120 minutes). Locked
  accounts return the same generic error as a wrong password, so the lock
  cannot be used to enumerate accounts. Failures decay after 24 hours, and a
  lock does not apply to a device the account holder has already signed in
  from, so an attacker cannot lock the owner out. A successful sign-in or a completed
  password reset clears the state, and an instance administrator can unlock
  an account early. Lock, unlock, and failed-attempt events are audited and
  surfaced through the admin security-event view.
- Authentication endpoints use PostgreSQL-backed shared rate-limit buckets
  keyed by HMAC values rather than raw identifiers.
- Email-verification and password-reset links use random one-time tokens that
  are hashed at rest and claimed atomically. Request endpoints respond the same
  whether or not the address exists. Password reset revokes every active user
  session.
- Users can list and revoke their other active sessions.
- Budget account IBANs and account references are reduced to masked suffixes
  before persistence. Analyze only suggests a statement account when the
  masked reference comes from an explicit statement account field and uniquely
  matches within the active household. Counterparty and transaction-text IBANs
  never drive suggestions.
- Account deletion is soft and household-scoped. Active planned-flow references
  block deletion; Analyze imports and actual transactions retain their links to
  soft-deleted accounts for historical integrity.
- CI installs from the lockfile, runs the dependency audit,
  rejects any unsafe API handler without an explicit trusted-origin
  check, and pins third-party GitHub Actions to immutable verified commits.
- Dependabot monitors npm, GitHub Actions, and Docker dependencies weekly.
- Platform settings require the persisted `instanceAdmin` flag server-side.
  Non-administrators receive an explicit access-denied page instead of a
  server-component exception.
- User activation and administrator-role changes are audited, revoke sessions
  when a user is deactivated, prevent current-user self-lockout, and preserve
  at least one active platform administrator.
- Platform database reset requires instance-administrator access, the current
  administrator password, and the exact `RESET PLATFORM DATABASE` confirmation.
  It preserves that administrator, the current session, and the append-only
  audit history, then writes a new post-reset audit event.
- Platform backups are compressed and sealed with AES-256-GCM under
  `PLATFORM_BACKUP_ENCRYPTION_KEY` before they leave the application, and
  additionally request server-side encryption from the bucket. They contain
  password hashes and encrypted two-factor secrets, so the bucket must still be
  private and the key must be stored apart from it.
- User-backup and audit-log exports emit security audit events. Audit-log CSV
  export is instance-administrator-only and capped at the newest 50,000 events.

Public deployment runbooks cover the threat model, privacy, incident response,
backup/restore, secret rotation, and deployment checks. An independent security
review remains an operator gate before public exposure.

## Accepted (non-reachable) vulnerabilities

None. `.trivyignore` is empty; any future entry must record its justification
and a review date here.
