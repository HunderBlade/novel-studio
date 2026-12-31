import type { ExportRawStrategy, ExportTitleMode } from '@novel-studio/shared';

export interface ExportChapterData {
  chapterIndex: number;
  titleSource: string;
  titleTranslated: string;
  status: string;
  paragraphs: Array<{ sourceText: string; translatedText: string }>;
}

export interface ExportBookData {
  title: string;
  author: string;
  titleMode: ExportTitleMode;
  includeToc: boolean;
  rawStrategy: ExportRawStrategy;
  includeBom?: boolean;
  chapters: ExportChapterData[];
}

export function resolveExportChapters(book: ExportBookData): Array<{
  chapterIndex: number;
  heading: string;
  paragraphs: string[];
}> {
  const result: Array<{ chapterIndex: number; heading: string; paragraphs: string[] }> = [];
  for (const ch of book.chapters) {
    const hasTranslation = ch.paragraphs.some((p) => p.translatedText.trim().length > 0);
    if (!hasTranslation && book.rawStrategy === 'skip_raw') {
      continue;
    }
    const titleVi = ch.titleTranslated.trim() || ch.titleSource.trim();
    const heading =
      book.titleMode === 'bilingual' && ch.titleTranslated.trim() && ch.titleTranslated.trim() !== ch.titleSource.trim()
        ? `${titleVi} (${ch.titleSource.trim()})`
        : titleVi;

    const paragraphs = ch.paragraphs
      .map((p) => {
        const text = p.translatedText.trim()
          ? p.translatedText
          : book.rawStrategy === 'include_source_fallback'
            ? p.sourceText
            : '';
        return text.trim().normalize('NFC');
      })
      .filter(Boolean);

    if (paragraphs.length === 0) continue;
    result.push({ chapterIndex: ch.chapterIndex, heading: heading.normalize('NFC'), paragraphs });
  }
  return result;
}

export function slugifyFilename(title: string): string {
  const base = title
    .replace(/[đĐ]/g, 'd')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return (base || 'novel-export').slice(0, 60);
}
