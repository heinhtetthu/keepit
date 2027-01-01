# Languages and translation

The language on screen belongs to one person on one device, and always starts in English. People change it with the globe icon at the top of the front page, at the bottom of the sign-in page, or under Settings > Appearance > Language. English (`en`) and Burmese (`my`) are available. A language appears in the choice once `ready` is `true` in `apps/web/src/i18n/languages.ts`; until then only in development.

The choice lives only in the browser (`store/language.ts`) and is never sent to the account:

| Key | Holds |
|---|---|
| `language:<hash of the email>` | That person's choice on this device, for every workspace they belong to |
| `language-visitor` | The choice made while signed out. Signing in or out clears it |
| `language` | What is on screen now, read at startup while a session exists |

* A language picked while signed out becomes the choice of the person who then signs in or signs up in that tab. Anyone else signing in on the device sees their own choice, or English.
* Signing out, or a session that ends, brings the screen back to English. Links never set a language.
* Keepit staff always see English and have no language choice.

**In whose language:**

| Text | Language |
|---|---|
| Screens, the bell, the guide, the assistant | The one on the reader's screen: the web sends it as `X-Language` (`screen_language` in `services/texts.py`), and without it the answer is in English. A question typed in Burmese is answered in Burmese |
| Emails | The recipient's choice under Settings > Appearance > Emails to you (`users.language`, `PUT /users/me/preferences`), the same in every workspace, English by default. Only the sign-up confirmation follows the language of the page it was asked from |
| Invitations | The person's own when they already use Keepit, otherwise the workspace's |
| Telegram messages (standard renewal message, asset digest) | The workspace's: Settings > General, `system_settings` key `language`, English by default. Messages people wrote themselves are sent as written |

**In English only:** PDF and CSV files, release notes, and everything for Keepit staff.

## What is translated

* **Translated:** actions, explanations, statuses and everyday words.
* **Stays in English:** technical terms, listed in `apps/web/src/i18n/glossary.json`. Add a term there and the check below enforces it in every translation.
* **Never changed:** anything people typed (names, record types, fields, notes).
* Numbers stay 1, 2, 3 in every language. Import and export files keep English column headers, so a file can be imported again. The platform console and the legal pages stay in English; the legal pages call `useEnglishPage()`, so the browser and the Burmese text rules treat them as English. The front page's Languages section shows the dashboard in every ready language (`language-<code>.webp`), and its hero uses the reader's. The tour's screens and the clips are English captures, because the tour's numbered spots are placed on them.

## Adding text

1. Put the English in `apps/web/src/i18n/locales/en/<area>.json` and the translation under the same key in `locales/my/<area>.json`. A new file is also added to `resources` in `i18n/index.ts`.
2. In the code use `tx('area:key')` from `@/i18n`, with values as `tx('area:key', { name })`. It works outside components too: the language is loaded before the app's own code, and changing language keeps the choice in the browser and reloads the page.
3. Never join pieces of a sentence: word order differs. Use placeholders, and `<Rich k="area:key" v={{ name }} c={{ a: <Link … /> }} />` (`i18n/Rich.tsx`) for a sentence with a link or bold words, written as `Held by <a>{{name}}</a>`. For counts use `key_one` / `key_other` in English; Burmese has one form, `key_other`.
4. When all of a file's text has been moved, add it to `i18n/translated.json`, so new text cannot be written straight into it.

`pnpm --filter web lint` runs `scripts/check-locales.mjs`, which fails on missing or empty translations, different placeholders or tags, a glossary term that was translated, Zawgyi instead of Unicode, and text left in the listed files. A missing translation shows in English.

### What the server says

The API answers in English. The web shows its messages with `said(text)`, which looks the English up in `locales/*/server.json`: whole sentences, or patterns such as `Missing permission: {{permission}}`. A placeholder named `said_…` is itself looked up. Text that a person may have typed goes through `saidExactly(text)`, which matches whole texts only.

A new or reworded message must be added to `server.json` in every language. `apps/api/tests/test_server_texts.py` lists the ones that are missing: errors, import problems, report tiles, activity labels, access explanations, plan features, bell notifications and the assistant's notices.

Notifications in the bell are also stored in English and translated on screen (`NotificationBell.tsx`), so they follow a change of language. Comments and task details are what people typed and stay as they are.

### What the server writes itself

Emails, Telegram messages and the built-in assistant's answers are written on the server, with `app/services/texts.py`:

* `tr(lang, "Hi {name},", name=…)` finds the English sentence in `app/locales/my.json` and fills in the values; a missing one is written in English. Mark a sentence that is translated later with `N_()`. Escape values before putting them in HTML.
* `language_of(user)`, `workspace_language(db)`, and `email_html(lang, html)`, which gives Burmese more line spacing.
* The guide is `services/guide.py`, its Burmese `services/guide_my.py`: the same topics with the same number of steps, using the button names on the screen.
* `services/burmese_questions.py` turns a Burmese question into the English words the built-in answers look for. Add a phrase there when a question is not understood.

`tests/test_languages.py` fails when a text or guide step has no Burmese, a placeholder differs, or a translation is no longer used.

### Stored words, dates and numbers

* **Stored values stay in English** (statuses, conditions, categories, a reminder's automatic name), because everyone in the workspace and the API share them. Show them with `shown(value)`, which looks them up in `locales/*/values.json` and returns anything else, such as a person's own text, as it is. Never compare, save or send translated text.
* **Dates:** `formatDate`, `writeDate`, `writeTime`, `writeDateTime` and `writeRelative` from `@workspace/core`. Chrome and Edge have no Burmese dates and would show English ones, so Keepit writes them itself; never call `toLocaleDateString` for a date people read.
* **Numbers:** `n.toLocaleString(locale())`.

## Writing Burmese

Write what a Burmese office worker would say, not the English word by word. When unsure, look at how Google, Facebook, KBZPay or Wave Money word the same button in Burmese, and prefer the English loanword to an invented Burmese one.

* Buttons and menu items end in ရန် (သိမ်းရန်); Cancel is မလုပ်တော့. Success ends in …ပြီးပါပြီ, errors in …၍ မရပါ, questions in …ပါသလား။ / …မလား။
* One space between Burmese and English words or digits. No များ after a number.
* Use one word for one thing:

| English | Burmese | | English | Burmese |
|---|---|---|---|---|
| Reminder | သတိပေးချက် | | Notification | အကြောင်းကြားချက် |
| Renew / renewal | သက်တမ်းတိုးရန် / သက်တမ်းတိုးခြင်း | | Expiry date | သက်တမ်းကုန်ရက် |
| Assign | ထုတ်ပေးရန် | | Unassign, take back | ပြန်သိမ်းရန် |
| Holder | ကိုင်ဆောင်သူ | | Lend / loan | ငှားပေးရန် / ငှားပေးမှု |
| Borrower | ငှားယူသူ | | Loaner | ယာယီအစားထိုးစက် |
| Repair | ပြင်ဆင်မှု | | Maintenance | ထိန်းသိမ်းစစ်ဆေးမှု |
| Write off | စာရင်းမှ ပယ်ဖျက်ရန် | | Trash | အမှိုက်ပုံး |
| Task | လုပ်စရာ | | Overdue | ရက်ကျော်နေသည် |
| Employee | ဝန်ထမ်း | | Offboarding | အလုပ်ထွက် လုပ်ငန်းစဉ် |
| Business unit | လုပ်ငန်းခွဲ | | Shared account | မျှသုံးအကောင့် |
| Filter | စစ်ထုတ်မှု | | History | မှတ်တမ်း |
| Active (employee) | လုပ်ကိုင်ဆဲ | | Active (other) | အသုံးပြုဆဲ |

## Burmese letters

Burmese stands about 1.5 times its font size, against 0.9 for English, and its marks belong to the letter before them. The rules are in one place, `apps/web/src/index.css`:

* **Font:** `Keepit Myanmar` (Noto Sans Myanmar, hosted with the app) has only the Burmese letters; English words stay in Inter. It is downloaded only when a page shows Burmese, in either language. Medium and bold use one step lighter, because Burmese strokes look heavier.
* **Line heights and letter spacing** are variables that Tailwind's `text-*`, `leading-*` and `tracking-*` classes read (`tailwind.config.js`). `html:lang(my)` sets them. Use those classes, never `leading-[1.1]` or `tracking-[0.08em]`, or the text will overlap or come apart in Burmese.
* Capitals, italics and letter spacing are off in Burmese.
* `truncate` cuts text at the side only, so marks above and below are not shaved off.
* Burmese labels are often wider, sometimes about twice the English. Let rows wrap, and check at 360 px.

## Adding another language

1. **Web:** add it to `LANGUAGES` in `i18n/languages.ts` with `ready: false`, add `i18n/locales/<code>/` with every file and load it in `i18n/index.ts`. Teach `packages/core/src/format.ts` to write its dates if browsers do not.
2. **Server:** add the code to `LANGUAGES` in `services/texts.py` and to the `Literal["en", "my"]` fields in `api/v1/{signup,users,settings}.py`. Add `app/locales/<code>.json`, a guide file in `TRANSLATIONS` (`services/guide.py`) and the assistant's instruction in `api/v1/help.py`, then run `pnpm gen:api`.
3. **Letters:** if they are taller than English or missing from Inter and the PDF fonts, give them what Burmese has in `index.css` and `services/pdf_text.py`.
4. **Front page:** save the showcase dashboard in that language as `public/landing/language-<code>.webp` (1440 × 900), and translate `locales/<code>/landing.json` (its language texts and the FAQ answer name the languages).
5. When a fluent reader has checked it, set `ready: true` and update the README and this page.

## PDFs

`app/services/pdf_text.py` draws Burmese in PDFs: `paragraph()` for text and `cell()` for table cells. Use them instead of `Paragraph` and plain strings for anything people typed; the standard PDF fonts print Burmese as black boxes. The fonts are in `app/assets/fonts` (SIL Open Font License): Noto Sans Myanmar with its Latin letters merged in, because one line is shaped with one font. Shaping needs `uharfbuzz`. Lines break between syllables, as Burmese has few spaces.
