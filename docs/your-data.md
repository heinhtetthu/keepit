# Your data: export and closing a workspace

**Settings › Your data** lets the workspace **owner** (the person who signed the company up) take everything out of Keepit, or close the workspace, without writing to support. Other admins and Keepit support visits don't see this section, and the API refuses them (`403`).

The section opens with what the workspace holds (assets, records, record types, documents and users, each linking to its list), then the export panel and a danger zone that shows the three steps of closing (closed today, reopen or export for 30 days, deleted on day 30).

## Export all data

The latest export shows its progress (Requested, Building the ZIP, Ready to download), its size and how many days are left to download it; earlier exports fold away under **Earlier exports**. **What's inside / Left out on purpose** lists what the ZIP holds and what it never holds.

1. **Export all data** queues a job (`POST /api/v1/workspace/exports`). One export at a time per workspace, and at most five a day.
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

## Close a workspace

1. **Close workspace** asks the owner to type the workspace name and their password (`POST /api/v1/workspace/close`, password checked with the same rate limit as other step-up checks).
2. The workspace closes **at once**: status `closed`, with `closed_at`, `closed_by_name` and `delete_after` (now + 30 days). Every request answers `423 WORKSPACE_CLOSED`, reminders and digests stop, and every admin gets an email.
3. Until `delete_after`, the owner can still sign in and sees one screen: **Reopen workspace** (`POST /api/v1/workspace/reopen`) and the export panel. Reopening brings everything back exactly as it was. Keepit staff can also **Reactivate** it from the console, which cancels the deletion too.
4. Three days before deletion the billing worker emails the admins once more.
5. When `delete_after` has passed, `run_billing_cycle` (`app/services/billing.py`, which calls `closure.run_closures`) deletes the workspace for good: uploaded document files and export files first, then the workspace row, from which every company table cascades. The admins get a last email.

Approved payments are financial records: before deletion, their receipt numbers, amounts, periods and methods are written to the staff workspace's activity log (`platform.workspace_delete`), which is kept. Encrypted backups still hold the data until they age out on their normal rotation (see [backups.md](backups.md)).

The demo and staff workspaces can't be closed. A suspended workspace can't be closed by its owner. An archived workspace (Pro ended, over the Free limits) can still be closed.

The Terms of Service (sections 4 and 9) and the Privacy Policy (sections 9 and 10) describe this flow; keep them in step if it changes.
