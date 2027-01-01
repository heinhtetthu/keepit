# Authentication

## Signing in

People always sign in with their **email address**. Usernames are only labels in a
workspace's user list (they are unique per workspace, so they cannot identify a
person across workspaces) and are never accepted at sign-in.

Ways to sign in:

* **Email and password** (`POST /api/v1/auth/login`). Passwords are hashed with
  Argon2id (`passlib[argon2]`); new passwords need at least 10 characters. The
  sign-in page remembers the last email used on that device (never the password).
* **Authenticator (MFA):** when enrolled, the sign-in also asks for a six-digit
  code or a one-time recovery code. After five wrong codes sign-in pauses for 15
  minutes, after twenty for a day (`mfa.verify_limited`). Codes only count once
  the password was right; resetting the password ends the pause.
  With `REQUIRE_ADMIN_MFA=true`, workspace admins cannot sign in with a password
  until they have one. Keepit staff can switch that rule off for one workspace in
  the platform console (`workspaces.admin_mfa_required`, on by default); it is
  written to the workspace's activity log, and authenticators already set up keep
  working. The platform console itself always needs one (`PLATFORM_ADMIN_MFA`).
* **Passkeys** (WebAuthn: Touch ID, Windows Hello, security keys), added under
  *Settings → Password & security*.
* **Sign in with Microsoft 365** (Pro, per workspace). A workspace admin connects
  their own Entra app under *Settings → Single sign-on*
  (`app/services/sso.py`). On the sign-in page a person types their work email and
  chooses *Sign in with Microsoft*
  (`/api/v1/auth/sso/microsoft/start?email=…`), or opens the workspace's own sign-in
  link (`?workspace=<slug>`). Only people who already have an active user with the
  same email can sign in; Microsoft never creates accounts. The workspace must be
  open, on Pro, and have SSO turned on and fully set up. The session stays in that
  workspace: its admins run the tenant, so it cannot switch to or create another
  workspace, or add a passkey (`require_personal_session` in `app/api/deps.py`;
  how a session began is kept in `auth_sessions.method`).

## Sessions and tokens

| Token | Lifetime | Where |
|---|---|---|
| Access token (JWT) | 15 minutes (`ACCESS_TOKEN_EXPIRE_MINUTES`) | The web app keeps it in `localStorage` and sends `Authorization: Bearer …` |
| Refresh token | 7 days (`REFRESH_TOKEN_EXPIRE_DAYS`) | `httponly`, `samesite=strict` cookie limited to `/api/v1/auth` |

The web app refreshes the access token on a 401 (`apps/web/src/lib/api.ts`).
Refresh tokens rotate; see [hardening.md](hardening.md) for reuse detection. A
password, username or access change bumps the user's session version, which signs
them out everywhere.

## One person, several workspaces

A person has a user row in each workspace they belong to. Rows with the same email
and password hash are one person (`app/services/identity.py`): the password, MFA,
theme and email language are shared, and `sync_identity` copies changes to every row. A row with a
different authenticator keeps it, and can only be opened by signing in to it. When one
email belongs to several workspaces, sign-in asks which one to open; the account
menu switches between them and can create a new workspace on the Free plan.

## Sign-up, invitations and resets

* **Sign-up** (`app/services/signup.py`): two short steps (company and your name,
  then email and password) beside a live preview of the workspace. A confirmation
  link (24 hours) creates the workspace with that person as its owner.
* **Terms:** sign-up requires ticking that the person accepts the Terms of Service
  (`/terms`) and Privacy Policy (`/privacy`); both links open in a new tab. The form
  sends the version it showed (`terms_version`, `LEGAL_VERSION` in
  `apps/web/src/pages/legal/content.ts`: the date, or `date.N` for a second change that day); a stale version is refused, and the
  accepted version and time are kept on the sign-up, on the workspace
  (`workspaces.terms_version`, `terms_accepted_at`) and in its activity log.
  `app/core/legal.py` holds the current version; `tests/test_legal.py` keeps the
  two equal. Change the version in both when the text changes.
* **After signing in:** a signed-out visitor who opens an app page goes to
  `/login?next=<page>` and returns there once signed in (same-site paths only).
  Unknown addresses show the 404 page instead of the sign-in page, and so does any
  page a signed-in person has no permission for (including `/platform` for customers).
* **Invitations:** every user an administrator adds gets an email link to choose
  their own password (there is no password field when adding someone); it lasts
  7 days (`INVITE_LINK_TTL_DAYS`). Someone who already uses Keepit in another
  workspace accepts with the password they already have. The email goes out through
  the workspace's own sender if it has one; the link cannot reset a password.
* **Who gets email:** only people who have joined. Until someone accepts their
  invitation they get the invitation and nothing else: no password reset link and
  no alerts.
* **Password reset:** *Forgot password* emails a single-use link that lasts 30
  minutes and signs the person out everywhere once used. It is always sent by
  Keepit's own sender (the console's Global settings › Email, else `RESEND_*`), so a
  workspace's admins cannot read it. Without that sender, resets are only logged.
  A reset also removes the person's passkeys.
* **Server-side reset** for an operator: `python -m app.tools.reset_password <email>`
  prints a temporary password.

## Platform admins (Keepit staff)

Platform admins sign in on the same page and land in the platform console
(`/platform`). They never belong to customer workspaces; support visits use a
private stand-in user (`keepit-support-…@example.com`) that is hidden from customer
lists. The first admin is created with `python -m app.tools.create_platform_admin`
and becomes the **Keepit owner**, who invites and manages the other platform admins
under *Console → Platform admins*.
