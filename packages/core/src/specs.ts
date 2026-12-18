/* Suggested values for asset specification fields. The asset form merges these
   with values already used in the workspace, and a custom value is always allowed. */

const gens = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
const ord = (n: number) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`

const INTEL_CORE = ['i3', 'i5', 'i7', 'i9'].flatMap((t) => gens(6, 14).map((g) => `Intel Core ${t} (${ord(g)} Gen)`))
const INTEL_CORE_SKUS = [
  'Intel Core i3-1115G4', 'Intel Core i3-1215U', 'Intel Core i3-1315U', 'Intel Core i5-8250U', 'Intel Core i5-8265U', 'Intel Core i5-10210U',
  'Intel Core i5-1135G7', 'Intel Core i5-1145G7', 'Intel Core i5-1235U', 'Intel Core i5-1245U', 'Intel Core i5-1335U', 'Intel Core i5-1345U',
  'Intel Core i5-12450H', 'Intel Core i5-12500H', 'Intel Core i5-13420H', 'Intel Core i5-13500H', 'Intel Core i7-8565U', 'Intel Core i7-10510U',
  'Intel Core i7-1165G7', 'Intel Core i7-1185G7', 'Intel Core i7-1255U', 'Intel Core i7-1265U', 'Intel Core i7-1355U', 'Intel Core i7-1365U',
  'Intel Core i7-12700H', 'Intel Core i7-13620H', 'Intel Core i7-13700H', 'Intel Core i7-14650HX', 'Intel Core i9-13900H', 'Intel Core i9-14900HX',
  'Intel Core 3 100U', 'Intel Core 5 120U', 'Intel Core 7 150U', 'Intel Core i5-12400', 'Intel Core i5-13400', 'Intel Core i5-14400',
  'Intel Core i7-12700', 'Intel Core i7-13700', 'Intel Core i7-14700', 'Intel Core i9-13900K', 'Intel Core i9-14900K',
]
const INTEL_ULTRA = [
  'Intel Core Ultra 5 125U', 'Intel Core Ultra 5 125H', 'Intel Core Ultra 5 134U', 'Intel Core Ultra 5 135U', 'Intel Core Ultra 5 135H',
  'Intel Core Ultra 7 155U', 'Intel Core Ultra 7 155H', 'Intel Core Ultra 7 165U', 'Intel Core Ultra 7 165H', 'Intel Core Ultra 9 185H',
  'Intel Core Ultra 5 226V', 'Intel Core Ultra 5 228V', 'Intel Core Ultra 5 236V', 'Intel Core Ultra 5 238V', 'Intel Core Ultra 7 256V',
  'Intel Core Ultra 7 258V', 'Intel Core Ultra 7 266V', 'Intel Core Ultra 7 268V', 'Intel Core Ultra 9 288V',
  'Intel Core Ultra 5 225H', 'Intel Core Ultra 5 235U', 'Intel Core Ultra 7 255H', 'Intel Core Ultra 7 265U', 'Intel Core Ultra 9 275HX', 'Intel Core Ultra 9 285H',
]
const INTEL_OTHER = ['Intel Celeron N4020', 'Intel Celeron N4500', 'Intel Pentium Silver N6000', 'Intel Processor N100', 'Intel Processor N200', 'Intel Xeon W-2245', 'Intel Xeon E-2336']
const RYZEN = [
  ...['3', '5', '7', '9'].flatMap((t) => ['3000', '4000', '5000', '6000', '7000', '8000'].map((s) => `AMD Ryzen ${t} (${s} series)`)),
  'AMD Ryzen 3 5425U', 'AMD Ryzen 5 5500U', 'AMD Ryzen 5 5625U', 'AMD Ryzen 5 7520U', 'AMD Ryzen 5 7530U', 'AMD Ryzen 5 7535HS', 'AMD Ryzen 5 7640U',
  'AMD Ryzen 5 8640HS', 'AMD Ryzen 7 5700U', 'AMD Ryzen 7 5825U', 'AMD Ryzen 7 7730U', 'AMD Ryzen 7 7735HS', 'AMD Ryzen 7 7840U', 'AMD Ryzen 7 7840HS',
  'AMD Ryzen 7 8840U', 'AMD Ryzen 7 8845HS', 'AMD Ryzen 9 7940HS', 'AMD Ryzen 9 8945HS', 'AMD Ryzen AI 5 340', 'AMD Ryzen AI 7 350',
  'AMD Ryzen AI 9 365', 'AMD Ryzen AI 9 HX 370', 'AMD Ryzen AI Max+ 395', 'AMD Athlon Silver 7120U',
]
const APPLE = ['Apple M1', 'Apple M1 Pro', 'Apple M1 Max', 'Apple M1 Ultra', 'Apple M2', 'Apple M2 Pro', 'Apple M2 Max', 'Apple M2 Ultra',
  'Apple M3', 'Apple M3 Pro', 'Apple M3 Max', 'Apple M3 Ultra', 'Apple M4', 'Apple M4 Pro', 'Apple M4 Max', 'Apple M5', 'Apple M5 Pro', 'Apple M5 Max',
  'Apple A14 Bionic', 'Apple A15 Bionic', 'Apple A16 Bionic', 'Apple A17 Pro', 'Apple A18', 'Apple A18 Pro', 'Apple A19', 'Apple A19 Pro']
const MOBILE = ['Qualcomm Snapdragon X Plus', 'Qualcomm Snapdragon X Elite', 'Qualcomm Snapdragon 8 Gen 1', 'Qualcomm Snapdragon 8 Gen 2', 'Qualcomm Snapdragon 8 Gen 3',
  'Qualcomm Snapdragon 8 Elite', 'Qualcomm Snapdragon 7s Gen 2', 'Qualcomm Snapdragon 6 Gen 1', 'Qualcomm Snapdragon 4 Gen 2', 'Qualcomm Snapdragon 685',
  'Samsung Exynos 1280', 'Samsung Exynos 1330', 'Samsung Exynos 1380', 'Samsung Exynos 1480', 'Samsung Exynos 2400', 'Google Tensor G3', 'Google Tensor G4',
  'MediaTek Helio G85', 'MediaTek Helio G88', 'MediaTek Helio G99', 'MediaTek Dimensity 6100+', 'MediaTek Dimensity 6300', 'MediaTek Dimensity 7050',
  'MediaTek Dimensity 8200', 'MediaTek Dimensity 9300']

const GPU = [
  'Intel UHD Graphics', 'Intel Iris Xe Graphics', 'Intel Arc Graphics', 'Intel Arc 130V', 'Intel Arc 140V', 'Intel Arc 140T', 'Intel Arc A370M', 'Intel Arc A770',
  'AMD Radeon Graphics (integrated)', 'AMD Radeon Vega 7', 'AMD Radeon 610M', 'AMD Radeon 660M', 'AMD Radeon 680M', 'AMD Radeon 760M', 'AMD Radeon 780M',
  'AMD Radeon 880M', 'AMD Radeon 890M', 'AMD Radeon 8060S', 'AMD Radeon RX 6500M', 'AMD Radeon RX 7600', 'AMD Radeon RX 7800 XT',
  'NVIDIA GeForce MX330', 'NVIDIA GeForce MX450', 'NVIDIA GeForce MX550', 'NVIDIA GeForce GTX 1650', 'NVIDIA GeForce RTX 2050',
  ...['3050', '3050 Ti', '3060', '3070', '3080', '4050', '4060', '4070', '4080', '4090', '5050', '5060', '5070', '5070 Ti', '5080', '5090'].map((m) => `NVIDIA GeForce RTX ${m} Laptop GPU`),
  ...['3060', '4060', '4070', '4080', '4090', '5060', '5070', '5080', '5090'].map((m) => `NVIDIA GeForce RTX ${m}`),
  'NVIDIA RTX A500 Laptop GPU', 'NVIDIA RTX A1000 Laptop GPU', 'NVIDIA RTX A2000', 'NVIDIA RTX 2000 Ada', 'NVIDIA RTX 4000 Ada',
  'Apple GPU (integrated)', 'Qualcomm Adreno GPU', 'Arm Mali-G57', 'Arm Mali-G68 MP2', 'Arm Mali-G610',
]

const sizes = (list: number[], unit: string) => list.map((n) => `${n}${unit}`)
const RAM = [...sizes([2, 3, 4, 6, 8, 12, 16, 18, 24, 32, 36, 48, 64, 96, 128], 'GB'),
  '8GB DDR4', '16GB DDR4', '32GB DDR4', '8GB DDR5', '16GB DDR5', '32GB DDR5', '16GB LPDDR5X', '32GB LPDDR5X']
const STORAGE = ['32GB', '64GB', '128GB', '256GB', '512GB', '1TB', '2TB',
  '128GB SSD', '256GB SSD', '512GB SSD', '1TB SSD', '2TB SSD', '4TB SSD', '500GB HDD', '1TB HDD', '2TB HDD', '4TB HDD', '256GB SSD + 1TB HDD']
const SCREEN = ['6.1"', '6.3"', '6.5"', '6.6"', '6.7"', '6.9"', '8.3"', '10.9"', '11"', '11.6"', '12.4"', '13"', '13.3"', '13.6"', '14"', '14.5"',
  '15"', '15.3"', '15.6"', '16"', '17.3"', '21.5"', '23.8"', '24"', '27"', '32"', '34"']
const OS = ['Windows 10 Pro', 'Windows 11 Home', 'Windows 11 Pro', 'macOS', 'ChromeOS', 'Ubuntu', 'Android', 'iOS', 'iPadOS']

/** Suggested values per spec key (keys as used in asset specs). */
export const SPEC_SUGGESTIONS: Record<string, string[]> = {
  cpu: [...INTEL_ULTRA, ...INTEL_CORE_SKUS, ...INTEL_CORE, ...INTEL_OTHER, ...RYZEN, ...APPLE, ...MOBILE],
  gpu: GPU,
  ram: RAM,
  storage: STORAGE,
  screenSize: SCREEN,
  os: OS,
}

/** Workspace values first, then suggestions; duplicates (ignoring case and spaces) removed. */
export function specOptions(key: string, used: string[] = []): string[] {
  const seen = new Set<string>()
  const norm = (v: string) => v.toLowerCase().replace(/\s+/g, '')
  return [...used, ...(SPEC_SUGGESTIONS[key] ?? [])].filter((v) => {
    const k = norm(v)
    if (!v.trim() || seen.has(k)) return false
    seen.add(k)
    return true
  })
}
