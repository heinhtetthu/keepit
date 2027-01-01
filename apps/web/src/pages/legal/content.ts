/**
 * Keepit's Terms of Service and Privacy Policy. Keep every sentence true to what Keepit does.
 * When the text changes in a way people should agree to again, set LEGAL_UPDATED to the date
 * and give LEGAL_VERSION a new value (the date, or date.N for a second change that day), the
 * same as LEGAL_VERSION in apps/api/app/core/legal.py (tests/test_legal.py checks they match).
 * Sign-up sends LEGAL_VERSION; the server refuses a version that is no longer current.
 * Who runs the service, the contact address and the governing law come from the server
 * (LEGAL_ENTITY_NAME, CONTACT_EMAIL, LEGAL_JURISDICTION), so one text fits every deployment.
 */
export const LEGAL_UPDATED = '2026-12-19'
/** Version people accept at sign-up. 2026-12-19.2: self-service data export and workspace closure. */
export const LEGAL_VERSION = '2026-12-19.2'

export interface LegalFacts {
  product: string
  entity: string | null
  contact_email: string | null
  jurisdiction: string | null
  grace_days: number
}

/** A paragraph, or a list of points. */
export type Block = string | { list: string[] }
export interface LegalSection { id: string; title: string; blocks: Block[] }
export interface LegalDoc { title: string; summary: string[]; sections: LegalSection[] }

const who = (f: LegalFacts) => f.entity ? `${f.entity} ("we", "us")` : `the company that operates this ${f.product} service ("we", "us")`
const reach = (f: LegalFacts) => f.contact_email ? `email ${f.contact_email}` : `contact us through the address on this ${f.product} service's website`

export function termsOfService(f: LegalFacts): LegalDoc {
  const p = f.product
  return {
    title: 'Terms of Service',
    summary: [
      `Your company's data is yours. We host it so you can use ${p}, and we don't sell it.`,
      `Free has limits; Pro removes them for a yearly fee you pay when you choose to. Nothing renews or charges you automatically.`,
      `If Pro ends, nothing is deleted: everything keeps working for ${f.grace_days} days, then a workspace over the Free limits is archived until you renew.`,
      'Use it lawfully, keep your sign-in safe, and don\'t try to break or overload the service.',
    ],
    sections: [
      { id: 'agreement', title: '1. These terms', blocks: [
        `These terms are an agreement between you and ${who(f)}. They cover the ${p} website and app (the "service").`,
        'By creating a workspace or signing in, you agree to them. If you sign up for a company, you confirm that you may accept these terms for it; "you" then means the company too.',
        'Our Privacy Policy explains what we do with personal data. It is part of these terms.',
      ] },
      { id: 'accounts', title: '2. Workspaces and accounts', blocks: [
        `A workspace holds one company's data in ${p}. The person who creates it is its owner and first administrator.`,
        { list: [
          'Give true details when you sign up, and keep them current.',
          'Keep your password, passkeys and authenticator codes to yourself. Tell us at once if you think someone else has used your account.',
          'Administrators decide who joins the workspace and what each person can see and change. You are responsible for what people you invite do in it.',
          `You must be at least 16, and use ${p} for work, not as a consumer.`,
        ] },
      ] },
      { id: 'plans', title: '3. Plans, payment and renewals', blocks: [
        `Free costs nothing and has limits shown on the pricing page and in Settings › Plan & usage. Pro removes the limits and adds features, for the yearly price shown there when you pay.`,
        { list: [
          'You pay for Pro with one of the payment methods listed in Settings › Plan & usage, then upload the receipt. Pro starts once we confirm the payment, and we send a numbered receipt.',
          'Pro lasts one year from activation. We remind you before it ends. It never renews or charges you automatically.',
          `When Pro ends, nothing is deleted. Everything keeps working for ${f.grace_days} days. After that, a workspace that is over the Free limits is archived: its data is kept, but it can't be used until you renew or bring it under the limits.`,
          'Prices may change. A new price applies from your next payment, never to a year you have already paid for.',
          'Payments are not refundable, except where the law requires a refund or we agree to one in writing.',
          'Prices do not include taxes or payment fees, which you pay if they apply.',
        ] },
      ] },
      { id: 'your-data', title: '4. Your data', blocks: [
        'Everything your workspace enters or uploads (assets, records, people, documents and the rest) belongs to you or your company.',
        `You let us store, copy, process and show that data only as needed to run ${p} for you, keep it secure, and support you when you ask. We don't sell it or use it for advertising.`,
        'You are responsible for having the right to put the data into the service, including any personal data about your employees, and for telling those people what you do with it.',
        'The workspace owner can export all of it at any time, and can close the workspace, from Settings › Your data. See the Privacy Policy for how long data is kept afterwards.',
      ] },
      { id: 'acceptable-use', title: '5. Acceptable use', blocks: [
        `Don't use ${p} to break the law or anyone's rights. In particular, don't:`,
        { list: [
          'upload malware, or content you have no right to share;',
          'try to reach another company\'s workspace, get around permissions, or probe or attack the service;',
          'overload the service, scrape it, or exceed its rate limits on purpose (automated access is fine through API tokens, within those limits);',
          'resell the service or pass it off as your own without our written permission;',
          'copy or reverse engineer it, except where the law allows you to.',
        ] },
        'Found a security problem? Please tell us privately and give us a fair chance to fix it before you share it.',
      ] },
      { id: 'third-parties', title: '6. Services from other companies', blocks: [
        `Some features connect to other companies' services: Telegram for reminders, Microsoft for sign-in, and an AI provider if your workspace connects one. When you turn these on, their terms apply to their part, and data goes to them as the Privacy Policy describes. We are not responsible for their services.`,
      ] },
      { id: 'support', title: '7. Support visits', blocks: [
        `When you ask for help, our staff may open your workspace to look into it. Each visit has a reason, ends after a few hours, and appears in your workspace's activity log, so you always see who came in and why.`,
      ] },
      { id: 'changes', title: '8. Availability and changes', blocks: [
        `We work hard to keep ${p} running and your data safe, and we keep backups. We can't promise it will never be interrupted, and we may pause it briefly for maintenance.`,
        `We improve ${p} all the time, so features may change. If we remove something important that you pay for, we'll tell you first.`,
      ] },
      { id: 'ending', title: '9. Ending the service', blocks: [
        'You can stop using the service at any time. The workspace owner can close the workspace in Settings › Your data: it closes at once, can be reopened for 30 days, and is then deleted for good.',
        'We may suspend or close a workspace if you seriously or repeatedly break these terms, if it puts the service or other customers at risk, or if the law requires it. Where we can, we will warn you first and give you a chance to export your data.',
      ] },
      { id: 'liability', title: '10. Warranties and liability', blocks: [
        `${p} is provided "as is". To the extent the law allows, we make no promises beyond those in these terms, for example that it fits a particular purpose or will be error-free.`,
        'To the extent the law allows, neither side is liable for indirect or consequential losses, such as lost profits or lost data that backups could have restored. Our total liability is limited to what you paid us in the 12 months before the claim (or, on Free, to 100 US dollars or the equivalent).',
        'Nothing in these terms limits liability that the law does not allow to be limited.',
      ] },
      { id: 'law', title: '11. Law, changes to these terms, and contact', blocks: [
        f.jurisdiction ? `These terms are governed by the laws of ${f.jurisdiction}, and its courts settle any dispute.` : 'These terms are governed by the laws of the place where we are established, and its courts settle any dispute.',
        'We may update these terms. The date at the top shows the latest version. If a change matters, we will tell workspace administrators in the app or by email before it takes effect; continuing to use the service after that means you accept it.',
        `Questions? ${reach(f).replace(/^./, (c) => c.toUpperCase())}.`,
      ] },
    ],
  }
}

export function privacyPolicy(f: LegalFacts): LegalDoc {
  const p = f.product
  return {
    title: 'Privacy Policy',
    summary: [
      'We collect what we need to run the service and keep it secure, and nothing for advertising.',
      'There is one cookie, and it keeps you signed in. No analytics or tracking cookies.',
      'Each company\'s data is kept apart from every other company\'s, and our staff only enter a workspace on a logged support visit.',
      'Workspace owners can export everything or close the workspace themselves, and anyone can ask to see, correct or delete their data.',
    ],
    sections: [
      { id: 'who', title: '1. Who we are', blocks: [
        `${p} is run by ${who(f)}. This policy explains what personal data the service handles, why, and the choices you have.`,
        'For the data a company puts into its workspace (its assets, records, employees and documents), that company decides what is collected and why: it is the controller and we process the data for it. For account, billing and website data, we are the controller.',
      ] },
      { id: 'collect', title: '2. What we collect', blocks: [
        { list: [
          'Account: your name, email, optional username, a one-way hash of your password (never the password itself), and your passkeys or authenticator app if you set them up.',
          'Workspace content: whatever your company enters or uploads, which can include employees\' names, emails, departments and the assets they hold.',
          'Billing: your plan, payment references, the receipts you upload, and the receipts we issue.',
          'Security and usage: when you sign in, your IP address and browser (for sessions, rate limits and spotting abuse), and an activity log of changes made in the workspace.',
          'Messages: emails we send you (sign-in, invitations, password resets and billing), and the Telegram chats your workspace connects for reminders.',
        ] },
      ] },
      { id: 'use', title: '3. How we use it', blocks: [
        { list: [
          `to run ${p}: show your data, send reminders and the emails you ask for, and carry out what you do in the app;`,
          'to keep it secure: sign-in checks, rate limits, audit logs and investigating abuse;',
          'to bill Pro and send receipts and renewal notices;',
          'to help when you contact us;',
          'to keep the service reliable, using technical logs.',
        ] },
        'We do not sell personal data, show advertising, or build marketing profiles. We do not use your workspace content to train AI models.',
      ] },
      { id: 'ai', title: '4. Ask Keepit and AI', blocks: [
        'Ask Keepit answers everyday questions itself, on our servers, from data you are allowed to see.',
        'If your workspace connects an AI provider (Pro), the questions people ask, and the parts of your data needed to answer them or read an uploaded document, are sent to that provider under your workspace\'s own account. That provider\'s terms and privacy policy apply to it.',
      ] },
      { id: 'sharing', title: '5. Who else sees it', blocks: [
        'We use a small number of providers to run the service. They may only use the data to provide their service to us:',
        { list: [
          'our cloud hosting and file-storage provider, where the service, database, backups and documents live;',
          'an email delivery provider, for the emails above;',
          'Telegram, for reminders and for password-protected copies of your data, if your workspace turns them on;',
          'Microsoft, for sign-in with Microsoft, if your workspace sets it up;',
          'an AI provider, if your workspace connects one.',
        ] },
        'We share data with authorities only when the law requires it, and we tell the affected company if we are allowed to.',
      ] },
      { id: 'support', title: '6. Support visits', blocks: [
        'Our staff never browse a workspace. When a company asks for help, a staff member may open it with a recorded reason, for a visit that ends after a few hours. The visit appears in that workspace\'s activity log, with who came in and why.',
      ] },
      { id: 'cookies', title: '7. Cookies and browser storage', blocks: [
        { list: [
          'One cookie keeps you signed in. It is only sent to the sign-in service, can\'t be read by scripts, and expires after 7 days.',
          'Your browser also stores your current session token, the email you last signed in with (so you don\'t have to type it again), your light or dark theme, your language, whether the sidebar is collapsed, and the pages you viewed recently, so the app works the way you left it. Clearing your browser\'s site data removes them.',
          'There are no analytics, advertising or tracking cookies, so there is nothing to opt out of.',
        ] },
      ] },
      { id: 'security', title: '8. How we protect it', blocks: [
        { list: [
          'Connections are encrypted in transit (HTTPS).',
          'Passwords are stored as one-way hashes. Passkeys and authenticator apps add a second step.',
          'Database rules (row-level security) keep each company\'s data apart from every other company\'s.',
          'Secrets such as connection keys are encrypted, backups are encrypted, and important actions are written to an activity log.',
          'Repeated sign-in attempts and other heavy use are rate limited.',
        ] },
        'If a breach affects your data, we will tell you without undue delay, and the authorities where the law requires it.',
      ] },
      { id: 'retention', title: '9. How long we keep it', blocks: [
        { list: [
          'Your data stays while your workspace exists. Deleted records go to the trash first, so an administrator can restore or remove them.',
          'If Pro ends, nothing is deleted: a workspace that is archived keeps its data until it is renewed or closed.',
          'When the owner closes a workspace (Settings › Your data), nobody can use it from then on, but it can be reopened for 30 days. After that, its data and uploaded files are deleted for good. Encrypted backups age out on their normal rotation (about 30 days more), and billing records (receipt numbers, amounts and dates) are kept as long as tax law requires.',
          'A data export can be downloaded for 7 days, then it is deleted.',
          'Unconfirmed sign-ups, and sign-in links, expire within hours or days.',
        ] },
      ] },
      { id: 'rights', title: '10. Your choices and rights', blocks: [
        'Depending on where you live, you may have the right to see the personal data we hold about you, correct it, get a copy, have it deleted, or object to or limit how we use it.',
        `You can change most of your own details in Settings › Profile, and a workspace owner can download a copy of everything in Settings › Your data. For anything else, ${reach(f)}. If your data is in your employer's workspace, your employer handles the request; we help them do so.`,
        'You may also complain to your local data protection authority.',
      ] },
      { id: 'transfers', title: '11. Where data is stored', blocks: [
        'The service runs in our hosting provider\'s data centres, which may be in another country from you. Where the law requires it, we use appropriate safeguards for such transfers.',
      ] },
      { id: 'changes', title: '12. Children, changes and contact', blocks: [
        `${p} is a tool for businesses and is not meant for anyone under 16.`,
        'We may update this policy. The date at the top shows the latest version, and we will tell workspace administrators about important changes before they take effect.',
        `Questions about your privacy? ${reach(f).replace(/^./, (c) => c.toUpperCase())}.`,
      ] },
    ],
  }
}
