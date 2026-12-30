# Security policy

## Reporting a vulnerability

Please don't open a public issue. Email the maintainer or use GitHub's **Report a vulnerability** (Security → Advisories) on this repository. Include steps to reproduce and the affected version or commit. We aim to reply within 3 working days.

## How Keepit protects data

| Area | Measure |
|---|---|
| Authorization | Permission checks on every endpoint. Separate Assets/Records levels with View/Edit per record type ([docs/permissions.md](docs/permissions.md)). Only system administrators can change access. |
| Database | PostgreSQL **row-level security** on renewal records. The API and worker connect as `keepit_app` (no superuser, no RLS bypass, no DDL, cannot delete audit rows) ([docs/row-level-security.md](docs/row-level-security.md)). |
| Authentication | Argon2 password hashing; short-lived access tokens with rotating, reuse-detecting refresh sessions; TOTP MFA with recovery codes; passkeys (WebAuthn); single-use 30-minute reset links, always from Keepit's own sender; login and reset rate limits, and a pause after 5 wrong authenticator codes (15 minutes) or 20 (a day). A Microsoft sign-in stays inside the workspace whose tenant vouched for the person. |
| API tokens | Only their SHA-256 hash is stored. Shown once, revocable, and they act with the owner's permissions. They cannot switch workspace, create tokens or passkeys, or open the platform console. |
| Secrets at rest | Bot tokens, protected fields and the AI key are encrypted with Fernet (`DATA_ENCRYPTION_KEYS`, rotatable). Backups are encrypted. |
| Audit | Every mutation is logged with a tamper-evident integrity chain. The app role can't delete audit rows. |
| Uploads | Allow-list of types. Documents (10 MB) are checked by extension and, for PDFs and images, by file signature; text and Office files by extension only. Profile photos, logos, favicons (512 KB), payment slips (5 MB) and QR codes (2 MB) are identified by their contents and stored as that type. All are served with `nosniff`; documents, photos and branding also with `Content-Security-Policy: sandbox`. SVGs containing script are rejected. |
| Web | Strict CSP (`script-src 'self'`), `X-Frame-Options: DENY`, no inline scripts, `SameSite=Strict` httpOnly refresh cookie, origin checks on auth endpoints. |
| Outbound calls | The AI provider must be https (local http only when `AI_ALLOW_LOCAL_PROVIDER=true`). Provider errors are never echoed back. The server's AI key is only sent to `AI_BASE_URL`, and a saved key only to the provider it was entered for. |
| Production guard-rails | With `DEPLOYMENT_ENV=production` the API refuses weak keys, default database passwords, non-https URLs and wildcard hosts. |

## Automated checks (CI)

`pip-audit`, `bandit`, `pnpm audit`, gitleaks secret scanning and Trivy file-system/config scanning run on every push and every week. API tests run both normally and as the RLS-restricted role. Browser smoke tests check the security headers and session handling.
