import { tx } from '@/i18n'
import { useEffect, useState } from 'react'
import { Download, FileText, Loader2 } from 'lucide-react'
import { errorMessage } from '@workspace/core'
import api from '@/lib/api'
import Modal from '@/components/ui/modal'
import { Button } from '@/components/ui/button'

export interface PreviewTarget {
  /** API path of the file (fetched with the signed-in session). */
  path: string
  title: string
  subtitle?: string
  /** File name for Download. */
  filename: string
}

/** A QR code or payment slip in a pop-up (image or PDF), with Download. Never a new tab. */
export default function FilePreview({ target, onClose }: { target: PreviewTarget; onClose: () => void }) {
  const [file, setFile] = useState<{ url: string; type: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let url: string | null = null
    api.get(target.path, { responseType: 'blob' })
      .then((r) => { url = URL.createObjectURL(r.data); setFile({ url, type: (r.data as Blob).type }) })
      .catch((e) => setError(errorMessage(e)))
    return () => { if (url) URL.revokeObjectURL(url) }
  }, [target.path])
  const pdf = file?.type === 'application/pdf'
  const download = () => {
    if (!file) return
    const a = Object.assign(document.createElement('a'), { href: file.url, download: target.filename })
    a.click()
  }
  return (
    <Modal size="lg" title={target.title} subtitle={target.subtitle} onClose={onClose}
      footer={<><Button variant="outline" onClick={onClose}>{tx('common:close')}</Button><Button onClick={download} disabled={!file}><Download className="mr-1.5 h-4 w-4" />{tx('common:download')}</Button></>}>
      <div className="flex min-h-[18rem] items-center justify-center rounded-xl border bg-gray-50 p-3">
        {error ? <p className="flex items-center gap-2 text-sm text-red-600"><FileText className="h-4 w-4" />{error}</p>
          : !file ? <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
          : pdf ? <iframe title={target.title} src={file.url} className="h-[65vh] w-full rounded-lg border bg-white" />
          : <img src={file.url} alt={target.title} className="max-h-[65vh] max-w-full rounded-lg bg-white object-contain shadow-sm" />}
      </div>
    </Modal>
  )
}
