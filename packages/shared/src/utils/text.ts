export const MARKER_LINE_REGEX = /^\[(P\d{3,5})\]\s*(.*)$/;

export function foldVietnameseText(input: string): string {
  return input
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[đĐ]/g, 'd')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
}

export function maskApiKey(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return '';
  if (trimmed.length <= 8) return '****';
  const prefix = trimmed.slice(0, Math.min(4, Math.floor(trimmed.length / 4)));
  const suffix = trimmed.slice(-4);
  return `${prefix}...${suffix}`;
}

export function formatMarker(seq: number, total: number): string {
  const width = total >= 1000 ? 4 : 3;
  return `P${String(seq).padStart(width, '0')}`;
}

export function countWords(text: string, lang?: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  const normalizedLang = (lang ?? '').toLowerCase();
  if (normalizedLang.startsWith('zh') || normalizedLang.startsWith('ja')) {
    return cleaned.replace(/\s+/g, '').length;
  }
  const cjkChars = (cleaned.match(/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/g) ?? []).length;
  if (cjkChars > cleaned.length * 0.4) {
    return cleaned.replace(/\s+/g, '').length;
  }
  return cleaned.split(/\s+/).filter(Boolean).length;
}

export function normalizeContextKey(input?: string): string {
  const folded = foldVietnameseText(input ?? '');
  if (!folded) return 'default';
  return folded.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'default';
}

export function estimateTokens(text: string): number {
  if (!text) return 0;
  const cjkCount = (text.match(/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/g) ?? []).length;
  const nonCjkCount = Math.max(0, text.length - cjkCount);
  return Math.ceil(cjkCount * 0.8 + nonCjkCount / 3.5);
}

export function stripCodeFence(text: string): string {
  const trimmed = text.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
}
