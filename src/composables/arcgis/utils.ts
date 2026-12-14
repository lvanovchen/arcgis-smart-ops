/** 长度格式化：米 / 千米 */
export function formatLength(meters: number): string {
  if (!Number.isFinite(meters)) return '—'
  if (Math.abs(meters) >= 1000) return `${(meters / 1000).toFixed(2)} km`
  return `${meters.toFixed(1)} m`
}

/** 面积格式化：平方米 / 公顷 / 平方千米 */
export function formatArea(squareMeters: number): string {
  if (!Number.isFinite(squareMeters)) return '—'
  const value = Math.abs(squareMeters)
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)} km²`
  if (value >= 10_000) return `${(value / 10_000).toFixed(2)} 公顷`
  return `${value.toFixed(1)} m²`
}

/** 转义 HTML，避免服务端属性值注入 */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case '&':
        return '&amp;'
      case '<':
        return '&lt;'
      case '>':
        return '&gt;'
      case '"':
        return '&quot;'
      default:
        return '&#39;'
    }
  })
}

/** 属性值展示格式化 */
export function formatAttributeValue(value: unknown): string {
  if (value === null || value === undefined) return '—'
  if (value instanceof Date) return value.toLocaleString()
  if (typeof value === 'number') {
    return Number.isInteger(value) ? String(value) : value.toFixed(4)
  }
  return String(value)
}
