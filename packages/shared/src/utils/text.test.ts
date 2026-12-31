import { describe, expect, it } from 'vitest';
import {
  countWords,
  estimateTokens,
  foldVietnameseText,
  formatMarker,
  maskApiKey,
  normalizeContextKey,
  stripCodeFence,
} from './text.js';

describe('shared text utils', () => {
  it('folds Vietnamese diacritics and đ/Đ accurately', () => {
    expect(foldVietnameseText('Đường Lâm Tiếng Việt')).toBe('duong lam tieng viet');
    expect(foldVietnameseText('  ĐẤU   GIẢ  ')).toBe('dau gia');
    expect(foldVietnameseText('药老')).toBe('药老');
  });

  it('masks API keys without exposing secrets', () => {
    expect(maskApiKey('')).toBe('');
    expect(maskApiKey('short')).toBe('****');
    expect(maskApiKey('sk-1234567890abcdef')).toBe('sk-1...cdef');
    expect(maskApiKey('AIzaSyD1234567890XYZ')).toBe('AIza...0XYZ');
  });

  it('formats markers with 3 or 4 digits', () => {
    expect(formatMarker(1, 50)).toBe('P001');
    expect(formatMarker(12, 999)).toBe('P012');
    expect(formatMarker(1, 1000)).toBe('P0001');
    expect(formatMarker(1024, 1500)).toBe('P1024');
  });

  it('counts words for Latin and CJK text', () => {
    expect(countWords('Xin chào thế giới', 'vi')).toBe(4);
    expect(countWords('萧炎 紧握 黑戒', 'zh')).toBe(6);
  });

  it('normalizes context keys and strips markdown json fences', () => {
    expect(normalizeContextKey('Trước Đám Đông')).toBe('truoc_dam_dong');
    expect(normalizeContextKey('')).toBe('default');
    expect(stripCodeFence('```json\n{"ok":true}\n```')).toBe('{"ok":true}');
    expect(estimateTokens('你好世界')).toBeGreaterThan(0);
  });
});
