import type { SegmentationMode } from '@novel-studio/shared';
import { normalizeRawText, segmentParagraphs } from './segmentation.js';

export interface SplitChapter {
  titleSource: string;
  paragraphs: string[];
}

const CHAPTER_HEADING_PATTERNS: RegExp[] = [
  /^(?:Chương|Hồi|Quyển|Phần|Tập|Ngoại truyện|Lời mở đầu)\s+(?:[0-9]+|[IVXLCDM]+)\b.*$/i,
  /^(?:第\s*[0-9零一二三四五六七八九十百千万兩两]+\s*[章回節节卷集部篇]|楔子|序章|番外|后记|後記).*$/,
  /^(?:第\s*[0-9一二三四五六七八九十百千]+\s*[話話章巻部]|プロローグ|エピローグ).*$/,
  /^(?:제?\s*[0-9]+\s*(?:화|장|부|권)|프롤로그|에필로그|외전).*$/,
  /^(?:Chapter|Part|Book|Prologue|Epilogue|Interlude)(?:\s+(?:[0-9]+|[IVXLCDM]+))?\b.*$/i,
  /^(?:Kapitel|Teil|Prolog|Epilog)\s+(?:[0-9]+|[IVXLCDM]+)\b.*$/i,
];

const DIALOGUE_LEAD_REGEX = /^["“”'‘’「『《—–-]/;

export function isChapterHeading(rawLine: string): boolean {
  const line = rawLine.trim();
  if (!line || line.length > 120) return false;
  if (DIALOGUE_LEAD_REGEX.test(line)) return false;
  return CHAPTER_HEADING_PATTERNS.some((pattern) => pattern.test(line));
}

export function splitIntoChapters(
  rawText: string,
  options?: { segmentationMode?: SegmentationMode; fallbackTitle?: string },
): SplitChapter[] {
  const text = normalizeRawText(rawText);
  const mode = options?.segmentationMode ?? 'auto';
  const lines = text.split('\n');

  const chapters: Array<{ title: string; bodyLines: string[] }> = [];
  let current: { title: string; bodyLines: string[] } | null = null;
  let preamble: string[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed && isChapterHeading(trimmed)) {
      if (current) {
        chapters.push(current);
      } else if (preamble.some((l) => l.trim().length > 0)) {
        chapters.push({ title: 'Mở đầu', bodyLines: preamble });
        preamble = [];
      }
      current = { title: trimmed, bodyLines: [] };
    } else if (current) {
      current.bodyLines.push(rawLine);
    } else {
      preamble.push(rawLine);
    }
  }

  if (current) {
    chapters.push(current);
  }

  if (chapters.length === 0) {
    const paragraphs = segmentParagraphs(text, mode);
    if (paragraphs.length === 0) return [];
    return [
      {
        titleSource: options?.fallbackTitle ?? 'Chương 1',
        paragraphs,
      },
    ];
  }

  return chapters
    .map((ch) => ({
      titleSource: ch.title,
      paragraphs: segmentParagraphs(ch.bodyLines.join('\n'), mode),
    }))
    .filter((ch) => ch.paragraphs.length > 0);
}
