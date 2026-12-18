import type { ReferenceItem } from '@workspace/core'

/** What a vendor does. A vendor can have several roles (e.g. seller and distributor). */
export const VENDOR_ROLES: { key: string; label: string }[] = [
  { key: 'seller', label: 'Seller' }, { key: 'distributor', label: 'Distributor' }, { key: 'repair_shop', label: 'Repair shop' },
  { key: 'service_center', label: 'Service center' }, { key: 'manufacturer', label: 'Manufacturer' }, { key: 'other', label: 'Other' },
]
/** Vendors that can fix things: shown in the repair form. */
export const isRepairVendor = (v: ReferenceItem) => {
  const roles = (v.meta?.roles as string[] | undefined) ?? []
  return roles.includes('repair_shop') || roles.includes('service_center')
}
