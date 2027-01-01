# Telegram Integration

## Setup

1. Create a bot via [@BotFather](https://t.me/BotFather)
2. Set `TELEGRAM_BOT_TOKEN` in `.env`
3. Add recipients via the Notifications page

## Architecture

```
Reminder Engine → Notification Service → Telegram Provider
```

Telegram is only a notification channel. All record management happens through the web application.

Besides reminders and the asset digest, a workspace's bots can send its owner-approved database copies to administrators: see [your-data.md](your-data.md#copies-on-telegram-pro).

## Who sees which bot

| Person | Sees | Can change |
|---|---|---|
| System administrator, Records Manager | Every bot | Every bot, and who else sees it (**Edit bot > Who else sees this bot**) |
| Workspace admin | Every bot (the digest settings need them) | Nothing extra |
| Records Editor | Bots they added, bots shared with them, bots connected to their own Telegram account | Only the bots they added |
| Records Viewer | Bots shared with them or connected to their own Telegram account | Nothing |

A bot someone may not see answers 404, and its name is left out of the recipients list. Bots added before 3.31.0 have no "added by", so only managers and administrators see them until they are shared or connected. The rule is `bot_scope` in `app/services/reminder.py`; sharing is stored in `telegram_bot_users`.

## Recipients

Only system administrators manage recipients. **Send test** sends a real message to that one recipient, through each active bot connected to them.

Recipients must be registered in the system. The worker only sends to registered chat IDs.

## Message Format

```
🔔 {record_type} Renewal Reminder

{record_name}

Renewal Date:
{renewal_date}

⏳ {days_remaining} days remaining

View Record:
{record_url}
```
