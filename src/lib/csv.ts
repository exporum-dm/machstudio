/** Neutralize spreadsheet formulas before quoting a CSV cell. */
export function csvCell(cell: unknown): string {
  const value = String(cell);
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function serializeCsv(table: string[][]): string {
  return table.map((row) => row.map(csvCell).join(",")).join("\n");
}
