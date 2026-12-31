import { cloneElement, Fragment, type ReactElement, type ReactNode } from 'react'
import i18next from 'i18next'
import type { TextKey } from './index'

const PART = /<(\w+)>(.*?)<\/\1>|{{(\w+)}}/gs

/** A sentence with links or bold words inside, so a translation can put them where its grammar needs them:
 *  "Held by <b>{{name}}</b>." with `c={{ b: <b /> }}`. Values are placed as they are, never read as tags. */
export default function Rich({ k, v = {}, c }: { k: TextKey; v?: Record<string, ReactNode>; c: Record<string, ReactElement> }) {
  const fill = (text: string): ReactNode[] => {
    const out: ReactNode[] = []
    let from = 0
    for (const m of text.matchAll(PART)) {
      if (m.index > from) out.push(text.slice(from, m.index))
      out.push(m[1] ? (c[m[1]] ? cloneElement(c[m[1]], {}, ...fill(m[2])) : fill(m[2])) : v[m[3]])
      from = m.index + m[0].length
    }
    if (from < text.length) out.push(text.slice(from))
    return out.map((x, i) => <Fragment key={i}>{x}</Fragment>)
  }
  return <>{fill(String(i18next.t(k as never, { ...v, skipInterpolation: true } as never)))}</>
}
