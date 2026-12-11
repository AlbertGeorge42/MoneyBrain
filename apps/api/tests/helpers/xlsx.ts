import ExcelJS from 'exceljs'

interface XlsxSheetInput {
  name: string
  rows: ReadonlyArray<ReadonlyArray<string | number | Date | null>>
}

/** 测试用 xlsx 构造器：每张表按行写入，首行由调用方给表头。 */
export async function xlsxBuffer(sheets: readonly XlsxSheetInput[]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook()
  for (const sheet of sheets) {
    const worksheet = workbook.addWorksheet(sheet.name)
    for (const row of sheet.rows) worksheet.addRow([...row])
  }
  const written = await workbook.xlsx.writeBuffer()
  return Buffer.from(written as unknown as Uint8Array)
}
