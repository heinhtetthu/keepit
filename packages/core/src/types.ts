import type { Schemas } from '@workspace/api-client'

export type Asset = Schemas['AssetResponse']
export type AssetDetail = Schemas['AssetDetailResponse']
export type AssetTabCounts = Schemas['AssetTabCounts']
export type AssetCreate = Schemas['AssetCreate']
export type AssetUpdate = Schemas['AssetUpdate']
export type WriteOff = Schemas['WriteOffRequest']
export type EmployeeStats = Schemas['EmployeeStats']
export type Repair = Schemas['RepairResponse']
export type RepairCreate = Schemas['RepairCreate']
export type Maintenance = Schemas['MaintenanceResponse']
export type MaintenanceCreate = Schemas['MaintenanceCreate']
export type Borrow = Schemas['BorrowResponse']
export type BorrowCreate = Schemas['BorrowCreate']
export type Assignment = Schemas['AssetAssignmentResponse']
export type SerialSetting = Schemas['SerialSettingResponse']
export type Document = Schemas['DocumentResponse']
export type DocumentUpdate = Schemas['DocumentUpdate']
export type Employee = Schemas['EmployeeResponse']
export type OffboardRequest = Schemas['OffboardRequest']
export type SharedAccount = Schemas['SharedAccountOut']
export type SharedAccountInput = Schemas['SharedAccountIn']
export type SharedAccountUpdate = Schemas['SharedAccountUpdate']
export type SharedAccountDetail = Schemas['SharedAccountDetail']
export type TypedHolder = Schemas['TypedHolder']
export type ConvertItem = Schemas['ConvertItem']
export type ConvertResult = Schemas['ConvertResult']
export type Comment = Schemas['CommentOut']
export type Task = Schemas['TaskOut']
export type TaskCreate = Schemas['TaskIn']
export type TaskPatch = Schemas['TaskUpdate']
export type TaskCounts = Schemas['TaskCounts']
export type Mention = Schemas['MentionOut']
export type Team = Schemas['TeamOut']
export type TeamInput = Schemas['TeamIn']
export type Discussion = Schemas['DiscussionOut']
export type MentionDirectory = Schemas['PeopleOut']
/** What comments and tasks can hang on. */
export type CollabEntity = Schemas['CommentIn']['entity_type']
export type BulkRecordCreate = Schemas['BulkRecordCreate']
export type BulkRecordResult = Schemas['BulkRecordResult']

export interface Page<T> { items: T[]; page: number; page_size: number; total: number; total_pages: number }
export type LogEntry<T> = T & { asset_name: string; asset_type?: string | null; serial_number?: string | null }

/** `path` is what assets and employees store: the name with the layers above it ("Head Office > IT Cabinet"). */
export interface ReferenceItem { id: number; kind: string; name: string; path: string; parent_id: number | null; sort_order: number; meta: Record<string, unknown> }
export type ReferenceLists = Record<'brand' | 'asset_type' | 'location' | 'region' | 'vendor' | 'write_off_reason', ReferenceItem[]>
export interface AssetTemplate { asset_type: string; attributes: string[] }

export interface Seat { record_id: number; name: string; record_type_id: number; record_type_name: string; record_type_slug: string; product: string | null; since: string | null }
export interface EmployeeOverview {
  employee: Employee
  assets: Asset[]
  asset_history: (Assignment & { asset_name: string })[]
  borrows: Borrow[]
  seats: Seat[]
  documents: Document[]
  /** Shared accounts (hr@, finance@) this person is responsible for. */
  shared_accounts: { id: number; name: string; email: string; /** Active people who also look after it. */ others: string[] }[]
}
export interface OffboardResult { assets_returned: number; borrows_closed: number; seats_released: number; shared_accounts_handed_over: number; deactivated: boolean }

export interface AssetSummary {
  total: number
  by_assignment_status: Record<string, number>
  by_condition: Record<string, number>
  by_type: { name: string; count: number }[]
  by_business_unit: { name: string; count: number }[]
  by_age: Record<string, number>
  warranty_expiring_60d: number
  open_borrows: number
  overdue_borrows: number
  repair_costs_12m: { month: string; cost: number; count: number }[]
  documents_expiring_60d: number
}

export interface SearchHit { kind: 'type' | 'record' | 'asset' | 'employee' | 'shared_account' | 'document'; title: string; subtitle?: string; url: string; id?: number; icon?: string | null }

/** One currency's rate on one day: 1 `currency` = `rate` `base_currency`. */
export interface ExchangeRateEntry { id: number; currency: string; base_currency: string; rate: number; rate_date: string; note: string | null; created_by: string | null; updated_at: string | null }
export interface CurrencySettings { default_currency: string; rates: Record<string, number>; rates_updated_at?: Record<string, string>; rates_date?: Record<string, string> }

export type AssetReportKind = 'inventory' | 'repairs' | 'maintenance' | 'borrows' | 'warranties' | 'holders' | 'lifecycle'
export interface AssetReport {
  kind: AssetReportKind
  title: string
  columns: { key: string; label: string; type?: 'text' | 'choice' | 'date' | 'money' | 'number' }[]
  rows: Record<string, string | number | null>[]
  summary: { label: string; value: string | number; currency?: string; hint?: string }[]
  truncated: boolean
  window?: { from: string; to: string }
}

export type HistoryEntity = 'asset' | 'record' | 'employee'
export interface HistoryChange { field: string; label: string; before: unknown; after: unknown }
export interface HistoryEntry {
  id: string
  audit_id: number | null
  kind: string
  action: string
  summary: string
  actor_id: number | null
  actor_name: string | null
  timestamp: string
  changes: HistoryChange[]
  details: string | null
  restorable: boolean
  /** true when the sentence is about the entity itself (e.g. "holds Dell XPS"), not about the actor. */
  subject: boolean
  link: { type: string; id: number; slug?: string | null } | null
}
export interface HistoryPage extends Page<HistoryEntry> { kinds: { key: string; label: string; count: number }[]; can_restore: boolean }
export interface HistoryRestorePreview { audit_id: number; changes: HistoryChange[]; restored_entry_id?: number | null }
