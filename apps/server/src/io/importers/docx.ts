import mammoth from 'mammoth';
import JSZip from 'jszip';
import { XMLParser } from 'fast-xml-parser';
import { normalizeRawText } from '../segmentation.js';

function decodeEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

export async function importDocxBuffer(buffer: Buffer): Promise<string> {
  try {
    const result = await mammoth.convertToHtml({ buffer });
    const text = result.value
      .replace(/<\/(p|h[1-6]|li|div|blockquote)>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '');
    const normalized = normalizeRawText(decodeEntities(text));
    if (normalized.trim()) return normalized;
  } catch {
  }

  const zip = await JSZip.loadAsync(buffer);
  const docFile = zip.file('word/document.xml');
  if (!docFile) throw new Error('File DOCX không hợp lệ (thiếu word/document.xml).');
  const xml = await docFile.async('string');
  const parser = new XMLParser({ ignoreAttributes: true });
  const parsed = parser.parse(xml) as {
    'w:document'?: { 'w:body'?: { 'w:p'?: unknown } };
  };

  const collectText = (node: unknown): string => {
    if (typeof node === 'string') return node;
    if (Array.isArray(node)) return node.map(collectText).join('');
    if (node && typeof node === 'object') {
      const obj = node as Record<string, unknown>;
      if ('w:t' in obj) return collectText(obj['w:t']);
      return Object.values(obj).map(collectText).join('');
    }
    return '';
  };

  const rawParas = parsed['w:document']?.['w:body']?.['w:p'];
  const list = Array.isArray(rawParas) ? rawParas : rawParas ? [rawParas] : [];
  return normalizeRawText(list.map(collectText).filter(Boolean).join('\n'));
}
