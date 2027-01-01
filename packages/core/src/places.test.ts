import { describe, expect, it } from 'vitest'
import { dropSpot, movePlaces, moveUsage } from './places'
import type { ReferenceItem } from './types'

const item = (id: number, name: string, parent_id: number | null, path: string): ReferenceItem => ({ id, kind: 'location', name, path, parent_id, sort_order: 0, meta: {} })
// HQ holds Cabinet (with Drawer) and Shelf; Base is beside it.
const list = [item(1, 'HQ', null, 'HQ'), item(2, 'Cabinet', 1, 'HQ > Cabinet'), item(3, 'Drawer', 2, 'HQ > Cabinet > Drawer'), item(4, 'Shelf', 1, 'HQ > Shelf'), item(5, 'Base', null, 'Base')]
const paths = (l: ReferenceItem[]) => l.map((i) => i.path)
const open = () => true

describe('moving places', () => {
  it('takes along what is inside and rewrites the paths', () => {
    expect(paths(movePlaces(list, [2], { parent: null, before: 5 }))).toEqual(['HQ', 'HQ > Shelf', 'Cabinet', 'Cabinet > Drawer', 'Base'])
    expect(paths(movePlaces(list, [5], { parent: 1, before: 2 }))).toEqual(['HQ', 'HQ > Base', 'HQ > Cabinet', 'HQ > Cabinet > Drawer', 'HQ > Shelf'])
    expect(paths(movePlaces(list, [4, 5], { parent: 2, before: null }))).toEqual(['HQ', 'HQ > Cabinet', 'HQ > Cabinet > Drawer', 'HQ > Cabinet > Shelf', 'HQ > Cabinet > Base'])
  })
  it('keeps the numbers with their place', () => {
    const after = movePlaces(list, [2], { parent: 5, before: null })
    expect(moveUsage({ 'hq > cabinet > drawer': 3, hq: 1 }, list, after)).toEqual({ hq: 1, 'base > cabinet > drawer': 3 })
  })
})

describe('where a drop lands', () => {
  it('is inside, before or after the row', () => {
    expect(dropSpot(list, [5], 4, 'middle', 0, open)).toEqual({ parent: 4, before: null })
    expect(dropSpot(list, [5], 4, 'top', 0, open)).toEqual({ parent: 1, before: 4 })
    expect(dropSpot(list, [5], 1, 'bottom', 0, open)).toEqual({ parent: 1, before: 2 })
    expect(dropSpot(list, [5], 1, 'bottom', 0, () => false)).toEqual({ parent: null, before: null })
  })
  it('goes as far out as the pointer below the last row of a place', () => {
    expect(dropSpot(list, [3], 4, 'bottom', 1, open)).toEqual({ parent: 1, before: null })
    expect(dropSpot(list, [3], 4, 'bottom', 0, open)).toEqual({ parent: null, before: 5 })
  })
  it('moves in and out by going sideways on its own row', () => {
    expect(dropSpot(list, [3], 3, 'middle', 2, open)).toBeNull()
    expect(dropSpot(list, [3], 3, 'middle', 1, open)).toEqual({ parent: 1, before: 4 })
    expect(dropSpot(list, [3], 3, 'middle', 0, open)).toEqual({ parent: null, before: 5 })
    expect(dropSpot(list, [4], 4, 'middle', 2, open)).toEqual({ parent: 2, before: null })
    expect(dropSpot(list, [1], 1, 'middle', 1, open)).toBeNull()
  })
  it('never lands inside itself', () => {
    expect(dropSpot(list, [1], 3, 'middle', 0, open)).toBeNull()
  })
})
