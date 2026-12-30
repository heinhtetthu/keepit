import { CircleDot, Eye, PencilLine, Plus, Trash2 } from 'lucide-react'

/** The kinds of change a task can ask for. */
export const ACTIONS = [
  { id: 'update', label: 'Update', icon: PencilLine, example: 'Update the serial number' },
  { id: 'add', label: 'Add', icon: Plus, example: 'Add the purchase invoice' },
  { id: 'delete', label: 'Delete', icon: Trash2, example: 'Delete the duplicate entry' },
  { id: 'review', label: 'Review', icon: Eye, example: 'Check that the cost is right' },
  { id: 'other', label: 'Other', icon: CircleDot, example: 'Collect the laptop from the front desk' },
] as const
