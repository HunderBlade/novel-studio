import type { SegmentationMode } from '@novel-studio/shared';

export function normalizeRawText(input: string): string {
  return input
    .normalize('NFC')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\uFEFF/g, '')
    .replace(/\u0000/g, '');
}

export function segmentParagraphs(
  rawText: string,
  mode: SegmentationMode = 'auto',
): string[] {
  const normalized = normalizeRawText(rawText).trim();
  if (!normalized) return [];

  let resolvedMode: 'blank_line' | 'single_newline' =
    mode === 'auto' ? 'single_newline' : mode;

  if (mode === 'auto') {
    const lines = normalized.split('\n');
    const blankLines = lines.filter((l) => l.trim() === '').length;
    if (lines.length > 1 && blankLines / lines.length >= 0.25) {
      resolvedMode = 'blank_line';
    }
  }

  if (resolvedMode === 'blank_line') {
    return normalized
      .split(/\n\s*\n+/)
      .map((block) => block.replace(/\s*\n\s*/g, ' ').trim())
      .filter((block) => block.length > 0);
  }

  return normalized
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}
