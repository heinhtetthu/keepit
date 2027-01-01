# Changelog

## 3.34.0 - 2027-01-01

### Added
* **Country in the employees bulk edit:** tick several employees and set their country, next to business unit and department. Countries your employees already have come first in the list.

### Changed
* The bar for ticked employees uses the full width: one row on a computer, and one line for each choice on a phone.

## 3.33.1 - 2027-01-01

### Fixed
- Settings > Lists: dragging a location or region could get stuck until the page was refreshed, when the browser did not report that the mouse was let go. The drag now always ends, and an unfinished one never blocks the next.

## 3.33.0 - 2027-01-01

Drag locations and regions into place, and nothing covers the page buttons any more.

### Added
* **Drag locations and regions** in Settings > Lists by the handle on the left: drop one on another to put it inside, between two to change the order, or drag it left to take it out. Ticked ones move together. It works with a finger and with the arrow keys too. Assets and employees follow, as with Move to.
* **Duplicate** in the menu of a location or region copies it with everything inside it and lets you type the new name. Assets and employees stay where they are. **Move out of** takes one out of the place it is in.
* API: `POST /reference/{kind}/duplicate`, and `before_id` in `POST /reference/{kind}/move` for the position.

### Changed
* Settings > Lists: the list is chosen from a dropdown at the top, and the list itself uses the whole width.
* **Ask Keepit** opens from the top bar on computers too, as it did on phones. The floating button in the corner covered the next-page button of tables.
* On an employee's page, "Bought for" is now "Total purchase cost", of the assets the person holds now.

## 3.32.0 - 2027-01-01

Choose which Telegram bot sends the database copies.

### Added
* **Bot that sends it** in Settings > Your data > Send a copy to Telegram: pick any bot of the workspace, also one used only for these files. Administrators no longer need to be connected to it in Notifications, only to press Start in it once.

### Changed
* Only the chosen bot sends the file. If it is removed or switched off, nothing is sent and the owner gets an email. A schedule saved before keeps using the bot it used until now.
* API: `/workspace/export-schedule` has `bot_id` and `bots`.

## 3.31.0 - 2027-01-01

Editors manage their own Telegram bots, and see only the ones meant for them.

### Added
* **Editors can add Telegram bots** and edit or remove the ones they added.
* **Who else sees this bot** in Edit bot: managers and administrators share a bot with the people they choose. The list shows who added each bot and who it is shared with.

### Changed
* Viewers and Editors no longer see every bot: only the ones they added, the ones shared with them, and the ones connected to their own Telegram account. Managers, workspace admins and system administrators still see all of them. Bots that exist already have no "added by", so share them with the Editors who need them.
* API: `/reminders/bots` returns `added_by`, `shared_with`, `can_edit`, `can_delete` and `can_share`, and takes `shared_with`; new permission `bot.create`.

### Fixed
* **Send test** showed every recipient's button as sending. Only the one you clicked does now. The message always went to that one person only.

## 3.30.0 - 2027-01-01

The workspace owner can take the whole workspace as an SQL file, and have it sent to administrators on Telegram.

### Added
* **SQL file** in Settings > Your data: the whole workspace, ready to load into an empty PostgreSQL database. It includes the activity log, Trash and the values of Secret fields, so downloading it asks for your password. The ZIP is still there.
* **Send a copy to Telegram** (Pro): the SQL file goes to the system administrators you choose every day, week or month, in a ZIP locked with a password you set. **Send now** sends one at once. If a copy can't be sent, the owner gets an email.

### Changed
* A download that is refused now says why, instead of a general error.
* API: `POST /workspace/exports` takes `kind` (`zip` or `sql`); new `POST /workspace/exports/{id}/download`, `GET` and `PUT /workspace/export-schedule` and `POST /workspace/export-schedule/send`.

## 3.29.0 - 2027-01-01

The front page is in Burmese too, and a language choice stays with one person on one device.

### Added
* **Language menu on the front page**, behind a globe icon at the top on computers, tablets and phones. The whole page is translated; the tour's screens, the clips and the legal pages stay in English.
* **Emails to you** in Settings > Appearance: the language of the emails Keepit sends you, English unless you change it.

### Changed
* The front page menu shows which section you are in, on computers and phones. Smaller laptops and tablets use the menu button, so the longer Burmese labels fit.
* **The language is only for you, on the device you are using.** It no longer follows your account to other devices, and the next person on the same device does not get it. Everyone starts in English, and signing out brings the screen back to English. If you chose Burmese before, choose it once more on each device.
* A new workspace always starts in English, whatever language its owner signed up in. Admins can change it in Settings > General.
* Links in emails no longer change the language of the page they open.
* API: the guide and the assistant answer in the language of the `X-Language` header, English without it. `POST /auth/signup/confirm` no longer takes `language`.

## 3.28.0 - 2027-01-01

The front page shows Keepit's languages.

### Added
* **Languages** on the front page: switch the same screen between English and Burmese, and read what follows a person's language and what stays in English.
* A question about languages under *Questions* on the front page.

### Changed
* The front page says that a person's language, like their light or dark theme, follows them to every workspace.

## 3.27.0 - 2027-01-01

Emails, the bell, Telegram messages, the guide and the assistant speak Burmese too.

### Added
* **Emails** (sign-up, invitations, password reset, billing, exports, closing a workspace) arrive in the reader's own language, and their links open Keepit in that language.
* **Workspace language** in Settings > General: the language of Telegram messages, and of invitations to people who are new to Keepit. Existing workspaces stay in English until an admin changes it; a workspace created in Burmese starts in Burmese.
* **Telegram:** the standard renewal message and the daily asset digest in the workspace language. Messages you wrote yourself are sent exactly as you wrote them.
* **The bell** shows its notifications in your language, older ones included.
* **The guide** in Burmese, all topics.
* **The assistant** understands questions in Burmese and answers in Burmese, with or without AI.

PDF and CSV files, the release notes, the front page, the legal pages and everything for Keepit staff stay in English.

### Fixed
* In the assistant's answers about assets, names are links to the asset, and dates stay on one line.
* The guide described a few buttons by their old names (Views, My downloads, Show archived, New chat).

## 3.26.0 - 2027-01-01

Keepit is available in Burmese. Pick it under Settings > Appearance > Language, or at the bottom of the sign-in page.

### Added
* **Burmese (မြန်မာ)** for the whole app: settings, users and roles, record types, reports, notifications, activity log, trash, imports, sign-in, sign-up, invitations and password reset join the everyday pages. The choice is yours alone and follows you to every workspace.
* Language choice on the sign-in, sign-up, invitation and password pages. The one you pick there is saved to your account when you sign in.
* Error messages, system checks, activity descriptions, access explanations and report headings from the server are shown in Burmese too.

Still in English for now: the guide's topics, emails, Telegram messages, the assistant's answers, PDF and CSV files, and the release notes. The front page, terms, privacy policy and the Keepit staff console stay in English.

### Fixed
* The example on the sign-in page counted more automatic renewals than there were renewals.
* Settings > Spec values lists field names as "Screen Size", not "screenSize".
* On a record type card, the edit and delete buttons no longer slide out of a narrow card.

## 3.25.0 - 2026-12-31

The everyday pages are ready in Burmese. The language choice stays hidden until the remaining pages (settings, users, reports, sign-in) are translated too.

### Added
* Burmese for the menus, Home, search, Inbox and tasks, assets, IT logs, documents, employees, shared accounts, records, renewals and reminders, with their tables, filters and forms. Technical terms such as Asset, License, Warranty and Workspace stay in English, and nothing people typed is changed.
* Dates are written in Burmese (31 ဒီဇင်ဘာ 2026) in every browser, with the digits 1, 2, 3.

### Changed
* The expiry column in record lists is wider, so the date is no longer cut short.

### Fixed
* On phones, the title and the numbers at the top of Reminders are no longer cut short.
* A reminder one day ahead is called "1 day before", not "1 days before".

## 3.24.0 - 2026-12-31

Burmese text looks right everywhere, and the groundwork for using Keepit in other languages.

### Added
* **Burmese font:** Burmese names and notes use the same clear font on every device, at a weight that matches the English next to them.
* Groundwork for more languages: each person's language is saved on their account and is the same in every workspace. Keepit is still in English; the choice appears in Settings once a translation is complete.
* API: `PUT /users/me/preferences` accepts `language` and changes only what is sent; `GET /auth/me` returns it.

### Fixed
* **PDF reports and receipts** print Burmese properly instead of black boxes. Long Burmese text wraps between syllables.
* Marks above and below Burmese letters are no longer shaved off where a name is cut short with "…".

## 3.23.1 - 2026-12-31

### Changed
* **404 page everywhere:** a page you have no permission for now looks the same as an address that does not exist, instead of "Access denied", "This page is for Keepit staff" or being sent elsewhere without a word. This covers the platform console, settings sections, reports, and assets, employees, shared accounts and records that are missing or not yours to see.
* The 404 page links only to pages you can open.

### Fixed
* An item page that could not load because of the connection says so and offers **Try again**, instead of "not found". A wrong workspace address in the platform console no longer loads forever.

## 3.23.0 - 2026-12-31

Keepit staff decide per workspace whether admins need an authenticator, and people who have not joined yet get no email but their invitation.

### Added
* **Platform console:** each workspace shows whether its admins must use an authenticator app, and which people have one. **Turn off** (or **Require**) changes it, with a reason the customer sees in their activity log. Authenticators people already set up keep working.

### Changed
* An admin who is refused for having no authenticator is told so in plain words. If they belong to another workspace that does not ask for one, they are signed in there.
* Switching to a workspace that requires an authenticator needs one, the same as signing in to it.
* API: `POST /platform/workspaces/{id}/admin-mfa`.

### Fixed
* **Forgot password** no longer emails a reset link to someone who was invited but has not joined, and such a link no longer accepts the invitation. Export notices follow the same rule.

## 3.22.1 - 2026-12-31

### Changed
* **Landing page:** product screens no longer sit in a pretend browser window. They are shown as they are, on a card like the ones in the app, with a flat block of the brand colour behind it. The sign-in and sign-up pages lose the pretend window bar too.

## 3.22.0 - 2026-12-31

Find assets and people by their history, say why an asset was written off, and put locations and regions in layers.

### Added
* **Asset filters:** times assigned, repairs, maintenance checks and borrows, each with None, 1, 2, 3 or 5 or more, or your own range. The same numbers can be shown as columns and sorted.
* **Employee filters:** times assigned the same asset type (for everyone who had more than one laptop, for example), asset types they had, times assigned, assets they have now, license seats and region, also as columns.
* **Write-off reasons:** writing off an asset asks what happened (Broken, Lost, Stolen, Given away, Traded in, Sold, Recycled, Too old, or your own), the date and a note. The reason shows on the asset, in the list, in reports and as a filter. It can be changed later, and **Bring back into use** undoes the write-off.
* **Layers for locations and regions:** Head Office > IT Cabinet > First drawer, India > Kolkata, as deep as you need. Filtering by a place includes everything inside it.

### Changed
* **Settings > Lists** is redesigned: one list at a time, with search, how many assets, employees or repairs use each value, adding inside a place, renaming by clicking, moving one or many, and pasting many lines at once.
* Renaming or moving a location or region updates the assets and employees that use it.
* Regions are picked in the employee form.
* API: `reference` items have `parent_id` and `path`, with `/reference/{kind}/usage` and `/reference/{kind}/move`; retiring takes `write_off_reason`, `write_off_note` and `written_off_on`; `/employees/stats` gives the numbers behind the employee filters.

### Fixed
* Deleting a region failed with a server error.

## 3.21.0 - 2026-12-31

Mark a broken asset before it is sent for repair.

### Added
* **Repair Needed** condition: for an asset that is broken but not out for repair. Set it from the asset's menu (**Mark repair needed**, **Mark as working**) or in bulk edit. It cannot be lent, does not count as available, and has its own tab on the asset list. Logging a repair moves it to In Repair as before.

## 3.20.0 - 2026-12-31

A shared account can have several responsible people.

### Added
* **Responsible people:** add as many employees as you need to a shared account. The people already set are kept. The list, filter and search cover all of them.
* **Several accounts at once:** tick accounts, pick a person, then **Add** them to the people already responsible or **Replace all**.

### Changed
* **Offboarding** shows who else looks after each account. The person you choose takes the leaver's place and the others stay. If you choose nobody, the leaver is taken off the accounts others still look after.
* **Nobody responsible** lists accounts where no one who still works here is responsible.
* API: `responsible_ids` and `responsible` (a list) replace `responsible_id`, `responsible_name` and `responsible_active` on shared accounts; hand-over takes `responsible_ids` and `replace`.

## 3.19.0 - 2026-12-31

Licenses can belong to shared accounts such as hr@ and finance@, not only to employees.

### Added
* **Shared accounts** next to the employee directory: name, address, business unit and the person responsible. They are not counted as employees.
* **Needs its own license:** say which accounts need one. The list shows which have a license, which still need one and which work without. **Assign a license** on an account gives it a free one.
* Shared accounts can be picked wherever a license holder is chosen, marked *Shared*, and are matched by **Paste a list**. They show in search and in Create.
* **Typed holders** such as "hr@…" on existing licenses can be linked to shared accounts in one go, with their history.
* **Offboarding** names the shared accounts the person looks after and hands them to someone else. An employee's page shows what they look after.

### Changed
* Picking a holder on a license record fills in their email address and, when they have only one, their business unit.
* An employee can no longer be given the name or address of a shared account.

## 3.18.1 - 2026-12-31

License records open calmly too, and the landing page shows today's Keepit.

### Changed
* **Reassign and Swap on license records** open with the list closed, like Assign and Reassign on assets.
* **Landing page:** every screen and clip is retaken with the current app, and the numbered markers and example figures match them. The tour has two new stops, Inbox and One person, and the features show comments with tasks and adding a batch of licenses.
* The showcase workspace behind those pictures has people and offices from many countries and keeps its costs in USD.

### Fixed
* Search no longer says "No matches" for a moment while you are still typing.
* The sample-data tool could stop halfway when a made-up task was finished before it was created.

## 3.18.0 - 2026-12-31

Unassign has its own button, comments can be answered one by one, and finished tasks stay in view.

### Added
* **Unassign button** on an asset that has a holder, on each asset an employee holds, and in the row menu of the Assets list. It asks for the return date and, if you like, where the asset is kept now.
* **Reply** under every comment. Replies stay together under the comment they answer, and the people you answer are told that you replied. Deleting a comment keeps other people's replies.
* **Completed tasks** are listed under the open ones in a Discussion, newest first, with who finished each one and when.

### Changed
* Assign and Reassign open with the employee list closed. Reassign only changes the holder.
* The sample conversations in the demo workspace use replies.

## 3.17.0 - 2026-12-31

The demo workspace shows the newer features at work.

### Added
* **Demo data for teamwork:** seven made-up colleagues with different access, four teams, about 75 comments with mentions, 47 tasks (open, in progress, overdue and done), 58 documents as real PDFs (invoices, warranty cards, repair reports, agreements, hand-over forms, policies) linked to assets, employees and records, and a batch of licences added together where bulk add is on. `python -m app.sample_data --add` adds it to a workspace that is already filled, without removing or changing anything in it; a fresh fill and the showcase workspace include it.
* `--reset` also removes the documents the sample colleagues uploaded, with their files. Documents from anyone else stay.

### Fixed
* A test now fails when the version changes without `pnpm gen:api`, which used to show up only in CI.

## 3.16.0 - 2026-12-31

Works properly on phones, puts mentions and tasks in one Inbox, answers clicks at once, links one document to many items, and shows everything deleted in Trash.

### Added
* **Inbox** replaces the Tasks page: every message that mentions you or a team you are in, next to your tasks. Unread messages are marked, opening one marks it read (under the bell too), and the sidebar number counts unread mentions plus open tasks. Old Tasks links still work.
* **Link one document to many assets and employees:** the upload and edit forms on Documents, asset and employee pages have Assets and Employees pickers. Uploading from an asset or employee links it automatically; add the others the invoice covers in the same form.
* **Bulk add per record type:** a switch on Record types. Types that already track licence holders start with it on, every other type with it off. Only types with an employee field can have it.

### Changed
* **No sidebar on phones and tablets:** More in the tab bar opens every page from the bottom of the screen, and the list scrolls. The platform console now has the same tab bar. On phones, notifications, recently viewed, the account menu, sort, columns and row menus also come up from the bottom; swipe down to close.
* **Phones and tablets:** employee, record, renewal, sign-in and console pages are laid out again for small screens. Record tables keep readable columns and scroll sideways, search has its own row, the pager fits, menus and notifications stay on screen, dialogs fit, and Ask Keepit moved to the top bar so it no longer covers lists.
* **Full width:** Inbox (Tasks), the console's Global settings and Your account use the whole page like everything else.
* **Default currency** is filled in for asset costs, repairs and record costs. An existing item keeps its own currency.
* **Clicks show at once:** switches, deletes, restores, archiving, tasks, comments, notifications and list views change on screen before the server answers, and go back with a message if it refuses.
* **Speed:** lists, imports and bulk actions run a fixed number of queries however many rows they touch; 19 indexes cover the columns lists search and sort by; settings and lists that rarely change are cached; images below the fold load when needed.

### Fixed
* On small screens the Employees title and icon are no longer covered by Directory, Business units and Departments.
* **Trash** (Audit log › Trash) lists deleted assets, documents and borrow entries as well as records, with Restore for each. Restoring a document no longer fails.
* **Password reset** no longer says "expired" when the password was in fact changed by a double click. An expired, replaced or already used link each says so.
* The cards under "Add to …" are no longer cut off at the top on hover.
* Sign in with Microsoft works on servers that have a Keepit staff workspace; it used to say it was not set up.
* Renewal, seat and record costs can no longer be negative, also in imports.

### Security
* **Password reset links** always come from Keepit's own sender, never a workspace's Resend account, whose admins could read them. An invitation link can no longer be used to reset a password, and a reset keeps each workspace's authenticator and removes saved passkeys.
* **Sign in with Microsoft** opens only the workspace whose company runs it. Switching to another workspace, creating one or adding a passkey needs a sign-in with your own password or passkey. API tokens cannot do these either, nor create more tokens or open the platform console. People signed in during this update sign in once more before they can switch.
* **Support visits:** the stand-in account cannot sign in by any other route, and only an open visit leads back to the console.
* **Authenticator codes:** five wrong codes pause sign-in for 15 minutes, twenty for a day. Resetting the password ends the pause. Guessing the current password when changing it is limited too.
* **Uploads:** profile photos, payment slips, payment QR codes, logos and favicons are checked by their contents, not the type the browser claims.
* **AI keys:** the server's key is only sent to the server's own provider, and a saved key only to the provider it was entered for. Changing provider asks for a key again.
* **Limits:** requests sent at the same moment can no longer pass a Free limit together or leave two payments waiting for review. Restoring from Trash and duplicating a record count towards the Free limits. Limits per visitor ignore a forged `X-Forwarded-For`.

## 3.15.0 - 2026-12-30

Comments, mentions and tasks on every item, uploads where you need them, records in batches, and clearer history.

### Added
* **Comments and mentions:** assets, employees, records and documents have a Discussion. Type `@` to mention a person or a team; they are notified under the bell, with a link to the item. Only people who can open the item are notified, and you are told who was not.
* **Tasks:** ask a person or a team to update, add, delete or review something, with a due date. Tasks show on the item and on the new **Tasks** page (For me, I asked for, All open, Done), with the number waiting for you in the sidebar. The person who asked is told when it is done.
* **Settings › Teams:** groups you can mention or give a task to. Being in a team does not change anyone's access.
* **Add several records at once:** adding a record now asks for one or several. For several, fill in what they share once, then pair each one with its holder: pick people row by row, tick many, or paste names or emails (with licence keys in a second column). Up to 200 are saved together, or none if something is wrong.
* **Upload from the item:** Upload on asset and employee pages, Upload documents in their lists' row menus and on records, and drag and drop on every Documents tab. Several files at a time.

### Changed
* **Asset assignments, repairs, maintenance and borrows** are cards that open for the details, with Expand all and a summary on top. Assignments show who holds it, for how long, and who had it longest.
* **Employee pages** show held assets, borrows, licence seats and documents as cards, and have a new Assignment history tab with everything the person had before.
* **Record pages** group Who had it, Renewals, Documents, Discussion and Activity in tabs.
* The full export includes teams, comments and tasks.

### Fixed
* The demo-data and showcase generators no longer stop on a new workspace that already has the starter asset types.

## 3.14.0 - 2026-12-20

Clickable seat holders and complete repair, maintenance and borrow logs on the asset page.

### Changed
* **Licence pages:** the seat holder and every name under Who had it link to that employee, opening on their License seats tab. Employee fields on other record types link to the person too. Employee pages open the tab named in the address (`?tab=seats`, `?tab=borrows`).
* **Asset page › Repairs:** a summary (repairs, open now, money spent, last repair) and a timeline showing every field of each repair: date, days open so far, issue, status, who repaired it, warranty, cost or "No charge", notes, loaners still out and when it was logged. Filter by In progress or Complete.
* **Asset page › Maintenance:** a summary (checks, last check, body condition, open findings) and each check with asset status, operating system, body condition, the checklist with findings first (Show all for the rest), component notes and general notes.
* **Asset page › Borrows:** a summary (times lent, out now, usual loan length, returned late) and each loan with the borrower (linked to the employee), email, repair-loaner badge, borrowed, due and returned dates, days out, overdue or late status, notes and a Return button that asks for the return date and condition.

## 3.13.1 - 2026-12-19

### Fixed
* The demo-data generator runs on a production server: it calls the API by a host name production accepts (the first of `ALLOWED_HOSTS`) instead of being refused with "Invalid host header".
* On a workspace with no default currency, the generator sets MMK before adding costs and exchange rates, so the rates no longer fail with "USD is the default currency".

## 3.13.0 - 2026-12-19

Richer demo data, friendlier Settings › Your data and System health, invitations only when adding users, and a cleaner staff console.

### Added
* `python -m app.sample_data --reset` refills the demo workspace with hundreds of consistent rows: 260 employees with Myanmar names, about 430 assets whose brands, models, specs and serials match real products, their assignment, repair, maintenance and loan history, spec templates and values for every asset type, and records for the existing record types (subscriptions at real list prices, company domains, Microsoft 365 licences tied to real employees with seat moves after resignations, vehicles, and BitLocker keys for the Windows laptops in service). Renewal history, exchange rates, report jobs, custom roles, reminder messages and saved views are filled too; every column has data except documents. See [docs/development.md](docs/development.md#demo-data).

### Changed
* **Settings › Your data** opens with what the workspace holds (click a number to open the list), follows the export through Requested, Building and Ready with a countdown to when the download expires, shows what's inside the ZIP and what is left out on purpose, folds earlier exports away, and explains closing as a three-step timeline.
* **Settings › System health** shows a score of the checks that work, filter chips (Needs attention, Working, Off), and checks you can open for what to do and a link to fix it, worst first. Security and recovery is now a row of status tiles (environment, encryption, last backup, last restore test), a fold-out list of warnings and an audit-trail integrity bar.
* **Adding a user** always sends an invitation: the Password (optional) field is gone, because the person may already use Keepit elsewhere and the email link lets them choose their own password. The API no longer accepts a password when creating a user; an administrator can still reset one from Edit.
* **Console › Workspaces**: four summary cards (customers with the Pro/Free split, paid this year, Pro renewing in 30 days, needs action), filter tabs with counts, search, sorting, and rows with Pro time left and usage at a glance.
* **Console › workspace details**: a header card with the plan's time left, the main actions up front and the rest in a menu, usage meters against the Free limits, and tabs for admins, payments, support visits and a searchable activity timeline.
* **Console › Plans & payment**: the Pro price as a headline with a change form that previews the percentage change and a price timeline; Free limits with plus/minus steppers, reset to default and a save bar; payment methods as cards with their QR code and a switch to show or hide each one.

## 3.12.5 - 2026-12-19

### Fixed
* System health said "No backup recorded yet" on a Linux server although backups were running: the backups folder was readable only by the backup service, so the API could not read its status. The folder can now be passed through by the API (not listed), `status.json` is readable, and the encrypted backups stay readable only by the backup service.
* System health and the security warnings counted the accounts Keepit staff use for support visits as the workspace's administrators (for example "1 of 2 system administrators use an authenticator"). Only the workspace's own administrators count now.

## 3.12.4 - 2026-12-19

### Fixed
* On a fresh install the backup service started before the API had created the tables, so the first backup was of an empty database and its restore check failed. It now waits for the API to be healthy.

## 3.12.3 - 2026-12-19

The DigitalOcean setup now starts at $14.40 a month: one 1 vCPU / 2 GB droplet with weekly backups.

### Changed
* `deploy/digitalocean/env.production.example` is sized for a 1 vCPU / 2 GB droplet (`WEB_CONCURRENCY=1`, `DB_MAX_OVERFLOW=5`) and keeps documents on the droplet (`STORAGE_BACKEND=local`). Spaces settings are commented out, so nothing needs filling in for them.
* Off-site backups to Spaces moved to an optional `deploy/digitalocean/compose.offsite.yml`, added to `COMPOSE_FILE` only when you use Spaces. Before, the production Compose file refused to start without Spaces keys.
* [docs/digitalocean.md](docs/digitalocean.md) rewritten for the $14.40 plan, with the monthly cost, what the droplet backups cover, and Spaces and a bigger droplet as later steps.

## 3.12.2 - 2026-12-19

### Fixed
* The DigitalOcean deploy script no longer mistakes the `<...>` in the settings file's comments for a setting left to fill in, which stopped every deploy.

## 3.12.1 - 2026-12-19

A ready-made setup for going live on one DigitalOcean droplet.

### Added
* `deploy/digitalocean/`: a production Compose file with Caddy for automatic HTTPS (only Caddy is reachable from the internet), a settings template that lists everything to fill in, a one-time droplet setup script (firewall, security updates, fail2ban, swap, SSH keys only) and a deploy script that refuses placeholders, backs up first and checks the site afterwards.
* **Off-site backups:** a copy of the encrypted daily backups goes to a DigitalOcean Spaces bucket every six hours and is kept 35 days there. It only copies, so losing the droplet never removes them.
* Production logs are capped at 100 MB per service, and admins must use an authenticator by default.
* [docs/digitalocean.md](docs/digitalocean.md): the whole go-live, step by step.

## 3.12.0 - 2026-12-19

Your data, your call: the workspace owner can take everything out, or close the workspace, without writing to us.

### Added
* **Export all data** in Settings › Your data (owner only, on every plan). The worker builds one ZIP with every asset, employee, record and document as CSV and JSON, plus every uploaded file, keeps it encrypted, and emails the owner when it is ready. It can be downloaded for 7 days. Passwords, security keys, API tokens and Secret field values are left out.
* **Close workspace** in Settings › Your data. The owner types the workspace name and their password; the workspace closes at once for everyone and reminders stop. For 30 days the owner can still sign in to reopen it or download an export; admins get a reminder three days before the end, then the billing worker deletes the workspace and its files for good. Receipt lines of approved payments are kept in the staff activity log (migration `0023`).
* The platform console shows closed workspaces (a count, a filter and the deletion date), and **Reactivate** also cancels a closure.
* A "Can we take our data with us?" answer in the landing page FAQ, a guide topic, and [docs/your-data.md](docs/your-data.md).

### Changed
* The Terms of Service and Privacy Policy now describe self-service export and closure instead of asking us by email. Their version is now `2026-12-19.2`; new sign-ups accept this one, and workspaces that signed up earlier keep the version they accepted.

## 3.11.0 - 2026-12-19

Sign-in and sign-up people want to use, published terms, and limits that hold up on a public server.

### Added
* **Terms of Service and Privacy Policy** at `/terms` and `/privacy`: plain-language pages with an "In short" summary, a contents list that follows your reading, and a print/PDF button. Linked from sign-up (opening in a new tab, so nothing typed is lost), the sign-in pages and the landing footer. Who runs the service, the contact email and the governing law come from `LEGAL_ENTITY_NAME`, `CONTACT_EMAIL` and `LEGAL_JURISDICTION`.
* **Accepted terms are recorded.** Sign-up sends the version of the terms it showed; Keepit keeps it, and when it was accepted, on the workspace and in its activity log, and refuses an outdated version (migration `0022`).
* **Web-server rate limits.** nginx limits API calls per visitor address, with a stricter limit for sign-in, sign-up, password reset, passkeys and invitations, and answers with a clear "Too many requests" message. `KEEPIT_TRUSTED_PROXIES` says which proxies may pass on the visitor's real address.

### Changed
* **A new sign-in page.** A greeting for the time of day, your email remembered on this device, passkey and Microsoft buttons up front, a Caps Lock warning, a gentle shake on a wrong password, the reset link inline, and a short "Signed in" moment. Beside it, a real Keepit screen with a stack of everyday moments (a Telegram reminder, a laptop handed over, an offboarding checklist) that turn on their own.
* **A new sign-up.** Two short steps, company then you, beside a live preview of your workspace that fills in with your company's and your name as you type. A password strength meter, the Free plan's limits, and a clear "Check your email" screen with the next steps.
* A **Sign in / Create workspace** switch at the top of both pages, and the same look for invitations and password resets.

### Fixed
* **Unknown addresses show the 404 page** for signed-out visitors instead of the sign-in page. App pages still ask you to sign in, and now take you back to the page you opened once you have.

## 3.10.0 - 2026-12-19

A calmer sidebar, clear feedback while Keepit works, and a setup ready for real traffic.

### Added
- A thin progress bar across the top while a page loads, data arrives for the first time, or something saves. Fast answers never flash it.
- Buttons that are working show a spinner and can't be clicked twice. A page that is still downloading shows a skeleton inside the frame, and a loading bar shows before the app's code arrives.
- A new 404 page that shows the address you tried, with Go back and links to the main pages.
- If a page's code fails to download, Keepit retries once. A tab left open across an update reloads itself once to get the new version.
- `WEB_CONCURRENCY` (default 2) runs several API processes, and `DB_POOL_SIZE` and `DB_MAX_OVERFLOW` size database connections per process. See docs/deployment.md, "Performance and scaling".

### Changed
- The Create button is gone from the sidebar. Press C on any page (outside a text box), use Create on the dashboard, or tap + on a phone.
- Landing page screens and clips were recaptured without the sidebar button.
- nginx compresses text responses, gives the API clear connect and read timeouts, and drops stalled clients. The browser times out hung requests and retries reads that failed for network or server reasons, never for a 4xx answer.

### Fixed
- docs/deployment.md no longer points a reverse proxy at port 80 inside the web container (it listens on 8080).

## 3.9.1 - 2026-12-19

### Changed
- The landing page's dot navigation is lighter: no white panel, and only one section name shows at a time. It fades in beside the dot you point at, and briefly beside the new section as you scroll, then fades out.

## 3.9.0 - 2026-12-19

A cleaner, easier-to-move-around landing page that reads the same wherever Keepit is used.

### Added
- Dot navigation on the right edge of the landing page. It highlights the section you are reading, shows section names on hover, and scrolls smoothly to the one you click.
- A small floating back-to-top button that appears once you scroll down.

### Changed
- The landing page no longer leans on paying in kyat. Prices show in the currency the plan is set in, and payment is described generically (Settings › Plan & usage lists the methods open to you), ready for more currencies, languages and regional payments.
- Less space between the sections from Features onward, and the large faded wordmark under the footer is gone.
- Telegram messages on the landing page use Telegram's own paper-plane mark.
- The landing page code is split into small components under `apps/web/src/components/landing/`, with one list of sections driving the top menu, the dot navigation and the footer.

## 3.8.0 - 2026-12-19

A landing page worth scrolling: every section now explains more and responds to visitors.

### Changed
- Tour: each of the seven real screens has numbered hotspots that explain what you are looking at. It plays by itself while on screen, and visitors can pause it, step with the arrows or the ← and → keys, or jump to any spot. Each screen says who uses it. The asset history screen now shows its History tab.
- Features: a bento grid with live demos. Ask Keepit answers sample questions, offboarding ticks itself off, report bars grow, plus Telegram reminders, documents, security and one login for several companies.
- How it works: three clickable steps, each with its own picture of sign-up, importing and daily reminders.
- Pricing: sliders for team size and asset count show which plan fits and what Pro costs per person a month. A full Free and Pro comparison table sits under the plans.
- FAQ: twelve questions in four topics, with smooth open and close.
- New call to action with floating screens, and a full footer with product links, getting started and who Keepit is built for.

### Fixed
- The landing page no longer says renewal reminders go by email (they go by Telegram, on Pro). It also no longer suggests that CSV exports are free.

## 3.7.0 - 2026-12-19

The landing page shows the real app, new workspaces get working renewals from day one, and the words across Keepit match what it does.

### Added
- Landing page tour: real screens of the dashboard, assets, an asset's history, renewals, people, quick actions and reports. Pick one, or let it move on by itself. Click any screen or clip to see it full size.
- Short clips of Keepit at work: search, renewals, an asset's history, and light and dark themes. Search and renewals also have their own sections.
- `app.tools.showcase` builds Northwind Trading, a made-up company with sample data, for capturing landing screens (`--token` prints a 15-minute session). Screens and clips live in `apps/web/public/landing/`.
- Guide topic "Signing in and workspaces": email sign-in, several workspaces under one email, Sign in with Microsoft and invitations.

### Fixed
- New workspaces' Subscription, Domain and License types now use their renewal date for reminders and come with default reminders: licenses 30, 7 and 1 days before and on the day; the others 7, 3 and 1 days before and on the day. Before, Renewals stayed empty and nothing was ever reminded. Migration `0021_starter_reminders` repairs existing workspaces.
- Settings › Profile no longer says you can sign in with your username. You always sign in with your email.
- Workspace branding hints no longer claim the colour and logo appear on the sign-in page. Sign-in pages keep Keepit's own look.
- Telegram settings no longer tell customers to set a token "on the server". Payment wording follows the methods Keepit lists, not a fixed set. The upgrade dialog lists every Pro feature.
- Guide topics use today's page names (Profile, Password & security, General, System health) and describe the new dashboard, the workspace owner and which features need Pro.
- `docs/authentication.md` rewritten: email-only sign-in, 15-minute access tokens, Microsoft sign-in per workspace, invitations and platform admins. README covers workspaces, plans, the console and the landing page.

## 3.6.0 - 2026-12-19

Keepit's owner runs the staff team, Microsoft sign-in works for every workspace, and Keepit's email sender stays private.

### Added
- Keepit owner: the first platform admin owns the whole system. Only they invite more platform admins from the console (Global settings > Platform admins), resend or withdraw an invitation, and switch staff off or on. A switched-off admin is signed out at once and their support visits end. New admins choose a password from the email link and set up an authenticator before the console opens.
- Landing page (phase 6): signed-out visitors to `/` see what Keepit does, how it works, live pricing (the Pro price and Free limits set in the console), payment methods and an FAQ, with links to sign up and sign in. The sign-in pages' logo links back to it.
- Sign in with Microsoft for every workspace: type your work email and choose Sign in with Microsoft. Keepit finds your workspace and uses its own Microsoft tenant. Settings > Single sign-on also gives each workspace a direct sign-in link.
- `GET`/`POST /platform/admins`, `PUT`/`DELETE /platform/admins/{id}`, `POST /platform/admins/{id}/resend`; `/auth/sso/microsoft/start?email=…` or `?workspace=…`; public `GET /auth/signup/plans`.
- Migration `0020_platform_owner`.

### Fixed
- Customers no longer see Keepit's own email sender (from the console or the server): Settings > Email and System health only say that Keepit's sender is used. Pro workspaces can still connect their own Resend account.
- Microsoft sign-in no longer depends on the Demo workspace's settings, and it stops working when a workspace leaves Pro.

## 3.5.0 - 2026-12-19

The console runs Keepit's own alerts, AI keys and Free plan; light/dark belongs to each person; Keepit's sender stays private.

### Added
- Staff alerts: Keepit's own Telegram bots and recipients are set up right inside the platform console (Global settings > Staff alerts). Customer workspaces never see them.
- AI for staff: Keepit's own AI provider keys, set in the console. While a platform admin visits a workspace as support, the AI assistant uses these keys, so testing never spends a customer's AI credits.
- Free plan limits: platform admins change how many users, assets, records, record types and documents Free includes (console > Plans & payment). Lowering a limit deletes nothing; a workspace over it just cannot add more.
- QR codes and payment slips open in a pop-up preview with Download, instead of a new browser tab.
- `PUT /users/me/preferences`, `GET`/`PUT /platform/free-limits`.
- Migration `0019_user_theme`.

### Changed
- Light/dark mode belongs to each person and follows them into every workspace they belong to. Everyone starts in light mode.
- The workspace owner is marked "Owner" beside their name, and the Role column shows by default. The owner (or Keepit support) hands over ownership with "Make owner" in a person's row menu.
- Customers never see Keepit's own email sender: when a workspace uses it, Settings > Email says so without showing its address or key.
- During a support visit the account menu shows the staff member's name and has no workspace switcher, "Create a workspace" or account settings; support visit addresses can never sign up or create workspaces.
- Release history is a timeline: each release shows its summary and what's new, improved and fixed, with API and migration notes folded under "Technical notes".
- The console's "Price & payment methods" is now "Plans & payment".

## 3.4.0 - 2026-12-19

Workspace owners, a console of its own for Keepit staff, and every setting kept inside its workspace.

### Added
- Workspace owner: whoever creates a workspace is its owner, a system administrator that other admins cannot delete, deactivate, demote or edit. The Users list marks them "Owner", and the owner can hand over ownership from a person's row menu ("Make owner"). Existing workspaces get their first system administrator as owner (migration `0018_workspace_owner`).
- The platform console has its own sidebar: Workspaces, Payments, Price & payment methods, and Global settings (Platform, Sign-in page branding, Keepit email sender, Staff alerts, Platform admins), plus your own profile and security. Staff see workspace menus only while visiting a workspace as support.
- Keepit email sender: workspaces without their own sender (and sign-up and payment emails) use the sender set in the console, then the server's.
- Settings > General > About explains itself, and Release history lists every version with what was added, changed and fixed.
- `GET /platform/admins`, `POST /users/{id}/make-owner`.

### Changed
- Signing in: platform admins go straight to the console; people with several workspaces choose one; everyone else lands on their workspace's dashboard.
- Platform admins cannot have or join customer workspaces: sign-up, invitations, accepting an invitation and "Create a workspace" refuse a staff email. To use Keepit as a customer, staff sign up with another email.
- Everything stays inside its workspace: light/dark mode, list views and rows per page are remembered per workspace account; dates in lists, the activity log and reminders use the workspace's own timezone; renaming the workspace in Settings > General also renames it in the workspace list and console.
- The sign-in and sign-up pages show Keepit's own branding (set in the console), never a customer workspace's.
- Labels on the sign-up, create-workspace and accept-invitation forms now sit clearly above their fields.

## 3.3.0 - 2026-12-19

Manual payment for Keepit Pro and the platform admin console (phases 4 and 5 of the SaaS plan).

### Added
- Paying for Pro (Settings > Plan & usage): the yearly price, the payment methods with their QR codes and account numbers, a form for admins to send the payment slip (PNG, JPG, WebP or PDF, up to 5 MB, with an optional transaction ID), and the payment history. One payment waits for review at a time and can be cancelled. Approved payments get a numbered PDF receipt (`KP-YYYY-NNNNN`, no tax). A payment keeps the price it was sent at.
- Keepit staff hear about each new slip by email and by Telegram, through the bots and recipients set up in the staff workspace's Settings > Notifications.
- Approval adds a year from the current end date (or from today if Pro has ended), restores an archived workspace and emails the workspace admins; a rejection emails them the reason.
- Grace period: Pro keeps working for 7 days after it ends, with a banner. After that a workspace over the Free limits is archived as a whole: data is kept, but only the "Renew to restore your data" page (and paying) works until a payment is approved. Workspaces within the Free limits simply become Free.
- Renewal emails 30 and 7 days before Pro ends, when it ends, and when the workspace is archived or moves to Free (the worker sends each once).
- Platform console at `/platform` for Keepit staff (platform admins in the staff workspace, with an authenticator app): totals, every workspace with search and filters, a workspace page (usage, people, payments, support visits, activity), the payments queue (view slip, approve, reject with a reason), the Pro price with its history, and payment methods with QR upload.
- Staff can extend Pro, set Pro until a date, end Pro, suspend and reactivate a workspace; each needs a reason and is written to the customer's activity log.
- Support access: staff open a customer's workspace with a reason (at least 10 characters) as "Keepit support", with full admin rights for up to 2 hours. A violet banner shows the visit and "Back to console". The customer's Activity shows who came in and why; support users are hidden from their user list and do not count towards limits.
- `GET /billing`, `GET /billing/methods/{id}/qr`, `POST /billing/payments`, `POST /billing/payments/{id}/cancel`, `GET /billing/payments/{id}/slip`, `GET /billing/payments/{id}/receipt`, and `/platform/*`.
- Migration `0017_billing_and_support` (plan prices with the MMK 2,000,000 launch price, payment methods, payments, support visits, workspace archive fields). Setting `PLATFORM_ADMIN_MFA` (default on).

### Changed
- Archived and suspended workspaces still appear in the workspace list, marked as such, so their people can renew or switch.
- A request to an archived or suspended workspace answers 423 `WORKSPACE_ARCHIVED` / `WORKSPACE_SUSPENDED`, apart from signing in, the plan and billing.

## 3.2.0 - 2026-12-19

One email in several workspaces.

### Added
- One person can belong to several companies with one email and password: for example an editor or viewer in a client's workspace and the admin of their own. Each workspace keeps its own user row (role, access, sessions); rows with the same email and the same password hash are one person (`app/services/identity.py`).
- After signing in, people with more than one workspace choose where to go. The account menu lists their workspaces (role and plan) to switch between, and has "Create a workspace" for another Free workspace with them as admin.
- Inviting someone who already uses Keepit: the email says so, and they accept at `/accept-invite` with the password (and authenticator code) they already have, then land signed in. New people choose a password there and also land signed in.
- `GET /auth/workspaces`, `POST /auth/switch-workspace`, `POST /auth/workspaces`, `GET /auth/invitations/{token}`, `POST /auth/invitations/accept`; `workspace_id` on `POST /auth/login`.

### Changed
- Emails are unique within a workspace instead of across Keepit, and stored in lower case (migration `0016_shared_email`).
- A password change, password reset or authenticator change applies in every workspace the person belongs to.
- Admins cannot set the password or change the email of someone who also uses another workspace, and adding such a person with a password is refused: they are invited instead. A row an admin made with a password they know never joins up with the person's other workspaces.
- Signing up with an email that already has an account says to sign in and use "Create a workspace".
- The sign-up, accept-invitation and reset-password pages share the sign-in page's design (`components/AuthLayout.tsx`).

## 3.1.0 - 2026-12-19

Self-service sign-up, email invitations and Free/Pro plans (phases 2 and 3 of the SaaS plan).

### Added
- Sign-up at `/signup`: company name, name, work email and password. Temporary email providers (`app/data/disposable_domains.txt`, subdomains too) and domains that cannot receive mail are refused; Gmail and Outlook are fine. The workspace is created only when the emailed link (`/verify-email`, 24 hours) is opened, and the person who signed up becomes its admin. Sign-ups are rate-limited per IP and per email.
- Invitations: leave the password blank when adding a user and they get an email to choose their own (`/accept-invite`, 7 days). The Users list shows "Invited" until they accept, with "Resend invitation" in the row menu (the old link stops working). An admin may still set a password directly.
- Plans (`app/services/plans.py`). Free: 1 user, 25 assets, 50 records, 5 record types (3 come with a new workspace) and 10 documents; no AI answers, API tokens/MCP, Microsoft sign-in, custom branding, custom email sender, exports or Telegram reminders. Pro (yearly, until `plan_expires_at`) has everything. Demo and the staff workspace always count as Pro. When Pro ends nothing is deleted, but the workspace cannot grow past the Free limits.
- The server enforces limits and features with HTTP 402 `UPGRADE_REQUIRED` (imports are checked as a whole and rolled back). The app opens an "Upgrade to Keepit Pro" dialog, Settings > Plan & usage shows usage bars and what Pro adds, and Pro-only settings show a lock.
- `GET /workspace/plan`, `POST /auth/signup`, `POST /auth/signup/confirm`, `POST /users/{id}/invitation`.
- Settings: `SIGNUP_ENABLED`, `SIGNUP_CHECK_MX`, `SIGNUP_LINK_TTL_HOURS`, `INVITE_LINK_TTL_DAYS`.

### Changed
- Row-level security on `workspaces`: a workspace reads only its own row, and only system jobs create or change workspaces (so nobody can give themselves Pro). Migration `0015_signup_and_invites`.
- The worker skips Telegram reminders and the asset digest for Free workspaces, and existing API tokens stop working while a workspace is on Free.

### Not yet
- Paying for Pro (QR codes and slip upload) is phase 4; until then the platform admin sets the plan.

## 3.0.0 - 2026-12-18

Keepit becomes multi-company (phase 1 of the SaaS plan).

### Added
- Workspaces: each customer company is a workspace (`workspaces` table), and every company-owned row carries `workspace_id`. Migration `0013_workspaces` moves all existing data into workspace 1, "Demo", which keeps every feature.
- Workspace isolation in Postgres: restrictive row-level security policies on every company table (forced for the table owner too), on top of the existing record-type rules. A signed-in user with no workspace in context sees nothing.
- Platform admins (Keepit staff, `users.is_platform_admin`), created only from the server: `python -m app.tools.create_platform_admin <email> <username>`. They live in an internal "Keepit staff" workspace (`workspaces.is_internal`), and customer admins cannot edit, lock or delete them.
- `provision_workspace()` sets up a new workspace (starter lists, record types and its first admin), ready for sign-up in phase 2.
- Isolation tests (`tests/test_workspaces.py`): a second company tries to read, list, search, change and delete Demo's data through the API and directly in SQL.

### Changed
- Sign in with your email address; usernames no longer sign in. A username is unique only within its workspace (two companies can both have an "allen"); an email is one account across all workspaces (migration `0014_email_sign_in`, `keepit_email_taken()`).
- `python -m app.tools.reset_password` takes an email (a username only when no other workspace uses it).
- Names that were unique for the whole system are now unique per workspace: record type slugs, departments, business units, list values, exchange rates, Telegram bots and chats, settings, asset spec templates and auto numbers.
- Built-in roles are shared by all workspaces and can no longer be edited; custom roles belong to one workspace.
- The worker runs reminders, asset digests and in-app notifications one workspace at a time; one workspace failing no longer stops the others.
- Settings, branding, email (Resend) and Microsoft sign-in are per workspace. Before sign-in, the login page shows the Demo workspace's branding and Microsoft sign-in.
- Production refuses to start the API or worker with a database login that bypasses row-level security (superuser or BYPASSRLS).

## 2.3.0 - 2026-12-18

- Adding an asset starts by choosing its type; the type can still be changed on the form and later.
- Lend item, Log repair and Log maintenance no longer open the item list on their own.
- Spec templates: fields can be dragged into order (arrows still work), a template may have no fields, and custom fields can be deleted (one or many).
- Every managed list (Lists, Spec values) can delete several values at once. Values still used by assets, repairs, maintenance checks or employees are refused with a message saying where.
- Activity: one header that names the current section; shorter labels and fewer columns by default.
- Departments and Business units tables use the full page width.
- Repair spend chart shows month names.
- Guide menu items show their full title on hover.
- The Ask Keepit button is lighter so it no longer hides the text underneath.
- Sample data generator (`python -m app.sample_data`) for test environments.

## 2.2.0 - 2026-12-18

### Added
- Sign in with Microsoft 365 (Entra ID, OpenID Connect with PKCE; existing active users only; Settings > Single sign-on).
- In-app notification bell: renewals due, overdue borrows, loaners to collect and warranties ending, each once and only for what you can see (`user_notifications`, `/inbox`).
- Settings > Email: paste a Resend API key (stored encrypted) and sender, send a test.
- Settings > System health: one-glance checks for database, backups, worker, email, Telegram, single sign-on, AI and admin two-factor (`GET /operations/checks`).
- Temporary replacement ("loaner") lending: each lend has a reason (borrow or loaner) and can cover a repair; completing the repair reminds you to collect it (migration `0011_loaners_and_inbox`).
- Asset lifecycle: useful life per asset type, replacement due date, stage and straight-line book value; Replace soon tab, filter, columns and a Lifecycle report.
- Spec filters on the asset list; Settings > Spec values to manage spec dropdown values; vendor tags (seller, distributor, repair shop, service center...) with the repair form offering repair vendors only.
- CSV import (checked first) and export for repairs, maintenance and spec templates.
- One shared list picker: every list-based field (asset type, brand, location, vendor, repair shop, each spec, operating system) offers only the values in Settings; people who manage lists can add a missing value from the dropdown. Migration `0012_lists_from_existing_values` copies values already in use into the lists.
- Settings > Spec values and Spec templates redesigned: field list on the left, add or paste many values at once, "in use" marks, field order and friendly custom field names.
- Settings > Auto numbers redesigned: one row per asset type, ready-made patterns, click-to-insert parts and a preview of the next numbers.
- Version number and release date on Settings > General come from `app/core/version.py`; a test keeps it equal to the newest CHANGELOG release.

### Changed
- New assets default to the Laptop type; date fields keep their calendar icon at the far right.
- Settings > Email split into "Connect Resend" and "Send a test email" (field and button on one line, last test result shown).
- AI model lists: current recommended models per provider (checked Dec 2026); live lists read every page, hide image, audio and embedding models and list recommended models first; OpenRouter lists models without a key.
- IT Logs redesigned like Employees: a header with a Lending / Repairs / Maintenance switcher, status tabs, one toolbar per section with its main action (Lend item, Log repair, Log maintenance, Import / Export) and shorter wording.
- Employees > Departments: one search field; Add sits with the list.
- Settings code split into one file per section under `pages/settings/`, sharing `components/settings/kit.tsx`.

## 2.1.0 - 2026-12-18

### Added
- `python -m app.tools.reset_password <email-or-username>`: break-glass password reset from the server shell (new temporary password, must be changed at next sign-in, other sessions revoked, audited).
- Daily exchange rate history (`exchange_rates`, migration `0008_exchange_rate_history`): record rates per day, see trends and change, edit or delete entries, convert with the rate of any date (`/settings/exchange-rates`).
- `scripts/import_legacy.py`: one-off import of the AssetWise and Renewly backups (see `docs/data-migration-notes.md`).
- One shared table kit (`apps/web/src/components/data-table`: DataTable, TableToolbar, TableTabs, useTableState, filter helpers) now used by every list: assets, employees, business units, departments, IT logs, documents, notifications, record types, quick actions, reports, renewals, reminder rules, audit logs, auto-renewals, trash and users. Each has the records-style filter side panel, sort, column picker, saved views (any `scope`), rows per page (default 10) and a footer directly under the last row.
- Renewals & Reminders redesign: summary tiles, timeline or table of upcoming renewals with quick renew, visual reminder rule builder with live Telegram preview (`GET /reminders/upcoming`).
- Per-item history with field-level changes and "Restore this version" on asset, record and employee pages (`/history/{entity}/{id}`).
- Departments master list and employee Department and Country (migration `0007_departments_country`).
- IT logs: edit every borrow, repair and maintenance entry; return with the actual return date; lend from a grouped asset picker with an "Other" option.
- Human-readable audit log with changed fields, filters and categories.
- AI provider picker (OpenAI, Gemini, Claude, Grok, Mistral, DeepSeek, Groq, OpenRouter, custom) with automatic base URL, live model list, key paste and Test connection.
- QR code for authenticator (2FA) setup; searchable list of every ISO currency; redesigned exchange rates.
- Reports hub with asset reports (inventory, repairs & costs, maintenance, borrows, warranty expiry, who holds what), summary tiles, sorting and CSV export (`/api/v1/reports/assets`).
- Asset list now works like a record list: preset tabs with counts (All, In use, Available, Borrowed, In repair, Warranty ending, Written-off), the same right-side filter panel, sort menu, column picker, saved views (`saved_views.scope`, migration `0005_saved_view_scope`), "Open this view by default", and Show written-off / Show trash. New `GET /assets/summary`; asset filters gain `employee_ids`, `hide_written_off` and multi-value `warranty`; more sort keys (holder, model, location, cost…).
- Employee phone (migration `0004_employee_phone`), joined date, Active/Resigned status and resignation date in one add/edit form; business units are a multi-select.

### Removed
- AI document extraction (endpoints, dialog, `extraction.run` permission, `extraction_runs` table via migration `0006_remove_extraction`, `pypdf`). The AI provider setting is now only for the assistant.

### Changed
- Borrowed assets also have no location; lists, the asset page and the form show "With <holder or borrower>" (migration `0010_borrowed_assets_no_location`, `borrower_name` on assets).
- Asset specs are searchable dropdowns: values already used plus a built-in catalogue of CPUs, GPUs, RAM, storage, screen sizes and operating systems (`GET /assets/spec-values`); custom values still allowed.
- Searchable dropdowns focus their search box as soon as they open.
- Backups run once a day by the wall clock (checked every 15 minutes), so a sleeping machine or a failed attempt no longer skips days; Postgres restarts automatically.
- Production hides the interactive API docs and schema.
- A crash on one page shows a recovery screen instead of a blank app, and a banner appears while the server or network is unreachable.
- `cross-spawn` pinned to a patched version.
- Assigned assets have no location (they are with the holder); assigning clears it and migration `0009_assigned_assets_no_location` cleans existing data.
- Detail pages (asset, record, employee) use the same full-width padding as list pages.
- Every page remembers its tab, report, period and search for the browser session, including tabs kept in the address bar.
- Only system administrators see the Access action; Settings can read bot names for the asset digest; the start page and protected pages wait for the user to load.
- Employees: Business units and Departments are a simple list (add, inline rename, switch, delete); Import and Add employee sit on the far right and Views sits next to Columns (`TableToolbar` gains `actions`).
- Exchange rates no longer show errors before you type.
- Browser smoke checks follow the current record list, Trash and two-factor screens.
- Ask Keepit launcher is icon-only; assistant answers never contain em or en dashes, and none remain in the app text.
- Pill tags never wrap; Quick Actions and Notifications use the same page padding as other pages.
- Security workflow: disposable config is generated on the runner (fixes the root-owned `.env`), and tests no longer contain fixed secret-like literals.
- Reports: a compact report picker in the toolbar replaces the side list, so the report uses the full width.
- Dropdowns collapse on any outside click, including inside dialogs (capture-phase listeners), and a surrounding `<label>` no longer re-opens them or removes the first chosen option.
- Rows-per-page picker shows the whole number.
- Every table footer: count on the left, a narrow "Rows per page" and pagination on one line on the right (`TablePager`).
- "Ask Keepit" launcher is translucent until hovered or opened.
- Popovers cap their height to the space on screen (above the phone tab bar); Escape in a nested dropdown no longer closes the whole panel.

## 2.0.0 - Keepit

First release of the unified app (Renewly + AssetWise).

### Added
- Asset management: assets, assignment timeline, repairs, maintenance, borrows, QR labels, CSV import, bulk actions, auto product numbers, trash.
- Employees page and Employee 360; one-step offboarding (assets, borrows and seats).
- Documents with links to assets, people and records; AI extraction with human review.
- Structured access: Assets and Records levels, Hidden/View/Edit per record type, Workspace admin, AI assistant, with explanations in the UI.
- PostgreSQL row-level security on records, with a limited `keepit_app` database role.
- Passkeys, email password reset, personal API tokens, a REST-backed MCP server.
- Branding: primary colour, logo and favicon; light/dark themes.
- Global Create menu (`C`), unified ⌘K search, two-pane Guide, grouped Settings hub, phone tab bar.
- "Ask Keepit" assistant with built-in asset and renewal answers; AI optional.
- CI: lint, migrations, tests (also under RLS), type checks, builds, Docker images, dependency/secret/config scanning, Dependabot.

### Changed
- One FastAPI backend and one Vite web app; a single squashed migration baseline.
- Old single roles (Super Admin/Admin/Editor/IT Staff/Viewer) replaced by access levels.

### Security
- Upgraded `pypdf` (7.1.1), `@modelcontextprotocol/sdk` (1.32.2) and `zod` (4.6.7) to clear known advisories.
