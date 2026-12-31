import {
  AlignmentType,
  Document,
  HeadingLevel,
  Packer,
  PageBreak,
  Paragraph,
  TableOfContents,
  TextRun,
} from 'docx';
import { resolveExportChapters, type ExportBookData } from './types.js';

export async function buildDocxExport(book: ExportBookData): Promise<Buffer> {
  const chapters = resolveExportChapters(book);
  const children: Array<Paragraph | TableOfContents> = [];

  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 2400, after: 400 },
      children: [
        new TextRun({
          text: book.title.normalize('NFC'),
          bold: true,
          size: 48,
          font: 'Noto Serif',
        }),
      ],
    }),
  );

  if (book.author.trim()) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 800 },
        children: [
          new TextRun({
            text: `Tác giả: ${book.author.trim().normalize('NFC')}`,
            italics: true,
            size: 26,
            font: 'Noto Serif',
          }),
        ],
      }),
    );
  }

  if (book.includeToc && chapters.length > 0) {
    children.push(new Paragraph({ children: [new PageBreak()] }));
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        children: [new TextRun({ text: 'Mục lục', font: 'Be Vietnam Pro', bold: true })],
      }),
    );
    children.push(
      new TableOfContents('Mục lục', {
        hyperlink: true,
        headingStyleRange: '1-2',
      }),
    );
  }

  for (const ch of chapters) {
    children.push(new Paragraph({ children: [new PageBreak()] }));
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        spacing: { after: 280 },
        children: [
          new TextRun({
            text: ch.heading,
            font: 'Be Vietnam Pro',
            bold: true,
            size: 32,
          }),
        ],
      }),
    );

    for (const p of ch.paragraphs) {
      children.push(
        new Paragraph({
          alignment: AlignmentType.JUSTIFIED,
          spacing: { after: 160, line: 340 },
          children: [
            new TextRun({
              text: p,
              font: 'Noto Serif',
              size: 24,
            }),
          ],
        }),
      );
    }
  }

  const doc = new Document({
    creator: book.author || 'novel-studio',
    title: book.title.normalize('NFC'),
    features: {
      updateFields: true,
    },
    sections: [{ children }],
  });

  return Packer.toBuffer(doc);
}
