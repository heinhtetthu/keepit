/** Checks the translations (part of `pnpm --filter web lint`):
 *  - every language has the same keys, {{placeholders}} and <tags> as English, and nothing empty;
 *  - terms in src/i18n/glossary.json stay in English;
 *  - Burmese is Unicode, not Zawgyi;
 *  - files listed in src/i18n/translated.json have no text left in the code. */
import { existsSync, globSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src')
const json = (p) => JSON.parse(readFileSync(p, 'utf8'))
const problems = []

const flat = (o, prefix = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? flat(v, `${prefix}${k}.`) : [[prefix + k, v]]))
// Burmese has one plural form, so `x_one` + `x_other` in English is only `x_other` there.
const PLURAL = /_(zero|one|two|few|many)$/
const holes = (s) => [...s.matchAll(/{{\s*([\w.]+)/g)].map((m) => m[1]).sort().join()
const tags = (s) => [...s.matchAll(/<\/?\w+>/g)].map((m) => m[0]).sort().join()
const word = (term) => new RegExp(`(?<![\\w])${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s?(?![\\w])`, 'i')
// Sequences common in Zawgyi and impossible in Unicode Burmese: a vowel or medial with no consonant before it, or Zawgyi-only code points.
const ZAWGYI = /[\u1060-\u1097]|(?:^|[\s"“(])[\u1031\u103b-\u103e]/

const keep = json(`${src}/i18n/glossary.json`).keep.map((term) => [term, word(term)])
const locales = `${src}/i18n/locales`
for (const lang of readdirSync(locales).filter((l) => l !== 'en')) {
  for (const file of new Set([...readdirSync(`${locales}/en`), ...readdirSync(`${locales}/${lang}`)])) {
    const where = `${lang}/${file}`
    if (!existsSync(`${locales}/en/${file}`)) { problems.push(`${where}: no English file with this name`); continue }
    if (!existsSync(`${locales}/${lang}/${file}`)) { problems.push(`${where}: missing`); continue }
    const en = new Map(flat(json(`${locales}/en/${file}`)))
    const other = new Map(flat(json(`${locales}/${lang}/${file}`)))
    for (const [key, text] of en) {
      if (PLURAL.test(key) && !other.has(key)) continue
      const tr = other.get(key)
      if (!tr?.trim()) { problems.push(`${where}: "${key}" is not translated`); continue }
      if (holes(text) !== holes(tr)) problems.push(`${where}: "${key}" must use the same {{placeholders}} as English`)
      if (tags(text) !== tags(tr)) problems.push(`${where}: "${key}" must use the same <tags> as English`)
      for (const [term, re] of keep) if (re.test(text) && !re.test(tr)) problems.push(`${where}: "${key}" should keep "${term}" in English`)
      if (lang === 'my' && ZAWGYI.test(tr)) problems.push(`${where}: "${key}" looks like Zawgyi; use Unicode`)
    }
    for (const key of other.keys()) if (!en.has(key)) problems.push(`${where}: "${key}" does not exist in English`)
  }
}

// Written the same in every language: the glossary, plan names and the start of an address.
const KEEP = new Set([...json(`${src}/i18n/glossary.json`).keep, 'Free', 'Pro', 'https://'])
const TEXT_PROPS = new Set(['label', 'title', 'placeholder', 'aria-label', 'hint', 'description', 'subtitle', 'alt'])
const done = json(`${src}/i18n/translated.json`).files.flatMap((g) => { const f = globSync(g, { cwd: src }); if (!f.length) problems.push(`translated.json: no file matches ${g}`); return f })
for (const file of done) {
  const code = ts.createSourceFile(file, readFileSync(`${src}/${file}`, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const report = (node, text) => {
    if (/\p{L}{2}/u.test(text)) problems.push(`${file}:${code.getLineAndCharacterOfPosition(node.getStart()).line + 1}: "${text.trim()}" should come from a translation`)
  }
  // The strings an expression can turn into, not the ones it only compares or passes on.
  const texts = (v) => {
    if (!v) return
    if (ts.isStringLiteralLike(v)) { if (!KEEP.has(v.text.trim())) report(v, v.text) }
    else if (ts.isTemplateExpression(v)) { report(v, [v.head, ...v.templateSpans.map((x) => x.literal)].map((x) => x.text).join(' ')); v.templateSpans.forEach((x) => texts(x.expression)) }
    else if (ts.isConditionalExpression(v)) { texts(v.whenTrue); texts(v.whenFalse) }
    else if (ts.isParenthesizedExpression(v)) texts(v.expression)
    else if (ts.isBinaryExpression(v)) { if (/^(\|\||\?\?|\+)$/.test(v.operatorToken.getText())) texts(v.left); if (/^(\|\||\?\?|\+|&&)$/.test(v.operatorToken.getText())) texts(v.right) }
  }
  const visit = (node) => {
    if (ts.isJsxElement(node) && node.openingElement.tagName.getText() === 'code') return // an example to type
    if (ts.isJsxText(node)) report(node, node.text)
    if (ts.isJsxAttribute(node) && TEXT_PROPS.has(node.name.getText()) && node.initializer) {
      texts(ts.isJsxExpression(node.initializer) ? node.initializer.expression : node.initializer)
    }
    // {busy ? 'Saving…' : 'Save'}, { label: 'Name' }, toast.success('Saved')
    if (ts.isJsxExpression(node) && !ts.isJsxAttribute(node.parent)) texts(node.expression)
    if (ts.isPropertyAssignment(node) && TEXT_PROPS.has(node.name.getText())) texts(node.initializer)
    if (ts.isCallExpression(node) && /^toast\./.test(node.expression.getText())) texts(node.arguments[0])
    ts.forEachChild(node, visit)
  }
  visit(code)
}

if (problems.length) { console.error(problems.join('\n')); console.error(`\n${problems.length} translation problem(s). See docs/translation.md`); process.exit(1) }
console.log(`Translations OK (${done.length} files without text in the code)`)
