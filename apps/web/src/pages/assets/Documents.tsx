import { tx, shown, shownOptions } from '@/i18n'
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { FileText, MessageSquare, Pencil, Trash2, Upload } from 'lucide-react'
import { DOCUMENT_CATEGORIES, errorMessage, formatBytes, formatDate, daysUntil, dropFrom, useApi, useAssetMutation, useDocuments, type Document } from '@workspace/core'
import api from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import RowMenu from '@/components/ui/menu'
import Modal from '@/components/ui/modal'
import { toast } from '@/components/ui/toaster'
import { Field, useCan, useConfirm } from '@/components/assets/shared'
import LinkPicker, { type LinkItem } from '@/components/documents/LinkPicker'
import { DownloadButton, PreviewDialog, UploadDialog } from '@/components/documents/DocumentDialogs'
import {
  DataTable, EmptyRows, MoreMenu, TableTabs, TableToolbar, TitleCell, csv, filterField, range,
  useTableState, type Column, type SortDef,
} from '@/components/data-table'
import { DiscussionDialog } from '@/components/collab/Discussion'
import { cn } from '@/lib/utils'
import type { FilterState } from '@/components/FilterBar'

const LINK_PATH: Record<string, (id: number) => string> = { asset: (id) => `/assets/${id}`, employee: (id) => `/employees/${id}`, borrow: () => '/it-logs' }
const LINK_LABEL: Record<string, string> = { asset: tx('common:asset'), employee: tx('common:employee'), record: tx('common:record'), borrow: tx('common:borrow') }

type Counts = { total: number; expiring: number; expired: number; unlinked: number }
const TABS: { id: string; label: string; count: keyof Counts; tone?: string; params: Record<string, string> }[] = [
  { id: 'all', label: tx('common:all'), count: 'total', params: {} },
  { id: 'expiring', label: tx('common:expiringSoon'), count: 'expiring', tone: 'text-amber-700', params: { expiry: 'expiring' } },
  { id: 'expired', label: tx('common:expired'), count: 'expired', tone: 'text-red-600', params: { expiry: 'expired' } },
  { id: 'unlinked', label: tx('documents:unlinked'), count: 'unlinked', params: { linked: 'none' } },
]
const LINKED = [...Object.entries(LINK_LABEL).map(([value, label]) => ({ value, label })), { value: 'none', label: tx('documents:notLinked') }]
const EXPIRY = [{ value: 'expiring', label: tx('documents:expiringIn30Days') }, { value: 'expired', label: tx('common:expired') }, { value: 'active', label: tx('documents:valid') }, { value: 'none', label: tx('documents:noExpiry') }]
const KINDS = [{ value: 'pdf', label: 'PDF' }, { value: 'image', label: tx('documents:image') }, { value: 'text', label: tx('documents:textCSV') }, { value: 'office', label: tx('documents:office') }, { value: 'other', label: tx('common:other') }]

function kindOf(mime: string) {
  if (mime === 'application/pdf') return 'PDF'
  if (mime.startsWith('image/')) return tx('documents:image')
  if (mime.startsWith('text/')) return tx('documents:text')
  if (/msword|officedocument|ms-|opendocument/.test(mime)) return tx('documents:office')
  return 'Other'
}

/** Panel filters → document API parameters. */
function toParams(f: FilterState): Record<string, string | undefined> {
  const exp = range(f.expiry_date), up = range(f.created_at)
  return {
    category: csv(f.category), linked: csv(f.linked), expiry: csv(f.expiry), file_type: csv(f.file_type),
    expiry_from: exp.from, expiry_to: exp.to, uploaded_from: up.from, uploaded_to: up.to,
  }
}

const dash = <span className="text-gray-400">-</span>
const SORTS: SortDef[] = [
  { id: 'created_at', label: tx('documents:uploaded'), kind: 'date' }, { id: 'title', label: tx('documents:title') }, { id: 'category', label: tx('documents:category') },
  { id: 'expiry_date', label: tx('common:expiryDate'), kind: 'date' }, { id: 'size_bytes', label: tx('documents:size'), kind: 'number' },
  { id: 'file_name', label: tx('documents:fileName') }, { id: 'updated_at', label: tx('common:lastUpdated'), kind: 'date' },
]

export default function Documents() {
  const can = useCan()
  const core = useApi()
  const [sp, setSp] = useSearchParams()
  const t = useTableState({ key: 'documents', defaultSort: 'created_at', defaultOrder: 'desc', defaultColumns: ['category', 'linked', 'expiry', 'size', 'created_at'] })
  const trash = !!t.extras.trash
  const tab = TABS.find((x) => x.id === t.tab) ?? TABS[0]
  const { data, isLoading, isFetching, error } = useDocuments({
    ...toParams(t.filters), ...(trash ? {} : tab.params), q: t.search || undefined, deleted: trash || undefined,
    page: t.page, page_size: t.pageSize, sort: t.sort, order: t.order,
  })
  const { data: counts } = useQuery<Counts>({ queryKey: ['documents', 'tab-counts'], queryFn: async () => (await api.get('/documents/tab-counts')).data })
  const [upload, setUpload] = useState(false)
  const [preview, setPreview] = useState<Document | null>(null)
  const [edit, setEdit] = useState<Document | null>(null)
  const [talk, setTalk] = useState<{ id: number; label?: string } | null>(null)
  const del = useAssetMutation((a, id: number) => a.documents.remove(id), dropFrom((id: number) => id, 'documents'))
  const restore = useAssetMutation((a, id: number) => a.documents.restore(id), dropFrom((id: number) => id, 'documents'))
  const { confirm, dialog } = useConfirm()
  const items = data?.items ?? []
  const filtered = !!t.search || Object.keys(t.filters).length > 0 || tab.id !== 'all'

  useEffect(() => {  // from the bell or a task: /documents?discuss=ID
    const id = Number(sp.get('discuss'))
    if (id) { setTalk({ id }); setSp({}, { replace: true }) }
  }, [sp, setSp])

  useEffect(() => {  // deep link from ⌘K: /documents?open=ID
    const open = Number(sp.get('open'))
    if (open) core.documents.get(open).then(setPreview).catch(() => undefined).finally(() => setSp({}, { replace: true }))
  }, [core, sp, setSp])

  const fields = useMemo(() => [
    filterField('category', tx('documents:category'), 'select', shownOptions(DOCUMENT_CATEGORIES)),
    filterField('linked', tx('documents:linkedTo'), 'select', LINKED),
    filterField('expiry', tx('documents:expiryStatus'), 'select', EXPIRY),
    filterField('expiry_date', tx('common:expiryDate'), 'date'),
    filterField('created_at', tx('documents:uploaded'), 'date'),
    filterField('file_type', tx('documents:fileType'), 'select', KINDS),
  ], [])

  const columns = useMemo((): Column<Document>[] => [
    { id: 'title', label: tx('documents:title'), sort: 'title', locked: true, render: (d) => (
      <TitleCell title={d.title} sub={[d.file_name, d.reference_number && `#${d.reference_number}`].filter(Boolean).join(' · ')} />) },
    { id: 'category', label: tx('documents:category'), sort: 'category', render: (d) => <Badge variant="outline">{shown(d.category)}</Badge> },
    { id: 'linked', label: tx('documents:linkedTo'), render: (d) => <LinkedTo links={d.links} /> },
    { id: 'expiry', label: tx('common:expires'), sort: 'expiry_date', render: (d) => {
      if (!d.expiry_date) return dash
      const left = daysUntil(d.expiry_date)
      return <span className={cn('tabular-nums', left !== null && left < 0 ? 'text-red-600' : left !== null && left <= 30 ? 'font-medium text-amber-700' : 'text-gray-700')}>{formatDate(d.expiry_date)}</span>
    } },
    { id: 'size', label: tx('documents:size'), sort: 'size_bytes', align: 'right', render: (d) => formatBytes(d.size_bytes) },
    { id: 'file_type', label: tx('common:type'), render: (d) => kindOf(d.mime_type) },
    { id: 'reference', label: tx('documents:referenceNo'), render: (d) => d.reference_number || dash },
    { id: 'tags', label: tx('documents:tags'), render: (d) => d.tags.length ? d.tags.join(', ') : dash },
    { id: 'uploaded_by', label: tx('documents:uploadedBy'), render: (d) => d.uploaded_by_name || dash },
    { id: 'created_at', label: tx('documents:uploaded'), sort: 'created_at', render: (d) => <span className="tabular-nums">{formatDate(d.created_at)}</span> },
  ], [])

  const rowMenu = (d: Document) => trash ? (
    <RowMenu items={[{ label: tx('common:restore'), hidden: !can('document.delete'), onSelect: () => restore.mutate(d.id, { onSuccess: () => toast.success(tx('documents:documentRestored')), onError: (e) => toast.error(errorMessage(e)) }) }]} />
  ) : (
    <div className="flex justify-end gap-1">
      <DownloadButton doc={d} variant="ghost" />
      <RowMenu items={[
        { label: tx('common:preview'), onSelect: () => setPreview(d) },
        { label: tx('common:commentsTasks'), icon: <MessageSquare />, onSelect: () => setTalk({ id: d.id, label: d.title }) },
        { label: tx('documents:editDetailsLinks'), icon: <Pencil />, onSelect: () => setEdit(d), hidden: !can('document.edit') },
        { label: tx('common:moveToTrash'), icon: <Trash2 />, danger: true, divider: true, hidden: !can('document.delete'), onSelect: () => confirm(tx('documents:deleteDocument'), tx('documents:moveTitleToTrash', { title: d.title }), () => del.mutateAsync(d.id).then(() => toast.success(tx('common:movedToTrash'))), tx('common:delete')) },
      ]} />
    </div>
  )

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <div className="flex shrink-0 flex-wrap items-center gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border bg-white"><FileText className="h-5 w-5 text-gray-600" /></div>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-semibold tracking-tight text-gray-900 sm:text-2xl">{trash ? tx('documents:documentsInTrash') : tx('common:documents')}</h1>
            <p className="truncate text-sm text-gray-500">{trash ? tx('common:restoreAnythingDeletedByMistake') : tx('documents:invoicesWarrantiesContractsAndLicensesLinked')}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {trash && <Button variant="outline" size="sm" onClick={() => t.setExtra('trash', false)}>{tx('documents:backToDocuments')}</Button>}
          {can('document.upload') && !trash && <Button size="sm" onClick={() => setUpload(true)}><Upload className="h-3.5 w-3.5 sm:mr-1.5" /><span className="max-sm:sr-only">{tx('common:upload')}</span></Button>}
        </div>
      </div>

      {!trash && <TableTabs tabs={TABS.map((x) => ({ id: x.id, label: x.label, count: counts?.[x.count], tone: x.tone }))} value={t.tab}
        onChange={(id) => { t.setTab(id); if (id === 'expiring' || id === 'expired') t.setSort('expiry_date', id === 'expiring' ? 'asc' : 'desc') }} />}

      <TableToolbar state={t} searchPlaceholder={tx('documents:titleFileReferenceTag')} filterFields={fields} sorts={SORTS} columns={columns}
        more={can('document.delete') ? <MoreMenu toggles={[{ id: 'trash', label: tx('common:showTrash'), value: trash, onChange: (v) => t.setExtra('trash', v) }]} /> : undefined} />

      <DataTable rows={items} rowKey={(d) => d.id} columns={columns} visible={t.columns} sort={t.sort} order={t.order} onSort={t.toggleSort}
        loading={isLoading && !data} fetching={isFetching} error={error ? errorMessage(error) : null}
        onRowClick={trash ? undefined : (d) => setPreview(d)} actions={rowMenu}
        empty={<EmptyRows icon={<FileText className="h-9 w-9" />} title={trash ? tx('common:trashIsEmpty') : tx('documents:noDocumentsMatch')}
          hint={!trash && !filtered && can('document.upload') ? tx('documents:uploadAnInvoiceWarrantyOrContract') : !trash ? tx('common:tryAnotherTabOrClearThe') : undefined} />}
        pager={{ page: t.page, pages: data?.total_pages ?? 1, total: data?.total ?? 0, pageSize: t.pageSize, onPage: t.setPage, onPageSize: t.setPageSize, noun: tx('documents:documents') }} />

      {upload && <UploadDialog onClose={() => setUpload(false)} />}
      {preview && <PreviewDialog doc={preview} onClose={() => setPreview(null)} />}
      {talk && <DiscussionDialog item={{ entity_type: 'document', entity_id: talk.id, label: talk.label }} onClose={() => setTalk(null)} />}
      {edit && <EditDialog doc={edit} onClose={() => setEdit(null)} />}
      {dialog}
    </div>
  )
}

function EditDialog({ doc, onClose }: { doc: Document; onClose: () => void }) {
  const [f, setF] = useState({ title: doc.title, category: doc.category, reference_number: doc.reference_number ?? '', expiry_date: doc.expiry_date ?? '', tags: doc.tags.join(', ') })
  const [links, setLinks] = useState<LinkItem[]>(doc.links)
  const save = useAssetMutation((a, _: void) => a.documents.update(doc.id, {
    ...f, reference_number: f.reference_number || null, expiry_date: f.expiry_date || null, tags: f.tags.split(',').map((t) => t.trim()).filter(Boolean),
    links: links.map(({ entity_type, entity_id }) => ({ entity_type, entity_id })),
  }))
  return (
    <Modal title={tx('documents:editDocument')} subtitle={doc.file_name} onClose={onClose} footer={<><Button variant="outline" onClick={onClose}>{tx('common:cancel')}</Button>
      <Button disabled={!f.title.trim()} loading={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => { toast.success(tx('documents:saved')); onClose() }, onError: (e) => toast.error(errorMessage(e)) })}>{tx('common:save')}</Button></>}>
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <Field label={tx('documents:title')} className="sm:col-span-2"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label={tx('documents:category')}><Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{DOCUMENT_CATEGORIES.map((c) => <option key={c} value={c}>{shown(c)}</option>)}</Select></Field>
        <Field label={tx('documents:referenceNo')}><Input value={f.reference_number} onChange={(e) => setF({ ...f, reference_number: e.target.value })} /></Field>
        <Field label={tx('common:expiryDate')}><Input type="date" value={f.expiry_date} onChange={(e) => setF({ ...f, expiry_date: e.target.value })} /></Field>
        <Field label={tx('documents:tags')}><Input value={f.tags} onChange={(e) => setF({ ...f, tags: e.target.value })} /></Field>
      </div>
      <LinkPicker value={links} onChange={setLinks} />
    </Modal>
  )
}

/** Names of what a document is linked to: the first two as links to their pages, then how many more. */
function LinkedTo({ links }: { links: Document['links'] }) {
  if (!links.length) return <span className="text-gray-400">{tx('documents:notLinked')}</span>
  const name = (l: Document['links'][number]) => l.label ?? LINK_LABEL[l.entity_type] ?? l.entity_type
  return (
    <span className="inline-flex max-w-[22rem] items-center gap-1 text-gray-700" title={links.map(name).join('\n')}>
      {links.slice(0, 2).map((l, i) => (
        <span key={l.id} className="min-w-0 truncate">
          {LINK_PATH[l.entity_type] && l.label
            ? <Link to={LINK_PATH[l.entity_type](l.entity_id)} onClick={(e) => e.stopPropagation()} className="hover:text-primary hover:underline">{name(l)}</Link> : name(l)}
          {i < Math.min(links.length, 2) - 1 && ','}
        </span>
      ))}
      {links.length > 2 && <span className="shrink-0 text-gray-400">+{links.length - 2}</span>}
    </span>
  )
}
