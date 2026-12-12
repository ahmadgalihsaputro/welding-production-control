// Input hitung fisik: kosong atau pecahan invalid. Nol hanya valid bila diketik eksplisit.
export function parsePhysicalCount(raw: string): number | null {
  const text = raw.trim()
  if (!/^\d+$/.test(text)) return null
  return Number(text)
}
