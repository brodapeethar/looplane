import Papa from 'papaparse'
import { decimal, parseAmount, validate, type Invoice } from '../shared/batch'

export function parseCSV(text: string) {
  if (text.length > 64 * 1024) throw Error('Choose a CSV file smaller than 64 KB.')
  const { data, errors } = Papa.parse<string[]>(text, { delimiter: ',', skipEmptyLines: 'greedy' })
  if (errors.length) throw Error('Invalid CSV · ' + errors[0].message)
  const header = data.shift()?.map((f) => f.trim().toLowerCase())
  if (!header || header.join(',') !== 'id,from,to,amount' || header.length !== 4)
    throw Error('Use the header id,from,to,amount in that order.')
  if (!data.length) throw Error('Include at least one invoice below the header.')
  return validate(
    data.map(([id, from, to, value, ...rest], i) => {
      if (value === undefined || rest.length) throw Error('Row ' + (i + 2) + ' needs four columns.')
      try {
        return { id, from, to, amount: parseAmount(value) }
      } catch (e) {
        throw Error('Row ' + (i + 2) + ' · ' + (e as Error).message)
      }
    }),
  )
}
export function asCSV(rows: Invoice[]) {
  return Papa.unparse(
    [['id', 'from', 'to', 'amount'], ...rows.map((r) => [r.id, r.from, r.to, decimal(r.amount)])],
    { escapeFormulae: true },
  )
}
export function download(filename: string, text: string) {
  const url = URL.createObjectURL(
    new Blob([text], { type: filename.endsWith('.csv') ? 'text/csv' : 'application/json' }),
  )
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
