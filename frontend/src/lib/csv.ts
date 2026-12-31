export type CsvColumn<T> = [header: string, value: (row: T) => string | number | null | undefined];

/** Spreadsheets run text starting with these as a formula, so it is prefixed to stay plain text. */
const FORMULA_START = /^[=+\-@\t\r]/;

const cell = (value: string | number | null | undefined): string => {
  let text = String(value ?? "");
  if (typeof value === "string" && FORMULA_START.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export const toCsv = <T>(rows: T[], columns: CsvColumn<T>[]): string =>
  [
    columns.map(([header]) => cell(header)),
    ...rows.map((row) => columns.map(([, value]) => cell(value(row)))),
  ]
    .map((line) => line.join(","))
    .join("\r\n");

export function downloadCsv(name: string, csv: string) {
  // The byte order mark makes Excel read Amharic and other non-Latin text correctly
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}
