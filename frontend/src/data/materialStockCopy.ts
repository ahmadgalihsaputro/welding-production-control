export interface StockCloseCopy {
  confirm: string
  notice: string
}

export function stockCloseCopy(input: {
  stockMovedAtScan: boolean
  quantity: string
  partNumber: string
  code: string
}): StockCloseCopy {
  if (input.stockMovedAtScan) {
    return {
      confirm: `${input.quantity} pcs ${input.partNumber} dari ${input.code} sudah dikurangi dari Store saat scan. Tandai selesai tanpa mutasi stok tambahan?`,
      notice: `${input.code} selesai. ${input.quantity} pcs ${input.partNumber} sudah tercatat keluar dari Store saat scan.`,
    }
  }
  return {
    confirm: `${input.quantity} pcs ${input.partNumber} dari ${input.code} belum mengubah stok. Tandai selesai dan tambahkan ke stok sekarang?`,
    notice: `${input.code} selesai. ${input.quantity} pcs ${input.partNumber} sudah ditambahkan ke stok.`,
  }
}
