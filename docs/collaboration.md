# Comments, mentions, tasks and teams

People can talk about an asset, employee, record or document on the item itself, and ask each other for changes.

## Using it

* **Discussion** sits on each item: a tab on asset, employee and record pages, and **Comments & tasks** in the row menu of the Assets, Employees and Documents lists.
* Type `@` in a comment to mention a person or a team.
* **Add task** says what to do (Update, Add, Delete, Review, Other), who does it (a person or a team) and by when.
* The **Tasks** page (`/tasks`) lists tasks for you and your teams, tasks you asked for, everything open that you can see, and what is done.
* **Settings › Teams** manages teams (needs `user.edit`).

Notifications appear under the bell only. Keepit does not send an email or Telegram message for a mention or a task.

## Rules

* Access follows the item: whoever can open it can read its discussion, comment and add tasks. Nothing here gives access.
* People who cannot open the item are not notified, and the author is told who they are.
* Support visits, deactivated accounts and people who have not accepted their invitation cannot be mentioned or given a task. A team needs at least one active member to be given one.

## Where it lives

| Piece | Where |
|---|---|
| Tables `teams`, `team_members`, `comments`, `tasks` | `apps/api/app/models/collab.py`, migration `0024` |
| Access, mentions, notifications | `apps/api/app/services/collab.py` |
| Routes | `apps/api/app/api/v1/collab.py` |
| Web | `apps/web/src/components/collab/`, `pages/Tasks.tsx`, `pages/settings/TeamsSettings.tsx` |

A mention is stored in the comment as `@[Name](user:5)` or `@[Name](team:3)`.
