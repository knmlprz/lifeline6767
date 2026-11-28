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
} as const

// Wykres strategii (jasny panel). LIFELINE wyróżniony, baseline'y z innym wzorem linii.
export const SERIES = {
  lifeline: { color: '#0B8A74', dash: '' },
  largest_road: { color: '#C0661A', dash: '2 3' },
  nearest: { color: '#5560B8', dash: '6 4' },
} as const

const nf = new Intl.NumberFormat('en-US')
export const fmt = (n: number) => nf.format(Math.round(n))

export const STAGES = [
  { key: 'before', title: 'Before', caption: 'The road network before the flood.' },
  { key: 'copernicus', title: 'Copernicus', caption: 'Copernicus EMS maps the flood and the damaged roads from 0.5 m satellite imagery.' },
  { key: 'damage', title: 'Damage', caption: 'Destroyed and damaged roads drop out of the network.' },
  { key: 'cutoff', title: 'Cut off', caption: 'Villages that lost their route to a hospital.' },
  { key: 'restore', title: 'Restore', caption: 'The repair that brings the most people back within reach comes first.' },
] as const

export const SCENARIO_TEXT = {
  optimistic: { label: 'Optimistic', note: 'Only roads Copernicus marks as destroyed are closed.' },
  base: { label: 'Base', note: 'Destroyed and damaged roads are closed; possibly damaged ones stay open.' },
  pessimistic: { label: 'Pessimistic', note: 'Every road with any sign of damage is closed.' },
} as const
