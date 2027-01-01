# Your data: exports, copies on Telegram and closing a workspace

**Settings › Your data** lets the workspace **owner** (the person who signed the company up) take everything out of Keepit, or close the workspace, without writing to support. Other admins and Keepit support visits don't see this section, and the API refuses them (`403`).

The section opens with what the workspace holds (assets, records, record types, documents and users, each linking to its list), then the export panel, copies on Telegram and a danger zone that shows the three steps of closing (closed today, reopen or export for 30 days, deleted on day 30).

## Export all data

The latest export shows its progress (Requested, Building the file, Ready to download), its size and how many days are left to download it; earlier exports fold away under **Earlier exports**. **What's inside / Left out on purpose** lists what the files hold and what they never hold. There are two kinds: **ZIP of everything**, described here, and the [SQL file](#sql-file).

1. **ZIP of everything** queues a job (`POST /api/v1/workspace/exports`, `{"kind": "zip"}`). One export at a time per workspace, and at most five a day.
2. The worker (`export_loop` in `app/services/data_export.py`, started by `app/workers/scheduler.py`) builds one ZIP inside the workspace:

   | File | What |
   |---|---|
   | `README.txt`, `workspace.json` | What is inside, when and by whom it was exported |
   | `assets.*`, `asset_assignments.*`, `asset_repairs.*`, `asset_maintenance.*`, `asset_borrows.*` | Assets and their history |
   | `employees.*`, `shared_accounts.*`, `departments.*`, `business_units.*`, `reference_items.*` | People and your lists |
   | `record_types.json`, `records.json`, `records/<type>.csv` | Record types with their fields; every record with its values; one spreadsheet per type |
   | `record_renewals.*`, `record_assignments.*` | Renewal and seat history |
   | `documents.*`, `documents/<id>-<file name>` | Document details and links, and every uploaded file |
   | `teams.*`, `comments.*`, `tasks.*` | Teams, and the comments and tasks on your items |
   | `users.*` | Who can sign in (no secrets) |

   `*` means both `.csv` (spreadsheets; text that looks like a formula is prefixed with `'`) and `.json` (exact values). Passwords, MFA and passkey secrets, API tokens, Telegram bot tokens and the values of **Secret** fields are left out.
3. The file is stored encrypted in chunks under `/exports/workspace/` (the `exports_data` volume, shared by API and worker) and the owner gets an email from Keepit's sender with a link to Settings › Your data.
4. The owner downloads it there (`GET /api/v1/workspace/exports/{id}/download`, streamed and decrypted chunk by chunk). Exports expire after **7 days**; the worker deletes the row and the file.

Requests and downloads are in the activity log (`workspace.export_request`, `workspace.export_download`). Exports larger than 4 GB fail with a message to contact Keepit support.

## SQL file

**SQL file** (`{"kind": "sql"}`) writes the whole workspace as plain SQL (`app/services/sql_export.py`) that loads into a new, empty PostgreSQL database, version 15 or later:

```bash
createdb keepit_copy
```

```bash
psql -d keepit_copy -v ON_ERROR_STOP=1 -f keepit-<workspace>-<date>.sql
```

* It is not `pg_dump`: that would hold every company in the database, and values encrypted with the server's keys. The file holds **this workspace only**, from one moment (a single snapshot), with its tables, keys, indexes and number sequences, including Trash and the activity log.
* **Secret field values are in it, readable.** That is why downloading it needs the owner's password, and authenticator code if they have one (`POST /api/v1/workspace/exports/{id}/download`; the plain `GET` answers `403`), the same as revealing one in the app.
* Left out: password hashes, authenticator and passkey secrets, sessions, API tokens, Telegram bot tokens, keys saved in Settings, and Keepit's own tables. The columns stay, empty. Uploaded files are only in the ZIP; the `documents` table has their details.
* It is a copy for an audit, a backup or another system. Keepit has no button to load it back.
* A new table is written by itself when it has a `workspace_id`. Name it in `LEFT_OUT` if it must not leave, and blank a secret column in `BLANK`; `tests/test_sql_export.py` fails until one of these is true, and loads a real file into an empty database.

## Copies on Telegram (Pro)

**Send a copy to Telegram** sends the SQL file to chosen system administrators every day, week or month, at an hour in the workspace's timezone (`app/services/scheduled_export.py`, table `export_schedules`).

* The owner picks the **bot** that sends it: any active bot of the workspace, so a bot used only for these files works too. Each person must press Start in that bot once. If the bot is removed or switched off, nothing is sent with another one: the owner is emailed and chooses again.
* The owner picks the people and a **file password** (at least 10 characters), and confirms with their own password (`PUT /api/v1/workspace/export-schedule`). The password is stored encrypted and is never shown or sent; the owner tells it to the administrators.
* The file goes as a ZIP with AES-256 encryption. Open it with 7-Zip, WinRAR or Keka; the unzip tools built into Windows and older Macs may refuse it.
* Only **system administrators** with an active **private** chat are offered, and this is checked again at each sending. Groups are not offered, because other people may be in them.
* **Send now** sends one at once (at most five a day).
* The worker builds the file, sends it and deletes it; Keepit keeps only the result of each sending, for 60 days. Someone who could not be reached is tried three more times (after 5 minutes, 30 minutes and 2 hours), without sending it twice to the others. Then the owner gets an email.
* Telegram takes at most 50 MB from a bot. A larger file is not sent, and the owner is emailed.
* Nothing is sent while the workspace is closed, archived, suspended or on Free. If the worker was stopped, one copy is sent when it starts again, not one for each time missed.
* Sent files stay in the Telegram chats until someone deletes them there.

Changes and sendings are in the activity log (`workspace.export_schedule`, `workspace.export_sent`).

## Close a workspace

1. **Close workspace** asks the owner to type the workspace name and their password (`POST /api/v1/workspace/close`, password checked with the same rate limit as other step-up checks).
2. The workspace closes **at once**: status `closed`, with `closed_at`, `closed_by_name` and `delete_after` (now + 30 days). Every request answers `423 WORKSPACE_CLOSED`, reminders and digests stop, and every admin gets an email.
3. Until `delete_after`, the owner can still sign in and sees one screen: **Reopen workspace** (`POST /api/v1/workspace/reopen`) and the export panel. Reopening brings everything back exactly as it was. Keepit staff can also **Reactivate** it from the console, which cancels the deletion too.
4. Three days before deletion the billing worker emails the admins once more.
5. When `delete_after` has passed, `run_billing_cycle` (`app/services/billing.py`, which calls `closure.run_closures`) deletes the workspace for good: uploaded document files and export files first, then the workspace row, from which every company table cascades. The admins get a last email.

Approved payments are financial records: before deletion, their receipt numbers, amounts, periods and methods are written to the staff workspace's activity log (`platform.workspace_delete`), which is kept. Encrypted backups still hold the data until they age out on their normal rotation (see [backups.md](backups.md)).

The demo and staff workspaces can't be closed. A suspended workspace can't be closed by its owner. An archived workspace (Pro ended, over the Free limits) can still be closed.

The Terms of Service (sections 4 and 9) and the Privacy Policy (sections 9 and 10) describe this flow; keep them in step if it changes.
