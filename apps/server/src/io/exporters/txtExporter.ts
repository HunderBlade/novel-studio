import { resolveExportChapters, type ExportBookData } from './types.js';

export function buildTxtExport(book: ExportBookData): Buffer {
  const chapters = resolveExportChapters(book);
  const parts: string[] = [];

  parts.push(book.title.normalize('NFC'));
  if (book.author.trim()) parts.push(`Tác giả: ${book.author.trim().normalize('NFC')}`);
  parts.push('');

  for (const ch of chapters) {
    parts.push('='.repeat(40));
    parts.push(ch.heading);
    parts.push('='.repeat(40));
    parts.push('');
    for (const p of ch.paragraphs) {
      parts.push(p);
      parts.push('');
    }
  }

  const content = (book.includeBom ? '\uFEFF' : '') + parts.join('\n');
  return Buffer.from(content, 'utf8');
}
