import Rich from '@/i18n/Rich'
import { tx, said } from '@/i18n'
import { useState } from 'react'
import { Download, FileSpreadsheet, Upload } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import api from '@/lib/api'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/modal'
import { toast } from '@/components/ui/toaster'

interface Result { rows: number; valid: number; errors: { row: number; message: string }[]; imported: number }

/**
 * Export and Import buttons for a CSV the server can read back.
 * Import checks the whole file first and only saves when every row is valid.
 */
export default function CsvTransfer({ base, noun, columns, example, canImport = true, invalidate = [] }: {
  /** e.g. "/assets/repairs": uses `${base}/export.csv` and `${base}/import-csv`. */
  base: string
  noun: string
  columns: string[]
  example: string
  canImport?: boolean
  invalidate?: string[][]
}) {
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [check, setCheck] = useState<Result | null>(null)
  const [busy, setBusy] = useState(false)

  const download = async () => {
    try {
      const r = await api.get(`${base}/export.csv`, { responseType: 'blob' })
      const name = /filename="([^"]+)"/.exec(r.headers['content-disposition'] ?? '')?.[1] ?? `${base.split('/').pop()}.csv`
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(r.data), download: name })
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000)
    } catch { toast.error(tx('table:couldNotExportNoun', { noun })) }
  }
  const send = async (f: File, dry: boolean) => {
    const body = new FormData()
    body.append('file', f)
    return (await api.post(`${base}/import-csv`, body, { params: { dry_run: dry } })).data as Result
  }
  const pick = async (f: File | undefined) => {
    if (!f) return
    setFile(f); setCheck(null); setBusy(true)
    try { setCheck(await send(f, true)) } catch (e: any) { toast.error(e.response?.data?.error?.message || tx('table:couldNotReadTheFile')) } finally { setBusy(false) }
  }
  const run = async () => {
    if (!file) return
    setBusy(true)
    try {
      const r = await send(file, false)
      if (r.errors.length) { setCheck(r); return }
      toast.success(tx('table:importedNounImported', { imported: r.imported, noun }))
      invalidate.forEach((key) => qc.invalidateQueries({ queryKey: key }))
      close()
    } catch (e: any) { toast.error(e.response?.data?.error?.message || tx('common:importFailed')) } finally { setBusy(false) }
  }
  const close = () => { setOpen(false); setFile(null); setCheck(null) }
  const template = 'data:text/csv;charset=utf-8,' + encodeURIComponent(`${columns.join(',')}\n${example}\n`)

  return (
    <>
      <Button variant="outline" size="sm" onClick={download} title={tx('table:exportNounAsCSV', { noun })}><Download className="h-3.5 w-3.5 sm:mr-1.5" /><span className="max-sm:sr-only">{tx('table:export')}</span></Button>
      {canImport && <Button variant="outline" size="sm" onClick={() => setOpen(true)} title={tx('table:importNounFromCSV', { noun })}><Upload className="h-3.5 w-3.5 sm:mr-1.5" /><span className="max-sm:sr-only">{tx('common:import')}</span></Button>}
      {open && (
        <Modal title={tx('table:importNoun', { noun })} onClose={close} footer={<>
          <Button variant="outline" onClick={close}>{tx('common:cancel')}</Button>
          <Button disabled={busy || !check || check.errors.length > 0 || !check.valid} onClick={run}>{busy ? check ? tx('common:working') : tx('common:working') : check ? tx('table:importValid', { valid: check.valid }) : tx('common:import')}</Button>
        </>}>
          <div className="space-y-3 text-sm">
            <p className="text-gray-600"><Rich k="table:oneRowPerEntryColumnsColumns" v={{ columns: columns.join(', ') }} c={{ code: <code className="text-xs" /> }} /></p>
            <a href={template} download={`${noun.replace(/\s+/g, '-')}-template.csv`} className="inline-flex items-center gap-1 text-primary hover:underline"><FileSpreadsheet className="h-4 w-4" />{tx('table:downloadATemplate')}</a>
            <label className="flex cursor-pointer flex-col items-center gap-1 rounded-xl border border-dashed px-4 py-6 text-center hover:border-primary/50 hover:bg-primary-soft">
              <Upload className="h-5 w-5 text-gray-400" />
              <span className="font-medium text-gray-700">{file ? file.name : tx('table:chooseACSVFile')}</span>
              <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} />
            </label>
            {busy && !check && <p className="text-gray-500">{tx('table:checkingTheFile')}</p>}
            {check && (check.errors.length ? (
              <div className="rounded-lg bg-red-50 p-3 text-red-800">
                <p className="font-medium">{tx('table:countRowsNeedFixingNothingWas', { count: check.errors.length })}</p>
                <ul className="mt-1 max-h-40 list-disc overflow-auto pl-5 text-xs">{check.errors.slice(0, 50).map((e) => <li key={e.row}>{tx('table:rowRowMessage', { row: e.row, message: said(e.message) })}</li>)}</ul>
              </div>
            ) : <p className="rounded-lg bg-green-50 p-3 text-green-800">{tx('table:allValidRowsLookGoodPress', { valid: check.valid })}</p>)}
          </div>
        </Modal>
      )}
    </>
  )
}
