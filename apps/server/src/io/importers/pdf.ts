import { extractText } from 'unpdf';
import { AppError } from '../../utils/errors.js';
import { normalizeRawText } from '../segmentation.js';

export async function importPdfBuffer(buffer: Buffer): Promise<{
  text: string;
  totalPages: number;
}> {
  const data = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const result = await extractText(data, { mergePages: false });
  const pages = Array.isArray(result.text) ? result.text : [String(result.text ?? '')];
  const totalPages = result.totalPages || pages.length;
  const combined = normalizeRawText(pages.join('\n\n'));
  const nonWsChars = combined.replace(/\s+/g, '').length;

  if (nonWsChars === 0 || (totalPages >= 2 && nonWsChars / totalPages < 25)) {
    throw new AppError('IMPORT_PDF_NO_TEXT_LAYER', {
      details: { totalPages, nonWsChars },
    });
  }

  return { text: combined, totalPages };
}
