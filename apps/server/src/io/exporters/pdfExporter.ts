import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { resolveExportChapters, type ExportBookData } from './types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FONTS_DIR = path.resolve(__dirname, '../../../assets/fonts');

function resolveFontPath(fileName: string): string {
  const candidate = path.join(FONTS_DIR, fileName);
  if (fs.existsSync(candidate)) return candidate;
  const srcFallback = path.resolve(process.cwd(), 'apps/server/assets/fonts', fileName);
  if (fs.existsSync(srcFallback)) return srcFallback;
  throw new Error(`Thiếu font Unicode tiếng Việt offline: ${fileName}`);
}

export async function writePdfExportToFile(book: ExportBookData, tmpFilePath: string): Promise<void> {
  const chapters = resolveExportChapters(book);
  const notoRegular = resolveFontPath('NotoSerif-Regular.ttf');
  const notoBold = resolveFontPath('NotoSerif-Bold.ttf');
  const notoItalic = resolveFontPath('NotoSerif-Italic.ttf');
  const beVietnamBold = resolveFontPath('BeVietnamPro-Bold.ttf');

  await new Promise<void>((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A5',
      margins: { top: 52, bottom: 52, left: 48, right: 48 },
      bufferPages: true,
      info: {
        Title: book.title.normalize('NFC'),
        Author: (book.author || '').normalize('NFC'),
        Creator: 'novel-studio',
      },
    });

    const outStream = fs.createWriteStream(tmpFilePath);
    outStream.on('finish', resolve);
    outStream.on('error', reject);
    doc.on('error', reject);
    doc.pipe(outStream);

    doc.registerFont('NotoSerif', notoRegular);
    doc.registerFont('NotoSerif-Bold', notoBold);
    doc.registerFont('NotoSerif-Italic', notoItalic);
    doc.registerFont('BeVietnamPro-Bold', beVietnamBold);

    doc.moveDown(6);
    doc.font('BeVietnamPro-Bold').fontSize(22).fillColor('#181A1F').text(book.title.normalize('NFC'), {
      align: 'center',
    });
    if (book.author.trim()) {
      doc.moveDown(1);
      doc
        .font('NotoSerif-Italic')
        .fontSize(12)
        .fillColor('#565D68')
        .text(`Tác giả: ${book.author.trim().normalize('NFC')}`, { align: 'center' });
    }

    for (const ch of chapters) {
      doc.addPage();
      doc.outline.addItem(ch.heading);
      doc.font('BeVietnamPro-Bold').fontSize(15).fillColor('#181A1F').text(ch.heading, {
        align: 'left',
      });
      doc.moveDown(1);

      doc.font('NotoSerif').fontSize(10.5).fillColor('#1F1D1A');
      for (const p of ch.paragraphs) {
        doc.text(p.normalize('NFC'), {
          align: 'justify',
          lineGap: 3.5,
          paragraphGap: 6,
        });
      }
    }

    const pageRange = doc.bufferedPageRange();
    for (let i = 1; i < pageRange.count; i++) {
      doc.switchToPage(i);
      doc
        .font('NotoSerif')
        .fontSize(8.5)
        .fillColor('#777C85')
        .text(`${i}`, 48, doc.page.height - 34, {
          width: doc.page.width - 96,
          align: 'center',
          lineBreak: false,
        });
    }

    doc.end();
  });
}
