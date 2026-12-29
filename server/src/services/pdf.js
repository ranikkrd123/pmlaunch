import path from 'node:path';
import PDFDocument from 'pdfkit';

const ASSETS = path.join(import.meta.dirname, '../assets');
export const LOGO_FILE = path.join(ASSETS, 'logo.png');
/** Noto Sans Devanagari covers English and Hindi. Characters of other scripts are shown as "?". */
export const plain = (v) => String(v ?? '').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/[^\n\x20-\x7e\u00a0-\u00ff\u0900-\u097f\u200c\u200d\u20b9]/gu, '?');
export function newPdf(options) {
  const doc = new PDFDocument({ size: 'A4', margin: 36, ...options });
  doc.registerFont('Body', path.join(ASSETS, 'fonts/NotoSansDevanagari-Regular.ttf'));
  doc.registerFont('Strong', path.join(ASSETS, 'fonts/NotoSansDevanagari-Bold.ttf'));
  return doc;
}
/** Draws a table with a repeated heading row. `columns`: { title, w, get }. */
export function drawTable(doc, columns, rows) {
  const { left } = doc.page.margins;
  const width = doc.page.width - left * 2;
  const bottom = doc.page.height - 50;
  const total = columns.reduce((s, c) => s + c.w, 0);
  const widths = columns.map((c) => (c.w / total) * width);
  const draw = (values, bold) => {
    doc.font(bold ? 'Strong' : 'Body').fontSize(8);
    const texts = values.map(plain);
    const height = Math.max(...texts.map((t, i) => doc.heightOfString(t, { width: widths[i] - 8 }))) + 8;
    if (doc.y + height > bottom) { doc.addPage(); if (!bold) draw(columns.map((c) => c.title), true); doc.font('Body').fontSize(8); }
    const y = doc.y;
    if (bold) doc.rect(left, y, width, height).fill('#eef1f6');
    doc.fillColor('#191919');
    let x = left;
    texts.forEach((t, i) => { doc.text(t, x + 4, y + 4, { width: widths[i] - 8 }); x += widths[i]; });
    doc.moveTo(left, y + height).lineTo(left + width, y + height).lineWidth(0.5).strokeColor('#dcdfe5').stroke();
    doc.x = left; doc.y = y + height;
  };
  draw(columns.map((c) => c.title), true);
  rows.forEach((r) => draw(columns.map((c) => c.get(r)), false));
  doc.moveDown();
}
export function numberPages(doc) {
  const { left } = doc.page.margins;
  const pages = doc.bufferedPageRange();
  for (let i = 0; i < pages.count; i += 1) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0; // otherwise text this low starts a new page
    doc.font('Body').fontSize(8).fillColor('#888').text(`Page ${i + 1} of ${pages.count}`, left, doc.page.height - 30, { width: doc.page.width - left * 2, align: 'right' });
  }
}
// A leading = + - @ would run as a formula when the file is opened in a spreadsheet.
const cell = (v) => {
  let text = v == null ? '' : String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};
/** The first character makes Excel read the file as UTF-8, so Hindi stays readable. */
export const csv = (lines) => `\ufeff${lines.map((l) => l.map(cell).join(',')).join('\r\n')}\r\n`;
