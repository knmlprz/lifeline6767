// Proste ikony 24×24 (obrys) dla typów interwencji. Nazwy jak w style.json → intervention_type[*].icon.
const P: Record<string, string> = {
  bridge: '<path d="M2 7h20"/><path d="M3 7v12M21 7v12"/><path d="M3 18v-1.5a4.5 4.5 0 0 1 9 0V18M12 18v-1.5a4.5 4.5 0 0 1 9 0V18"/>',
  excavator: '<path d="M3 18h11"/><rect x="4" y="13" width="7" height="5" rx="1"/><path d="M11 14l4-6 5 3"/><path d="M20 11l1 4h-4"/>',
  road: '<path d="M8 3 5 21M16 3l3 18"/><path d="M12 4v3M12 10.5v3M12 17v3"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 6 6"/>',
}

export function iconSvg(name: string, cls = ''): string {
  const body = P[name] ?? P.road
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`
}
