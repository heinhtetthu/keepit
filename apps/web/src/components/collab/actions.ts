import { tx } from '@/i18n'
import { CircleDot, Eye, PencilLine, Plus, Trash2 } from 'lucide-react'

/** The kinds of change a task can ask for. */
export const ACTIONS = [
  { id: 'update', label: tx('collab:update'), icon: PencilLine, example: tx('collab:updateTheSerialNumber') },
  { id: 'add', label: tx('common:add'), icon: Plus, example: tx('collab:addThePurchaseInvoice') },
  { id: 'delete', label: tx('common:delete'), icon: Trash2, example: tx('collab:deleteTheDuplicateEntry') },
  { id: 'review', label: tx('common:review'), icon: Eye, example: tx('collab:checkThatTheCostIsRight') },
  { id: 'other', label: tx('common:other'), icon: CircleDot, example: tx('collab:collectTheLaptopFromTheFront') },
] as const
