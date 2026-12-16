/**
 * Display VND with Vietnamese separators while keeping form state in
 * machine-readable decimal form. Never pass thousands separators to APIs.
 */
export function formatMoneyInput(value: string): string {
  if (!value) return ''
  const cleaned = value.replace(/[^0-9.]/g, '')
  const dot = cleaned.indexOf('.')
  const whole = dot === -1 ? cleaned : cleaned.slice(0, dot)
  const fraction = dot === -1 ? null : cleaned.slice(dot + 1).replace(/\./g, '')
  const formatted = (whole || '0').replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return formatted + (fraction === null ? '' : ',' + fraction)
}

/** Restrict input to digits plus one decimal comma (not a grouping dot). */
export function parseMoneyInput(display: string, precision = 0): string {
  const value = display.trim().replace(/\s/g, '')
  const normalized = value.replace(/[^0-9.,]/g, '')
  const comma = normalized.indexOf(',')
  // Dots represent thousands. Comma is the only decimal separator.
  const whole = (comma === -1 ? normalized : normalized.slice(0, comma)).replace(/\D/g, '')
  const decimals = comma === -1 ? '' : normalized.slice(comma + 1).replace(/\D/g, '').slice(0, precision)
  const integer = whole.replace(/^0+(?=\d)/, '')
  if (!integer && comma === -1) return ''
  return (integer || '0') + (precision > 0 && comma >= 0 ? '.' + decimals : '')
}
