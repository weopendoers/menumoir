function requireValue(valid,message){if(!valid)throw Error(message)}
function offsetString(ms) {
  const minutes = Math.abs(ms / 60000)
  const pad = n => String(n).padStart(2, '0')
  return (ms < 0 ? '-' : '+') + pad(Math.floor(minutes / 60)) + ':' + pad(minutes % 60)
}

function formatter(zone) {
  requireValue(typeof zone === 'string' && /^(?:UTC|GMT|[A-Za-z_]+\/[A-Za-z0-9_+/-]+)$/.test(zone), 'Enter an IANA time zone.')
  try {
    return new Intl.DateTimeFormat('sv-SE', { timeZone: zone, dateStyle: 'short', timeStyle: 'medium' })
  } catch {
    requireValue(false, 'Unknown time zone.')
  }
}

function wallTime(fmt, ms) {
  return fmt.format(ms).replace(' ', 'T')
}

export function clock(zone = Intl.DateTimeFormat().resolvedOptions().timeZone, date = new Date()) {
  requireValue(Number.isFinite(date.getTime()), 'Invalid time.')
  const local = wallTime(formatter(zone), date)
  const offset = offsetString(Date.parse(local + 'Z') - Math.floor(date.getTime() / 1000) * 1000)
  return { local, zone, offset }
}

export function resolveTime({ local, zone, offset }) {
  requireValue(typeof local === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/.test(local), 'Enter the local date and time.')
  const full = local.length === 16 ? local + ':00' : local
  const naive = Date.parse(full + 'Z')
  requireValue(Number.isFinite(naive) && new Date(naive).toISOString().startsWith(full), 'Invalid date or time.')
  const fmt = formatter(zone)
  // Sample both sides of possible offset changes, including non-hour DST transitions.
  const deltas = new Set([-1, 0, 1].map(day => {
    const t = naive + day * 86400000
    return Date.parse(wallTime(fmt, t) + 'Z') - t
  }))
  const matches = [...deltas].filter(d => wallTime(fmt, naive - d) === full)
  requireValue(matches.length, 'The clocks skip this local time. Choose another time.')
  const delta = matches.length === 1 ? matches[0] : matches.find(d => offsetString(d) === offset)
  requireValue(delta !== undefined, 'This local time occurs twice. Choose a UTC offset of ' + matches.map(offsetString).join(' or '))
  return { local, zone, at: new Date(naive - delta).toISOString(), offset: offsetString(delta) }
}

