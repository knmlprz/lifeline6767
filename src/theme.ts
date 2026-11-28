// Kolory sprawdzone walidatorem palety (CVD i kontrast). Szczegóły w README.
export const COLORS = {
  night: '#0E2129', // tło mapy: woda nocą
  valley: '#14303A', // obszar analizy (AOI)
  aoiLine: '#4C6B75',
  road: '#7F969D',
  connected: '#26B496', // miejscowość z dostępem (wypełniona kropka)
  partial: '#E8B23A', // częściowo odcięta (wypełniona, bursztyn)
  cut: '#FF5B4A', // odcięta (pusty pierścień, pulsuje)
  highlight: '#F4F7F5', // rekomendowana naprawa
  service: '#B9C7CB',
  verify: '#F39C12', // fallback, gdy style.json nie ma verify_priority
  alert: '#F4F7F5',
} as const

// Wykres strategii (jasny panel). LIFELINE wyróżniony, baseline'y z innym wzorem linii.
export const SERIES = {
  lifeline: { color: '#0B8A74', dash: '' },
  largest_road: { color: '#C0661A', dash: '2 3' },
  nearest: { color: '#5560B8', dash: '6 4' },
} as const

// Polski zapis liczb: spacja (nierozdzielająca) jako separator tysięcy, także dla 4 cyfr ("5 150").
let numLang: 'pl' | 'en' = 'pl'
export const setNumberLang = (l: 'pl' | 'en') => { numLang = l }
const nf = new Intl.NumberFormat('en-US')
export const fmt = (n: number) => {
  const s = nf.format(Math.round(n))
  return numLang === 'pl' ? s.replace(/,/g, ' ') : s
}

export const STAGE_KEYS = ['before', 'copernicus', 'damage', 'cutoff', 'restore'] as const
