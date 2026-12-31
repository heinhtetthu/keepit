# Comments, mentions, tasks and teams

People can talk about an asset, employee, record or document on the item itself, and ask each other for changes.

## Using it

* **Discussion** sits on each item: a tab on asset, employee and record pages, and **Comments & tasks** in the row menu of the Assets, Employees and Documents lists.
* Type `@` in a comment to mention a person or a team.
* **Reply** answers one comment. Replies are one level deep: answering a reply joins the same thread. The people whose words you answer are told "replied to your comment"; others in the conversation are told as for any comment.
* Deleting a comment that has replies removes its text and leaves "This comment was deleted" in its place. It goes completely with its last reply.
* **Add task** says what to do (Update, Add, Delete, Review, Other), who does it (a person or a team) and by when. Finished tasks stay on the item under **Completed**, newest first, with who finished them and when.
* The **Inbox** (`/inbox`, old `/tasks` links lead there) has two parts: messages that mention you or a team you are in, and tasks. Tabs: For me (both), Mentions, Tasks for me, I asked for, All open tasks, Done. The sidebar number is unread mentions plus your open tasks.
* A mention is read once you open it from the Inbox or the bell, or choose **Mark mentions read**. Joining a team also shows its earlier mentions (as read). Your own messages, and items you can no longer open, are left out.
* **Settings › Teams** manages teams (needs `user.edit`).

Mentions show in the Inbox and under the bell. Keepit does not send an email or Telegram message for a mention or a task.

## Rules

* Access follows the item: whoever can open it can read its discussion, comment and add tasks. Nothing here gives access.
* People who cannot open the item are not notified, and the author is told who they are.
* Support visits, deactivated accounts and people who have not accepted their invitation cannot be mentioned or given a task. A team needs at least one active member to be given one.

## Where it lives

| Piece | Where |
|---|---|
| Tables `teams`, `team_members`, `comments`, `tasks` | `apps/api/app/models/collab.py`, migrations `0024`, `0027` (replies) |
| Access, mentions, notifications | `apps/api/app/services/collab.py` |
| Routes | `apps/api/app/api/v1/collab.py` |
| Web | `apps/web/src/components/collab/`, `pages/Inbox.tsx`, `pages/settings/TeamsSettings.tsx` |

A mention is stored in the comment as `@[Name](user:5)` or `@[Name](team:3)`. Its notification has the key `mention:<comment id>`, which is how the Inbox knows what is unread.
