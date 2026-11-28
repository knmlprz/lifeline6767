// Teksty interfejsu w dwóch językach. Domyślnie polski; przełącznik PL / EN w panelu.
// Teksty z paczki danych (etykiety interwencji, pytania do patrolu, powody decyzji) są po polsku;
// w trybie EN używamy ich odpowiedników tam, gdzie paczka je ma (text_en, threshold_notice.en).
import { createContext, useContext } from 'react'
import { fmt } from './theme'

export type Lang = 'pl' | 'en'

// polska odmiana: 1 osoba, 2-4 osoby, 5+ osób (12-14 osób)
function pl3(n: number, one: string, few: string, many: string) {
  const a = Math.abs(Math.round(n))
  if (a === 1) return one
  const d = a % 10
  const dd = a % 100
  return d >= 2 && d <= 4 && !(dd >= 12 && dd <= 14) ? few : many
}
const osob = (n: number) => pl3(n, 'osoba', 'osoby', 'osób')
const osobom = (n: number) => (Math.abs(Math.round(n)) === 1 ? 'osobie' : 'osobom')
const napraw = (n: number) => pl3(n, 'naprawa', 'naprawy', 'napraw')
const naprawach = (n: number) => (n === 1 ? 'naprawie' : 'naprawach')
const mostow = (n: number) => pl3(n, 'most', 'mosty', 'mostów')
const people = (n: number) => (Math.round(n) === 1 ? 'person' : 'people')
const repairs = (n: number) => (n === 1 ? 'repair' : 'repairs')

const pl = {
  htmlLang: 'pl',
  loading: 'Wczytywanie mapy powodzi',
  fatalTitle: 'Nie udało się wczytać danych mapy',
  fatalHint: 'Wgraj pliki z paczki danych do public/data/ i odśwież stronę.',
  langLabel: 'Język',

  tabsLabel: 'Widok',
  tabs: { demo: 'Odbudowa', patrol: 'Patrol', alerts: 'Alerty' },
  eventTitle: (year: string, area: string) => `Powódź ${year}: ${area}`,
  eventLine: (code: string, res: number, range: string) => `${code}. Szkody zmapowane na zdjęciach satelitarnych ${String(res).replace('.', ',')} m, ${range}.`,
  dateLocale: 'pl-PL',

  stages: [
    { title: 'Przed', caption: 'Sieć dróg przed powodzią.' },
    { title: 'Copernicus', caption: 'Copernicus EMS mapuje powódź i uszkodzone drogi na zdjęciach satelitarnych 0,5 m.' },
    { title: 'Szkody', caption: 'Zniszczone i uszkodzone drogi wypadają z sieci.' },
    { title: 'Odcięte', caption: 'Miejscowości, które straciły drogę do szpitala.' },
    { title: 'Odbudowa', caption: 'Najpierw naprawa, która przywraca dostęp największej liczbie osób.' },
  ],
  stepsLabel: 'Kroki pokazu',
  back: 'Wstecz',
  next: 'Dalej',
  restoreNextShort: 'Napraw następne',
  done: 'Gotowe',
  planDoneCaption: (k: number, left: number, T: number) => `${k} ${napraw(k)} za nami. ${fmt(left)} ${osob(left)} nadal bez szpitala w ${T} min.`,

  intro: 'Satelity pokazują, co zostało zniszczone. LIFELINE pokazuje, kogo to odcięło.',
  heroLabel: (T: number) => `bez szpitala w ${T} min*`,
  heroNoRoute: (n: number) => `w tym ${fmt(n)} bez żadnej drogi`,
  heroBack: (n: number, k: number) => `${fmt(n)} z powrotem w zasięgu po ${k} ${naprawach(k)}`,

  cutOffLabel: (T: number) => `bez szpitala w ${T} min*`,
  noRouteSub: (n: number) => `w tym ${fmt(n)} bez żadnej drogi`,
  noRouteAfter: (n: number) => `w tym ${fmt(n)} bez żadnej drogi (po naprawach)`,
  noRouteAll: 'wszyscy z nich nie mają żadnej drogi',
  beforeRepairsParen: ' (przed naprawami)',
  facilities: 'Niedostępne placówki kluczowe',
  beforeRepairs: ' przed naprawami',
  outsideTile: 'odciętych mieszka poza strefą zalania',
  outsideOf: (a: number, b: number) => `${fmt(a)} z ${fmt(b)}. Woda ich nie dotknęła, ale stracili drogę do szpitala.`,
  bestFirst: 'Najlepsza pierwsza interwencja',
  bestPeople: (n: number) => `przywraca dostęp ${fmt(n)} ${osobom(n)}`,
  baseOnly: ' (scenariusz bazowy)',

  thresholdLegend: 'Próg czasu dojazdu do szpitala',
  thresholdNote: 'Parametr ustala centrum zarządzania kryzysowego. Zmiana przelicza liczby, kolory miejscowości i ranking napraw.',
  thresholdToast: (t: number) => `Plan napraw przeliczony dla progu ${t} min.`,
  noLostCounts: 'Liczby osób przy nazwach miejscowości są tylko dla progu domyślnego.',

  scenarioLegend: 'Jak bardzo uszkodzone są niepewne drogi?',
  scenario: {
    optimistic: { label: 'Optymistyczny', note: 'Zamknięte są tylko drogi, które Copernicus oznacza jako zniszczone.' },
    base: { label: 'Bazowy', note: 'Drogi zniszczone i uszkodzone są zamknięte; możliwie uszkodzone pozostają otwarte.' },
    pessimistic: { label: 'Pesymistyczny', note: 'Zamknięta jest każda droga z jakimkolwiek śladem uszkodzenia.' },
  },
  scenarioPlanNote: 'Plan napraw jest liczony dla założenia bazowego.',

  stepThrough: 'Przejdź przez kolejne kroki, aby zobaczyć, kto stracił dostęp.',
  nextIsRepair: 'Dalej: naprawa, która przywraca dostęp największej liczbie osób.',
  restoreFirst: 'Napraw to najpierw',
  restoreNext: 'Napraw następne',
  status: { closed: 'Zniszczona (Copernicus)', likely_closed: 'Uszkodzona, prawdopodobnie nieprzejezdna', unknown: 'Możliwie uszkodzona' } as Record<string, string>,
  bridges: (n: number) => `${n} ${mostow(n)} pod uszkodzeniem`,
  hasBridge: 'Obejmuje most',
  damagedM: (m: number) => `${fmt(m)} m uszkodzeń`,
  gain: (n: number, T: number) => `Przywraca dojazd do szpitala w ${T} min ${fmt(n)} ${osobom(n)}.`,
  noGain: 'Sama ta naprawa nie przywraca jeszcze nikomu dojazdu.',
  paysOffLater: 'Ta droga opłaca się dopiero po wcześniejszych naprawach.',
  orderIsBase: 'Kolejność napraw jest liczona dla założenia bazowego; naprawa przełącza z powrotem na nie.',
  planComplete: 'Plan napraw zakończony',
  planCompleteText: (k: number, back: number, left: number, T: number) =>
    `${k} ${napraw(k)} w kolejności LIFELINE ${pl3(k, 'przywróciła', 'przywróciły', 'przywróciło')} dojazd ${fmt(back)} ${osobom(back)}. ${fmt(left)} ${osob(left)} nadal ${pl3(left, 'nie ma', 'nie mają', 'nie ma')} szpitala w ${T} min.`,
  restoredSoFar: 'Dotąd naprawione',
  toastRestored: (label: string, n: number) => `Naprawiono: ${label}. ${fmt(n)} ${osob(n)} z powrotem w zasięgu.`,
  noResults: (miss: string) => `Brak wyników dostępności. Brakuje: ${miss}. Warstwy Copernicus są prawdziwe.`,
  rankOf: (r: number) => `#${r} w kolejności LIFELINE`,
  alone: (n: number) => (n > 0 ? `sama przywraca dojazd ${fmt(n)} ${osobom(n)}` : 'sama nie przywraca nikomu dojazdu (działa po wcześniejszych naprawach)'),
  calloutGain: (n: number) => `+${fmt(n)} ${osob(n)} z powrotem w zasięgu`,
  calloutNone: 'Nikt jeszcze nie wraca do zasięgu',

  chartTitle: 'Osoby z powrotem w zasięgu po kolejnych naprawach (bazowy)',
  showChart: 'Pokaż wykres',
  showTable: 'Pokaż tabelę',
  strategies: 'Strategie napraw',
  series: { lifeline: 'LIFELINE', largest_road: 'Największa droga', nearest: 'Najbliższe uszkodzenie' },
  repairsCol: 'Naprawy',
  everyoneCut: (n: number) => `wszyscy odcięci (${fmt(n)})`,
  repairsAxis: 'naprawy',
  afterN: (i: number) => `Po ${i} ${naprawach(i)}`,
  thousand: (v: number) => `${fmt(v)} tys.`,
  chartAria: 'Wykres liniowy: osoby z powrotem w zasięgu po każdej naprawie, LIFELINE w porównaniu z dwiema prostszymi kolejnościami',

  legendTitle: 'Na mapie',
  legend: {
    ok: 'Miejscowość ze szpitalem w zasięgu',
    partial: 'Częściowo odcięta',
    cut: 'Odcięta: co najmniej połowa mieszkańców bez dostępu',
    closed: 'Droga zniszczona (Copernicus)',
    likely: 'Droga uszkodzona, prawdopodobnie nieprzejezdna',
    unknown: 'Droga możliwie uszkodzona',
    svc: 'Straż, lekarz, apteka lub policja',
    flood: 'Obszar zalany lub ślad powodzi',
    hatch: 'Nie analizowano: brak zdjęć',
    verify: 'Odcinek do sprawdzenia przez patrol',
    alert: 'Obszar alertu (elipsa EWSS)',
    interventions: 'Typy interwencji',
    reports: 'Meldunki z terenu',
  },
  ivType: {} as Record<string, string>, // etykiety z style.json
  decision: {} as Record<string, string>, // etykiety z style.json

  basemap: 'Podkład OpenStreetMap (wymaga internetu)',
  aboutTitle: 'O danych',
  about1: (code: string) => `Szkody: szybkie mapowanie Copernicus EMS (${code}), interpretacja zdjęć satelitarnych 0,5 m wykonanych około tydzień po kulminacji powodzi, a nie inspekcja w terenie. Dlatego drogi mają klasę pewności, a wynik jest pokazany dla trzech założeń.`,
  about2: 'Drogi, miejscowości i placówki: OpenStreetMap. Ludność: GHSL, w agregacji; bez danych o pojedynczych osobach.',
  about3: (T: number) => `Dostęp oznacza dojazd do szpitala w Kłodzku lub Polanicy-Zdroju w ciągu ${T} min. Ten próg jest parametrem, który ustala użytkownik.`,
  keys: 'Klawisze: → lub spacja dalej, ← wstecz, R od nowa, B podkład',
  credits: 'Źródła danych',

  // mapa
  mapAria: 'Mapa obszaru powodzi, dróg i miejscowości',
  amenity: { fire_station: 'Straż pożarna', doctors: 'Lekarz', pharmacy: 'Apteka', police: 'Policja', townhall: 'Urząd', hospital: 'Szpital' } as Record<string, string>,
  kind: { bridge: 'Most', railway: 'Kolej', road: 'Droga' } as Record<string, string>,
  townCut: 'Odcięta: większość mieszkańców bez szpitala w zasięgu',
  townPartial: 'Częściowo odcięta',
  townOk: 'Szpital w zasięgu',
  residents: (n: number) => `${fmt(n)} mieszkańców (GHSL)`,
  withoutAccess: (n: number) => `${fmt(n)} bez dostępu`,
  hospital: (name: string) => `Szpital, ${name}`,

  // patrol
  patrolTitle: 'Gdzie wysłać patrol najpierw',
  patrolIntro: 'Odcinki, od których stanu zależy najwięcej osób. Meldunek z pozycją Galileo (OSNMA) i EGNOS zmienia status drogi tylko wtedy, gdy wiadomo, której drogi dotyczy.',
  simulated: 'Meldunki symulowane – demonstracja działania',
  atStake: (n: number) => `od tego zależy ${fmt(n)} ${osob(n)}`,
  question: (q: string) => q,
  replay: 'Odtwórz meldunki',
  showVerify: 'Pokaż odcinki do sprawdzenia',
  replaying: 'Odtwarzanie…',
  replayAgain: 'Odtwórz ponownie',
  skip: 'Pokaż wynik',
  phaseBefore: 'Przed meldunkami',
  phaseReport: (id: string) => `Meldunek ${id}`,
  phaseAfter: 'Po meldunkach',
  pCut: (T: number) => `bez szpitala w ${T} min*`,
  pNoRoute: 'bez żadnej drogi',
  pFacilities: 'niedostępne placówki',
  pBand: 'zakres niepewności',
  pFirst: '#1 interwencja',
  newFirst: (label: string, n: number) => `Nowa #1: ${label}. Przywraca dojazd ${fmt(n)} ${osobom(n)}.`,
  reportsTitle: 'Meldunki z terenu',
  reportsWaiting: 'Naciśnij „Odtwórz meldunki”, aby zobaczyć, jak LIFELINE przyjmuje lub odrzuca meldunki.',
  observation: { impassable: 'patrol: nieprzejezdna', passable: 'patrol: przejezdna' } as Record<string, string>,
  roadStatus: { unknown: 'niepewna', likely_closed: 'prawdopodobnie zamknięta', closed: 'zamknięta', open: 'przejezdna' } as Record<string, string>,
  reason: (r: { reason: string }) => r.reason,
  protection: (m: number) => `promień błędu EGNOS ${fmt(m)} m`,
  osnma: (ok: boolean): string => (ok ? 'Galileo OSNMA: uwierzytelniona' : 'Galileo OSNMA: brak uwierzytelnienia'),
  patrolThreshold: (t: number) => `Meldunki są przeliczone dla progu ${t} min.`,
  r4Far: 'Meldunek spoza widoku mapy: mapa przesuwa się do niego.',

  // alerty
  alertsTitle: 'Alerty dla odciętych miejscowości',
  alertsLabel: 'Obszar alertu pod Galileo EWSS (tekst dla SMS/radia)',
  alertsNote: 'Galileo EWSS przesyła tylko zakodowaną wiadomość (122 bity) i obszar elipsy. Pełny tekst jest dla kanałów tekstowych: RCB Alert, radio, aplikacja.',
  alertsHint: 'Kliknij alert, aby pokazać jego obszar na mapie.',
  aStatus: { cut_off: 'odcięta', partial: 'częściowo odcięta', ok: 'dostęp' } as Record<string, string>,
  aPeople: (n: number) => `${fmt(n)} ${osob(n)} bez dostępu`,
  aNoRoute: 'bez żadnej drogi',
  aHelp: 'Pomoc na miejscu',
  aMinutes: (m: number) => `${fmt(m)} min`,
  copy: 'Kopiuj tekst',
  copied: 'Skopiowano',
  alertText: (a: { textPl: string }) => a.textPl,
}

export type Strings = typeof pl

const en: Strings = {
  htmlLang: 'en',
  loading: 'Loading the flood map',
  fatalTitle: 'The map data did not load',
  fatalHint: 'Put the files from the data package into public/data/ and reload.',
  langLabel: 'Language',

  tabsLabel: 'View',
  tabs: { demo: 'Restore', patrol: 'Patrol', alerts: 'Alerts' },
  eventTitle: (year: string, area: string) => `Flood ${year}: ${area}`,
  eventLine: (code: string, res: number, range: string) => `${code}. Damage mapped from ${res} m satellite imagery, ${range}.`,
  dateLocale: 'en-GB',

  stages: [
    { title: 'Before', caption: 'The road network before the flood.' },
    { title: 'Copernicus', caption: 'Copernicus EMS maps the flood and the damaged roads from 0.5 m satellite imagery.' },
    { title: 'Damage', caption: 'Destroyed and damaged roads drop out of the network.' },
    { title: 'Cut off', caption: 'Villages that lost their route to a hospital.' },
    { title: 'Restore', caption: 'The repair that brings the most people back within reach comes first.' },
  ],
  stepsLabel: 'Demo steps',
  back: 'Back',
  next: 'Next',
  restoreNextShort: 'Restore next',
  done: 'Done',
  planDoneCaption: (k: number, left: number, T: number) => `${k} ${repairs(k)} done. ${fmt(left)} ${people(left)} still without a hospital within ${T} minutes.`,

  intro: 'Satellites show what was destroyed. LIFELINE shows who it disconnected.',
  heroLabel: (T: number) => `without a hospital within ${T} min*`,
  heroNoRoute: (n: number) => `including ${fmt(n)} with no route at all`,
  heroBack: (n: number, k: number) => `${fmt(n)} back in reach after ${k} ${repairs(k)}`,

  cutOffLabel: (T: number) => `without a hospital within ${T} min*`,
  noRouteSub: (n: number) => `including ${fmt(n)} with no route at all`,
  noRouteAfter: (n: number) => `including ${fmt(n)} with no route at all (after repairs)`,
  noRouteAll: 'none of them has any route at all',
  beforeRepairsParen: ' (before repairs)',
  facilities: 'Essential facilities unreachable',
  beforeRepairs: ' before repairs',
  outsideTile: 'of the people cut off live outside the flood zone',
  outsideOf: (a: number, b: number) => `${fmt(a)} of ${fmt(b)}. The water never reached them, but they lost their road to a hospital.`,
  bestFirst: 'Best first intervention',
  bestPeople: (n: number) => `restores access for ${fmt(n)} ${people(n)}`,
  baseOnly: ' (base scenario)',

  thresholdLegend: 'Hospital travel-time threshold',
  thresholdNote: 'Set by the crisis centre. Changing it recomputes the numbers, village colours and repair ranking.',
  thresholdToast: (t: number) => `Repair plan recomputed for ${t} minutes.`,
  noLostCounts: 'Counts next to village names exist only for the default threshold.',

  scenarioLegend: 'How damaged are the uncertain roads?',
  scenario: {
    optimistic: { label: 'Optimistic', note: 'Only roads Copernicus marks as destroyed are closed.' },
    base: { label: 'Base', note: 'Destroyed and damaged roads are closed; possibly damaged ones stay open.' },
    pessimistic: { label: 'Pessimistic', note: 'Every road with any sign of damage is closed.' },
  },
  scenarioPlanNote: 'The repair plan is computed for the base assumption.',

  stepThrough: 'Step through the event to see who lost access.',
  nextIsRepair: 'Next: the repair that reconnects the most people.',
  restoreFirst: 'Restore this first',
  restoreNext: 'Restore next',
  status: { closed: 'Destroyed (Copernicus)', likely_closed: 'Damaged, likely impassable', unknown: 'Possibly damaged' },
  bridges: (n: number) => `${n} damaged ${n === 1 ? 'bridge' : 'bridges'}`,
  hasBridge: 'Includes a bridge',
  damagedM: (m: number) => `${fmt(m)} m damaged`,
  gain: (n: number, T: number) => `Brings ${fmt(n)} ${people(n)} back within ${T} minutes of a hospital.`,
  noGain: 'On its own this repair brings no one back in reach yet.',
  paysOffLater: 'This road only pays off now that the earlier repairs are done.',
  orderIsBase: 'The repair order is computed for the base assumption; restoring switches back to it.',
  planComplete: 'Repair plan complete',
  planCompleteText: (k: number, back: number, left: number, T: number) =>
    `${k} ${repairs(k)} in the LIFELINE order brought ${fmt(back)} ${people(back)} back in reach. ${fmt(left)} still have no hospital within ${T} minutes.`,
  restoredSoFar: 'Restored so far',
  toastRestored: (label: string, n: number) => `Restored: ${label}. ${fmt(n)} ${people(n)} back in reach.`,
  noResults: (miss: string) => `Access results are not loaded yet. Missing: ${miss}. The Copernicus layers are real.`,
  rankOf: (r: number) => `#${r} in the LIFELINE order`,
  alone: (n: number) => (n > 0 ? `on its own restores access for ${fmt(n)} ${people(n)}` : 'on its own reconnects no one (pays off after earlier repairs)'),
  calloutGain: (n: number) => `+${fmt(n)} ${people(n)} back in reach`,
  calloutNone: 'No one back in reach yet',

  chartTitle: 'People back in reach per repair (base)',
  showChart: 'Show chart',
  showTable: 'Show table',
  strategies: 'Repair strategies',
  series: { lifeline: 'LIFELINE', largest_road: 'Largest road', nearest: 'Nearest damage' },
  repairsCol: 'Repairs',
  everyoneCut: (n: number) => `everyone cut off (${fmt(n)})`,
  repairsAxis: 'repairs',
  afterN: (i: number) => `After ${i} ${repairs(i)}`,
  thousand: (v: number) => `${fmt(v)}k`,
  chartAria: 'Line chart: people back in reach after each repair, LIFELINE compared with two simpler orders',

  legendTitle: 'On the map',
  legend: {
    ok: 'Village with a hospital in reach',
    partial: 'Partly cut off',
    cut: 'Cut off: at least half the residents without access',
    closed: 'Destroyed road (Copernicus)',
    likely: 'Damaged road, likely impassable',
    unknown: 'Possibly damaged road',
    svc: 'Fire station, doctor, pharmacy or police',
    flood: 'Flooded area or flood trace',
    hatch: 'Not analysed: no imagery',
    verify: 'Road section for a patrol to check',
    alert: 'Alert area (EWSS ellipse)',
    interventions: 'Intervention types',
    reports: 'Field reports',
  },
  ivType: {
    temporary_bridge: 'Temporary bridge', clear_landslide: 'Clear a landslide',
    clear_and_repair: 'Clear and repair', inspect_and_clear: 'Inspect and clear',
  },
  decision: {
    applied: 'Confirmed (Galileo OSNMA + EGNOS)', rejected: 'Rejected: no OSNMA authentication', ambiguous: 'Ambiguous: error radius too large',
  },

  basemap: 'OpenStreetMap background (needs internet)',
  aboutTitle: 'About the data',
  about1: (code: string) => `Damage: Copernicus EMS rapid mapping (${code}), an interpretation of 0.5 m satellite imagery taken about a week after the flood peak, not a field inspection. That is why roads carry a confidence class and the result is shown for three assumptions.`,
  about2: 'Roads, villages and facilities: OpenStreetMap. Population: GHSL, aggregated; no data about individual people.',
  about3: (T: number) => `Access means a drive to the hospital in Kłodzko or Polanica-Zdrój within ${T} minutes. This threshold is a parameter for the user to set.`,
  keys: 'Keys: → or space next, ← back, R restart, B background',
  credits: 'Data sources',

  mapAria: 'Map of the flood area, roads and villages',
  amenity: { fire_station: 'Fire station', doctors: 'Doctor', pharmacy: 'Pharmacy', police: 'Police', townhall: 'Town hall', hospital: 'Hospital' },
  kind: { bridge: 'Bridge', railway: 'Railway', road: 'Road' },
  townCut: 'Cut off: most residents without a hospital in reach',
  townPartial: 'Partly cut off',
  townOk: 'Hospital in reach',
  residents: (n: number) => `${fmt(n)} residents (GHSL)`,
  withoutAccess: (n: number) => `${fmt(n)} without access`,
  hospital: (name: string) => `Hospital, ${name}`,

  patrolTitle: 'Where to send a patrol first',
  patrolIntro: 'Road sections whose state decides access for the most people. A field report with a Galileo (OSNMA) and EGNOS position changes a road only when it is clear which road it is about.',
  simulated: 'Simulated field reports: a demonstration',
  atStake: (n: number) => `${fmt(n)} ${people(n)} depend on it`,
  question: (q: string) => (/przejezdne\?/.test(q) ? 'Is it passable? (assumed closed)' : /zamknięte\?/.test(q) ? 'Is it closed? (assumed passable)' : q),
  replay: 'Replay field reports',
  showVerify: 'Show the sections to check',
  replaying: 'Replaying…',
  replayAgain: 'Replay again',
  skip: 'Show result',
  phaseBefore: 'Before field reports',
  phaseReport: (id: string) => `Report ${id}`,
  phaseAfter: 'After field reports',
  pCut: (T: number) => `without a hospital within ${T} min*`,
  pNoRoute: 'no route at all',
  pFacilities: 'facilities unreachable',
  pBand: 'uncertainty range',
  pFirst: '#1 intervention',
  newFirst: (label: string, n: number) => `New #1: ${label}. Restores access for ${fmt(n)} ${people(n)}.`,
  reportsTitle: 'Field reports',
  reportsWaiting: 'Press “Replay field reports” to see how LIFELINE accepts or rejects reports from the field.',
  observation: { impassable: 'patrol: impassable', passable: 'patrol: passable' },
  roadStatus: { unknown: 'uncertain', likely_closed: 'likely closed', closed: 'closed', open: 'passable' },
  reason: (r: { reason: string; decision?: string; protectionM?: number }) =>
    r.decision === 'applied' ? 'One road within the EGNOS error radius.'
      : r.decision === 'rejected' ? 'Galileo OSNMA: position not authenticated (possible spoofing).'
        : r.decision === 'ambiguous' ? `Several roads within ${r.protectionM ?? ''} m; the report cannot be matched to one road. Needs a report with EGNOS integrity.`
          : r.reason,
  protection: (m: number) => `EGNOS error radius ${fmt(m)} m`,
  osnma: (ok: boolean) => (ok ? 'Galileo OSNMA: authenticated' : 'Galileo OSNMA: not authenticated'),
  patrolThreshold: (t: number) => `Field reports are computed for the ${t}-minute threshold.`,
  r4Far: 'This report is outside the map view: the map moves to it.',

  alertsTitle: 'Alerts for cut-off villages',
  alertsLabel: 'Alert area for Galileo EWSS (text for SMS/radio)',
  alertsNote: 'Galileo EWSS carries only a coded 122-bit message and the ellipse area. The full text is for text channels: RCB Alert SMS, radio, app.',
  alertsHint: 'Click an alert to show its area on the map.',
  aStatus: { cut_off: 'cut off', partial: 'partly cut off', ok: 'access' },
  aPeople: (n: number) => `${fmt(n)} ${people(n)} without access`,
  aNoRoute: 'no route at all',
  aHelp: 'Local help',
  aMinutes: (m: number) => `${fmt(m)} min`,
  copy: 'Copy text',
  copied: 'Copied',
  alertText: (a: { textPl: string; textEn?: string }) => a.textEn || a.textPl,
}

export const STRINGS: Record<Lang, Strings> = { pl, en }

export const LangContext = createContext<Strings>(pl)
export const useT = () => useContext(LangContext)
