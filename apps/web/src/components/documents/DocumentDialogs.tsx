import { tx, shown } from '@/i18n'
import { useEffect, useState } from 'react'
import { CalendarClock, Download, Eye, FileImage, FileSpreadsheet, FileText, Hash, MessageSquare, Paperclip, Unlink, Upload, UserRound, X } from 'lucide-react'
import { DOCUMENT_CATEGORIES, daysUntil, errorMessage, formatBytes, formatDate, useApi, useAssetMutation, useDocuments, type Document } from '@workspace/core'
import Modal from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import RowMenu from '@/components/ui/menu'
import { toast } from '@/components/ui/toaster'
import { EmptyState, Field, useCan, useConfirm } from '@/components/assets/shared'
import { Fact, Facts, GridCard, Missing, Notes, Pill, Timeline } from '@/components/assets/LogKit'
import { DiscussionDialog } from '@/components/collab/Discussion'
import LinkPicker, { type LinkItem } from './LinkPicker'
import { cn } from '@/lib/utils'

export type EntityRef = { entity_type: 'asset' | 'employee' | 'record' | 'borrow'; entity_id: number }

const MAX_BYTES = 10 * 1024 * 1024

/** Upload one or several files at once. Opened from an item's page, that item is linked already; more can be added. */
export function UploadDialog({ link, linkLabel, files: dropped, onClose, onUploaded }: { link?: EntityRef; linkLabel?: string; files?: File[]; onClose: () => void; onUploaded?: (d: Document) => void }) {
  const [files, setFiles] = useState<File[]>(dropped ?? [])
  const [titles, setTitles] = useState<Record<string, string>>({})
  const [failed, setFailed] = useState<Record<string, string>>({})
  const [over, setOver] = useState(false)
  const [busy, setBusy] = useState(false)
  const [links, setLinks] = useState<LinkItem[]>(link ? [{ ...link, label: linkLabel }] : [])
  const [f, setF] = useState({ category: 'Invoice', tags: '', reference_number: '', expiry_date: '' })
  const m = useAssetMutation((a, file: File) => {
    const form = new FormData()
    form.append('file', file)
    form.append('title', titles[idOf(file)]?.trim() || file.name)
    Object.entries(f).forEach(([k, v]) => { if (v) form.append(k, v) })
    if (links.length) form.append('links', JSON.stringify(links.map(({ entity_type, entity_id }) => ({ entity_type, entity_id }))))
    return a.documents.upload(form)
  })
  const add = (list: FileList | null) => {
    const picked = [...(list ?? [])]
    if (picked.length) setFiles((now) => [...now, ...picked.filter((x) => !now.some((y) => idOf(y) === idOf(x)))].slice(0, 20))
  }
  const tooBig = files.filter((x) => x.size > MAX_BYTES)
  const upload = async () => {
    setBusy(true)
    const errors: Record<string, string> = {}
    let done = 0
    for (const file of files) {  // one by one, so a refused file never loses the others
      try { const d = await m.mutateAsync(file); done++; onUploaded?.(d) } catch (e) { errors[idOf(file)] = errorMessage(e) }
    }
    setBusy(false)
    if (done) toast.success(done === 1 ? tx('documents:documentUploaded') : tx('documents:doneDocumentsUploaded', { done }))
    if (!Object.keys(errors).length) { onClose(); return }
    setFailed(errors)
    setFiles((now) => now.filter((x) => errors[idOf(x)]))
  }
  return (
    <Modal title={files.length > 1 ? tx('documents:uploadCountDocuments', { count: files.length }) : tx('common:uploadDocuments')} onClose={onClose} footer={<>
      <Button variant="outline" onClick={onClose}>{tx('common:cancel')}</Button>
      <Button disabled={!files.length || tooBig.length > 0} loading={busy} onClick={() => void upload()}>{!busy && <Upload className="h-4 w-4" />}{busy ? tx('documents:uploading', { count: files.length }) : files.length > 1 ? tx('documents:uploadCountFiles', { count: files.length }) : tx('documents:upload')}</Button>
    </>}>
      <div className="space-y-3">
        <label className={cn('flex cursor-pointer flex-col items-center gap-1 rounded-lg border-2 border-dashed p-5 text-center text-sm text-gray-500 hover:bg-gray-50', over && 'border-primary bg-primary-soft')}
          onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files) }}>
          <Paperclip className="h-5 w-5" />
          {files.length ? tx('documents:addMoreFiles') : tx('documents:dropFilesOrClickToChoose')}
          <input type="file" multiple className="sr-only" onChange={(e) => { add(e.target.files); e.target.value = '' }} />
        </label>
        {files.length > 0 && (
          <ul className="divide-y rounded-lg border">
            {files.map((x) => (
              <li key={idOf(x)} className="flex items-start gap-2 p-2">
                <FileKind mime={x.type} />
                <div className="min-w-0 flex-1">
                  <Input aria-label={tx('documents:titleForName', { name: x.name })} value={titles[idOf(x)] ?? x.name} onChange={(e) => setTitles({ ...titles, [idOf(x)]: e.target.value })} className="h-8" />
                  <p className="mt-0.5 truncate text-xs text-gray-500">{x.name} · {formatBytes(x.size)}</p>
                  {(failed[idOf(x)] || x.size > MAX_BYTES) && <p className="text-xs text-red-600">{failed[idOf(x)] ?? tx('documents:largerThan10MB')}</p>}
                </div>
                <button type="button" aria-label={tx('common:removeName', { name: x.name })} onClick={() => setFiles(files.filter((y) => y !== x))} className="press rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"><X className="h-4 w-4" /></button>
              </li>
            ))}
          </ul>
        )}
        {files.length > 1 && <p className="text-xs text-gray-500">{tx('documents:theseDetailsAreUsedForEvery')}</p>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label={tx('documents:category')}><Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{DOCUMENT_CATEGORIES.map((c) => <option key={c} value={c}>{shown(c)}</option>)}</Select></Field>
          <Field label={tx('documents:referenceNo')}><Input value={f.reference_number} onChange={(e) => setF({ ...f, reference_number: e.target.value })} /></Field>
          <Field label={tx('common:expiryDate')} hint={tx('documents:warrantiesContractsLicensesShownInAlerts')}><Input type="date" value={f.expiry_date} onChange={(e) => setF({ ...f, expiry_date: e.target.value })} /></Field>
          <Field label={tx('documents:tags')} hint={tx('documents:commaSeparated')}><Input value={f.tags} onChange={(e) => setF({ ...f, tags: e.target.value })} /></Field>
        </div>
        <LinkPicker value={links} onChange={setLinks} />
      </div>
    </Modal>
  )
}

const idOf = (f: File) => `${f.name}:${f.size}:${f.lastModified}`

function FileKind({ mime }: { mime: string }) {
  const [Icon, tone] = mime.startsWith('image/') ? [FileImage, 'bg-violet-50 text-violet-700'] as const
    : mime === 'application/pdf' ? [FileText, 'bg-red-50 text-red-700'] as const
    : /sheet|excel|csv/.test(mime) ? [FileSpreadsheet, 'bg-green-50 text-green-700'] as const : [FileText, 'bg-blue-50 text-blue-700'] as const
  return <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', tone)}><Icon className="h-4 w-4" /></span>
}

/** Inline preview (images/PDF/text) fetched with the user's session. */
export function PreviewDialog({ doc, onClose }: { doc: Document; onClose: () => void }) {
  const api = useApi()
  const [url, setUrl] = useState<string | null>(null)
  const [text, setText] = useState<string | null>(null)
  useEffect(() => {
    let objectUrl: string | null = null
    api.documents.file(doc.id).then(async (blob) => {
      if (doc.mime_type.startsWith('text/')) setText((await blob.text()).slice(0, 200_000))
      else { objectUrl = URL.createObjectURL(blob); setUrl(objectUrl) }
    }).catch((e) => toast.error(errorMessage(e)))
    return () => { if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [api, doc.id, doc.mime_type])
  return (
    <Modal size="lg" title={doc.title} subtitle={`${shown(doc.category)} · ${doc.file_name}`} onClose={onClose} footer={<><Button variant="outline" onClick={onClose}>{tx('common:close2')}</Button><DownloadButton doc={doc} /></>}>
      {!doc.previewable ? <p className="text-sm text-gray-500">{tx('documents:noPreviewForThisFileType')}</p>
        : text !== null ? <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap rounded bg-gray-50 p-3 text-xs">{text}</pre>
        : !url ? <p className="text-sm text-gray-400">{tx('documents:loadingPreview')}</p>
        : doc.mime_type === 'application/pdf' ? <iframe title={doc.title} src={url} className="h-[65vh] w-full rounded border" />
        : <img loading="lazy" decoding="async" src={url} alt={doc.title} className="mx-auto max-h-[65vh] rounded" />}
    </Modal>
  )
}

export function DownloadButton({ doc, variant = 'default' }: { doc: Document; variant?: 'default' | 'outline' | 'ghost' }) {
  const api = useApi()
  return (
    <Button variant={variant} size={variant === 'ghost' ? 'sm' : 'default'} onClick={async () => {
      try {
        const blob = await api.documents.file(doc.id, true)
        const a = Object.assign(window.document.createElement('a'), { href: URL.createObjectURL(blob), download: doc.file_name })
        a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000)
      } catch (e) { toast.error(errorMessage(e)) }
    }}><Download className="h-4 w-4" />{variant !== 'ghost' && <span className="ml-1.5">{tx('documents:download')}</span>}</Button>
  )
}

/** Documents tab on asset / employee / record pages: drop files anywhere on it to upload. */
export function LinkedDocuments({ link, label }: { link: EntityRef; label?: string }) {
  const can = useCan()
  const { data, isLoading } = useDocuments({ entity_type: link.entity_type, entity_id: link.entity_id, page_size: 100 }, can('document.view'))
  const [upload, setUpload] = useState<File[] | null>(null)
  const [preview, setPreview] = useState<Document | null>(null)
  const [talk, setTalk] = useState<Document | null>(null)
  const [over, setOver] = useState(false)
  const { confirm, dialog } = useConfirm()
  const unlink = useAssetMutation((a, d: Document) => a.documents.removeLink(d.id, d.links.find((l) => l.entity_type === link.entity_type && l.entity_id === link.entity_id)!.id))
  if (!can('document.view')) return null
  const docs = data?.items ?? []
  const canUpload = can('document.upload')
  const expiring = docs.filter((d) => { const n = daysUntil(d.expiry_date); return n !== null && n <= 60 }).length
  const button = canUpload && <Button size="sm" variant="outline" onClick={() => setUpload([])}><Upload className="h-4 w-4" />{tx('common:upload')}</Button>
  return (
    <div className={cn('animate-page-in space-y-4 rounded-xl', over && 'outline-dashed outline-2 outline-offset-4 outline-primary')}
      onDragOver={canUpload ? (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } } : undefined}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) }}
      onDrop={canUpload ? (e) => { e.preventDefault(); setOver(false); if (e.dataTransfer.files.length) setUpload([...e.dataTransfer.files]) } : undefined}>
      {isLoading ? <p className="text-sm text-gray-400">{tx('common:loading')}</p> : docs.length === 0
        ? <EmptyState icon={<FileText className="h-8 w-8" />} title={tx('documents:noDocumentsYet')}><p className="mb-3">{canUpload ? tx('documents:dropInvoicesWarrantiesOrContractsHere') : tx('documents:invoicesWarrantiesAndContractsLinkedHere')}</p>{button}</EmptyState>
        : (
          <Timeline grid count={docs.length} title={`${tx('documents:countDocuments', { count: docs.length })}${expiring ? ` ${tx('documents:expiringExpiredOrEndingSoon', { expiring })}` : ''}`} action={button}>
            {docs.map((d) => {
              const left = daysUntil(d.expiry_date)
              return (
                <GridCard key={d.id} label={d.title} leading={<FileKind mime={d.mime_type} />}
                  title={<button type="button" className="break-words text-left hover:text-primary hover:underline" onClick={() => setPreview(d)}>{d.title}</button>}
                  sub={tx('documents:categorySizeAddedDate', { category: shown(d.category), size: formatBytes(d.size_bytes), date: formatDate(d.created_at) })}
                  pills={left !== null && <Pill tone={left < 0 ? 'red' : left <= 60 ? 'amber' : 'gray'}>{left < 0 ? left <= 60 ? tx('documents:expiredDate', { date: formatDate(d.expiry_date) }) : tx('documents:expiredDate', { date: formatDate(d.expiry_date) }) : left <= 60 ? tx('documents:endsInPlural', { plural: tx('common:countDays', { count: left }) }) : tx('common:untilDate', { date: formatDate(d.expiry_date) })}</Pill>}
                  actions={<>
                    <DownloadButton doc={d} variant="ghost" />
                    <RowMenu label={tx('common:actionsForTitle', { title: d.title })} items={[
                      { label: tx('common:preview'), icon: <Eye />, onSelect: () => setPreview(d) },
                      { label: tx('common:commentsTasks'), icon: <MessageSquare />, onSelect: () => setTalk(d) },
                      { label: tx('documents:removeFromHere'), icon: <Unlink />, divider: true, hidden: !can('document.edit'), onSelect: () => confirm(tx('documents:removeFromHere'), tx('documents:titleStaysInDocumentsButIs', { title: d.title }), () => unlink.mutateAsync(d), tx('documents:remove')) },
                    ]} />
                  </>}>
                  <Facts className="sm:grid-cols-2">
                    <Fact icon={<FileText />} label={tx('documents:file')}>{d.file_name}</Fact>
                    <Fact icon={<UserRound />} label={tx('documents:uploadedBy')}>{d.uploaded_by_name || <Missing />}</Fact>
                    <Fact icon={<Hash />} label={tx('documents:referenceNo')}>{d.reference_number || <Missing>{tx('common:none')}</Missing>}</Fact>
                    <Fact icon={<CalendarClock />} label={tx('common:expiryDate')}>{d.expiry_date ? formatDate(d.expiry_date) : <Missing>{tx('common:none')}</Missing>}</Fact>
                  </Facts>
                  {d.tags.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{d.tags.map((t) => <Pill key={t} tone="gray">{t}</Pill>)}</div>}
                  <Notes text={d.description} />
                </GridCard>
              )
            })}
          </Timeline>
        )}
      {upload && <UploadDialog link={link} linkLabel={label} files={upload} onClose={() => setUpload(null)} />}
      {preview && <PreviewDialog doc={preview} onClose={() => setPreview(null)} />}
      {talk && <DiscussionDialog item={{ entity_type: 'document', entity_id: talk.id, label: talk.title }} onClose={() => setTalk(null)} />}
      {dialog}
    </div>
  )
}
