# Shared accounts

Accounts that belong to nobody in particular, such as hr@, finance@ or events@. They can hold licenses like an employee, but are not employees: they are left out of headcounts, asset assignment and offboarding lists.

## Using it

* **Employees › Shared accounts** lists them with their address, license, responsible people and business unit. Tabs show the ones that still need a license and the ones nobody who still works here is responsible for.
* **Responsible people:** as many employees as you need. Tick several accounts to **Add** a person to the ones already responsible, or **Replace all** of them.
* **Needs its own license:** leave it off for a shared mailbox that works without one. When on, the account stays under **Needs a license** until it holds one.
* **Giving it a license:** use **Assign a license** on the account to choose a free one, or pick the account wherever a license holder is chosen (it is marked *Shared*): the record form, Assign, Reassign and Swap, and adding several at once. **Paste a list** matches shared accounts by email or name too.
* An account can hold several licenses. Its address is filled in on them, and its business unit where a license has none.
* **Typed holders:** licenses whose holder was typed in, not picked, are offered under **Review**. Tick the ones that are shared accounts; each becomes an account, or joins the one with the same address or name. Leave outside people such as contractors unticked. Dates, costs and earlier holders do not change.
* **Someone leaves:** offboarding names the shared accounts they are responsible for, says who else looks after each, and asks who takes over. That person takes the leaver's place; the others stay. If nobody is chosen, the leaver is taken off the accounts others still look after, and the rest keep the name (marked *Left*) and show under **Nobody responsible**.
* **Renaming** an account, or changing its address, updates the licenses it holds. **Deleting** it keeps its name on them, as a typed holder.

If a generic account was added as an employee before, delete that employee first: a name or address belongs either to an employee or to a shared account. Its licenses keep the name and then appear under **Review**.

## Rules

* Seeing them needs `employee.view` or `record.view`; the licenses shown follow record-type access.
* Adding, editing, deleting and handing over need `employee.manage`. Assigning a license needs `record.edit` and edit access to its record type. Linking typed holders needs both.
* Names and addresses are unique in a workspace, ignoring upper and lower case.
* Only record types with ownership tracking and an employee field count as licenses here.

## Where it lives

| Piece | Where |
|---|---|
| Tables `shared_accounts`, `shared_account_responsible` (migration `0029`), column `record_assignments.shared_account_id` | `apps/api/app/models/shared_account.py`, migration `0028` |
| Rules, licenses held, linking typed holders | `apps/api/app/services/shared_account.py`; who can hold a license: `app/services/assignment.py` (`_holder_for`) |
| Routes `/shared-accounts` | `apps/api/app/api/v1/shared_accounts.py` |
| List, form, dialogs | `apps/web/src/components/SharedAccounts.tsx`, page `pages/assets/SharedAccountDetail.tsx` |
| One picker for people and shared accounts | `apps/web/src/lib/holders.tsx` (`useHolders`) |
| Tests | `apps/api/tests/test_shared_accounts.py` |
