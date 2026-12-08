export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c])
}

const marks = {
  van:'<path d="M2 6h12v10H2zM14 9h4l4 4v3h-8z"/><circle cx="6" cy="17" r="2"/><circle cx="18" cy="17" r="2"/><path d="M4 3h7M0 9h4"/>',
  box:'<path d="m3 7 9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5v4"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 6.5V12l4 2"/>',
  fuel:'<path d="M3 21h11M5 21V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v17M5 10h8m0 3h2a2 2 0 0 1 2 2v2a2 2 0 0 0 4 0V9l-4-4m2 2v3a1 1 0 0 0 1 1h1"/>',
  road:'<circle cx="4" cy="18" r="2"/><circle cx="20" cy="6" r="2"/><path d="M6 18h6a3 3 0 0 0 3-3v-6a3 3 0 0 1 3-3M10 5h-5m0 0 2-2m-2 2 2 2"/>',
  arrow:'<path d="M4 12h15m-6-6 6 6-6 6"/>',
  left:'<path d="M20 12H5m6-6-6 6 6 6"/>',
  book:'<path d="M12 6c-3-2-6-2-10-1v14c4-1 7-1 10 1 3-2 6-2 10-1V5c-4-1-7-1-10 1zm0 0v14"/>',
  cash:'<rect x="2.5" y="5.5" width="19" height="13" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M5.5 10V8.5H7m10 7h1.5V14"/>',
  trophy:'<path d="M7 3h10v5c0 4-2 6-5 6s-5-2-5-6zM7 5H3v2c0 3 2 4 5 4m9-6h4v2c0 3-2 4-5 4m-4 3v5m-4 2h8"/>',
  archive:'<path d="M3 4h18v5H3zM5 9v11h14V9m-10 4h6"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 11h18"/>',
  pin:'<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0z"/><circle cx="12" cy="10" r="2.2"/>',
  signal:'<rect x="7" y="2" width="10" height="17" rx="4"/><path d="M12 19v3"/><circle cx="12" cy="7" r="1"/><circle cx="12" cy="13" r="1"/>',
  check:'<path d="m4 12 5 5L21 5"/>',
  flag:'<path d="M4 22V3m0 1c6-4 10 4 16 0v10c-7 3-10-4-16 0"/>',
  reset:'<path d="M3 11a9 9 0 1 1 2 7M3 5v6h6"/>',
  user:'<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  layers:'<path d="m2 8 10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5"/>',
  help:'<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 4 2c-1.2.8-1.5 1.4-1.5 2.6M12 17v.1"/>',
  pause:'<path d="M8 5v14m8-14v14"/>',
  plus:'<path d="M12 4v16M4 12h16"/>',
  minus:'<path d="M4 12h16"/>'
}

export function icon(name) {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="icon">'+marks[name]+'</svg>'
}

export const dateLabel = (day, short = false) => day ? new Intl.DateTimeFormat('en-US', { timeZone:'UTC', weekday:short ? undefined : 'long', month:short ? 'short' : 'long', day:'numeric', year:'numeric' }).format(new Date(day+'T12:00:00Z')) : ''
export const difficultyName = (value) => ({entry:'Easy',regular:'Regular',challenge:'Challenge',standard:'Regular'})[value] || value || ''
export const gallons = value => value + ' gal'
export const money = value => '$' + value

// Archived edits may use either calendar compiler's original wording.
export function remixLabel(label) {
  return label
    .replace(/ (?:travel )?ticks?$/, ' gal')
    .replace(/(green(?: departures)? )(\d+–\d+) to (\d+–\d+)$/, '$1after $2 gal used → after $3 gal used')
}
export function windowsText(edge,capacity) {
  const ranges = []
  for (const [open,close] of edge.windows) {
    const full = capacity - Math.max(0,open)
    const low = capacity - Math.min(capacity,close) + 1
    if (low <= full) ranges.push(low === full ? String(low) : low + '–' + full)
  }
  return ranges.length ? ranges.join(' or ') + ' gal left' : ''
}
export const btn = (command,label,klass='button',ico='') => '<button type="button" class="'+klass+'" data-do="'+esc(command)+'">'+(ico ? icon(ico) : '')+esc(label)+'</button>'
export const link = (href,label,klass='button',ico='') => '<a class="'+klass+'" href="'+esc(href)+'">'+(ico ? icon(ico) : '')+esc(label)+'</a>'
