// Kolory sprawdzone walidatorem palety (CVD i kontrast). Szczegóły w README.
export const COLORS = {
  night: '#0E2129', // tło mapy: woda nocą
  valley: '#14303A', // obszar analizy (AOI)
  aoiLine: '#4C6B75',
  road: '#8FA6AD',
  connected: '#26B496', // miejscowość z dostępem (wypełniona kropka)
  cut: '#FF5B4A', // miejscowość odcięta (pierścień, pulsuje)
  noAccess: '#56707A',
  highlight: '#F4F7F5', // rekomendowana naprawa
} as const

// Wykres strategii (jasny panel). LIFELINE wyróżniony, baseline'y z innym wzorem linii.
export const SERIES = {
  lifeline: { color: '#0B8A74', dash: '' },
  nearest: { color: '#5560B8', dash: '6 4' },
  largest_road: { color: '#C0661A', dash: '2 3' },
} as const

const nf = new Intl.NumberFormat('en-US')
export const fmt = (n: number) => nf.format(Math.round(n))

export const STAGES = [
  { key: 'before', title: 'Before', caption: 'The road network before the flood. Every village can reach a hospital or aid point.' },
  { key: 'copernicus', title: 'Copernicus', caption: 'Copernicus EMS maps the flood and the damaged roads from 0.5 m satellite imagery.' },
  { key: 'damage', title: 'Damage', caption: 'Destroyed and damaged roads drop out of the network.' },
  { key: 'cutoff', title: 'Cut off', caption: 'Villages with no route to a hospital or aid point within the time limit.' },
  { key: 'restore', title: 'Restore', caption: 'The repair that brings the most people back within reach comes first.' },
] as const
