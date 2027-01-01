# Assistant and navigation

## The assistant ("Ask Keepit")

The **Ask Keepit** button sits in the top bar on every screen, so it never covers a list or its page buttons. It opens a small chat:

* **Starter questions** are picked to match what you're allowed to see, for example *Overdue borrows*, *Warranties ending*, *Asset count* and *Renewals due*.
* **Languages:** questions in Burmese are understood, with or without AI, and answered in Burmese; otherwise answers follow the language on the reader's screen. See [translation.md](translation.md#what-the-server-writes-itself).
* Answers appear as chat bubbles, with three follow-up suggestions underneath.
* **New chat** (↺) clears the conversation. Nothing is stored after you close the tab.

### How answers are produced

1. **Built-in answers** (no AI, always available):
   * asset counts by status and type;
   * overdue borrows;
   * warranties ending in 60 days;
   * records expiring soon or overdue;
   * record counts;
   * how-to steps taken from the Guide.

   They only use data you're allowed to see.
2. **AI answers** (optional) are used when a system administrator has set up a provider (Settings → AI) and your access includes *AI assistant*. Only your messages and a short summary of assets and records are sent. AI replies are marked "Answered with AI".

The assistant is read-only. To act from an AI client, use the MCP server with an API token.

Code: `apps/web/src/components/AssistantChat.tsx`, `apps/api/app/api/v1/help.py`, `apps/api/app/services/assistant_answers.py`, `apps/api/app/services/guide.py`.

## Navigation

* **Sidebar groups:** Assets, People, Renewals, Insights. Collapse the sidebar to an icon rail with the top-left button.
* **Create** (or press **C** anywhere) adds any record type, an asset, a borrow, a repair, maintenance, an employee or a document.
* **Search** (⌘/Ctrl + K) covers records, assets, employees, shared accounts and documents. The clock icon opens recently viewed pages.
* **Inbox** holds mentions of you and your teams, and tasks. See [collaboration.md](collaboration.md).
* **Phones and tablets** have no sidebar: a bottom tab bar (Home, Assets, Create, Records, More) where More opens every page in a sheet from the bottom. The platform console has the same bar (Workspaces, Payments, Plans, More). On phones, notifications, recently viewed, the account menu, sort and column menus and row menus open as bottom sheets too; swipe down, tap outside or press Escape to close.
* **Guide:** a two-pane topic reader with search and ← → keys.
* **Lists** (Settings → Lists): choose a list from the dropdown at the top. Locations and regions can be dragged by their handle (onto another one: inside it; between two: the order; to the left: out of it), with a mouse, a finger or the arrow keys, and duplicated with everything inside. Assets and employees follow a moved place. Code: `pages/settings/ManagedList.tsx`, `placeDrag.tsx`, and the rules in `packages/core/src/places.ts`.
* **Settings:** a grouped hub (Your account, Workspace, People, Assets) with a searchable overview.
