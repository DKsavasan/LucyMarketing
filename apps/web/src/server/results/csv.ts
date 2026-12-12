/** Spreadsheets run any cell that starts with one of these as a formula, even from a file. A leading apostrophe makes it plain text. */
const FORMULA = /^[\s]*[=+\-@\t\r＝＋－＠|]/;

export type CsvCell = string | number | boolean | null | undefined;
export function csvCell(value: CsvCell): string {
  if (value === null || value === undefined) return "";
  // Numbers are ours and stay numbers, so a negative one can still be added up
  if (typeof value === "number") return Number.isFinite(value) ? String(Math.round(value * 1e6) / 1e6) : "";
  if (typeof value === "boolean") return value ? "yes" : "no";
  const text = FORMULA.test(value) ? `'${value}` : value;
  return /[",\r\n;\t]|^\s|\s$/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
export const csvLine = (cells: CsvCell[]): string => `${cells.map(csvCell).join(",")}\r\n`;

/** Sends rows as they are made. The mark at the start tells Excel the file is UTF-8. */
export function csvStream(rows: Iterable<CsvCell[]> | AsyncIterable<CsvCell[]>): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const iterator = Symbol.asyncIterator in rows ? rows[Symbol.asyncIterator]() : rows[Symbol.iterator]();
  let started = false;
  return new ReadableStream({
    async pull(controller) {
      if (!started) { started = true; controller.enqueue(encoder.encode("﻿")); }
      let part = "";
      for (let i = 0; i < 200; i++) {
        const next = await iterator.next();
        if (next.done) { if (part) controller.enqueue(encoder.encode(part)); controller.close(); return; }
        part += csvLine(next.value);
      }
      controller.enqueue(encoder.encode(part));
    },
    async cancel() { await iterator.return?.(); },
  });
}
export const csvName = (parts: (string | null | undefined)[]): string =>
  `${parts.filter(Boolean).join(" ").normalize("NFKD").replace(/[^\w. -]+/g, "").trim().replace(/\s+/g, "-").toLowerCase().slice(0, 100) || "results"}.csv`;
