// Minimal RFC-4180-style CSV parser (quoted fields, "" escapes, CRLF/LF). No deps.

/** Parse CSV text into { header: string[], rows: string[][] }. */
export function parseCSV(text) {
  const rows = [];
  let row = [], field = '', inQ = false, i = 0;
  const n = text.length;
  if (text.charCodeAt(0) === 0xfeff) i = 1; // BOM
  for (; i < n; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQ = false;
      } else field += ch;
    } else if (ch === '"') {
      inQ = true;
    } else if (ch === ',') {
      row.push(field); field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  const header = rows.shift() || [];
  return { header, rows };
}

/** Map header names -> column index. */
export function columnIndex(header) {
  const idx = {};
  header.forEach((h, k) => { idx[h.trim()] = k; });
  return idx;
}
