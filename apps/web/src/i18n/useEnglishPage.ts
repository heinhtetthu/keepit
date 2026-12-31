import { useLayoutEffect } from 'react'
import i18next from 'i18next'

/** For the pages that stay in English (front page, legal): the browser reads them as English and
 *  they keep English line heights and spacing, whatever language the reader uses in the app. */
export function useEnglishPage() {
  useLayoutEffect(() => {
    document.documentElement.lang = 'en'
    return () => { document.documentElement.lang = i18next.language }
  }, [])
}
