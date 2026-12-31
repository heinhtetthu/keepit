import { describe, expect, it } from 'vitest'
import { csvToObjects, formatDate, formatSerial, parseCsv, setLocale, writeDate, writeDateTime, writeRelative } from './format'

describe('formatSerial', () => {
  const d = new Date(2026, 2, 7)
  it('renders tokens like the server', () => {
    expect(formatSerial('UPS-{YY}-{SEQ:4}', 1, d)).toBe('UPS-26-0001')
    expect(formatSerial('{MSE}-{MM}{DD}-{SEQ}', 12, d)).toBe('MSE-0307-0012')
    expect(formatSerial('{TYPE}-{SEQ:2}', 5, d, 'Access Point')).toBe('ACCESS_POINT-05')
  })
})

describe('csv', () => {
  it('handles quotes, commas and CRLF', () => {
    expect(parseCsv('a,b\r\n"x, y","say ""hi"""\r\n\r\n')).toEqual([['a', 'b'], ['x, y', 'say "hi"']])
    expect(csvToObjects('Serial Number,Asset Type\nS1,Laptop')).toEqual([{ serial_number: 'S1', asset_type: 'Laptop' }])
  })
})

describe('Burmese dates', () => {
  const d = new Date(2026, 11, 31, 21, 5)
  it('are written without the browser knowing Burmese', () => {
    setLocale('my-u-nu-latn')
    expect(formatDate('2026-08-09')).toBe('9 ဩဂုတ် 2026')
    expect(writeDate(d, { weekday: 'long', month: 'long', day: 'numeric' })).toBe('ကြာသပတေးနေ့၊ 31 ဒီဇင်ဘာ')
    expect(writeDateTime(d)).toBe('31 ဒီဇင်ဘာ 2026၊ 9:05 PM')
    expect(writeDate(d, { month: 'short' })).toBe('ဒီဇင်ဘာ')
    expect(writeRelative(-3, 'day')).toBe('လွန်ခဲ့သော 3 ရက်က')
    setLocale(undefined)
  })
  it('leave other languages to the browser', () => {
    expect(writeDate(d)).toBe(d.toLocaleDateString())
    expect(writeDateTime(d)).toBe(d.toLocaleString())
  })
})
