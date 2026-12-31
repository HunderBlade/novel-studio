import iconv from 'iconv-lite';
import jschardet from 'jschardet';

export interface DecodedTxtResult {
  text: string;
  detectedEncoding: string;
  candidates: string[];
}

const COMMON_ENCODINGS = ['utf-8', 'utf-16le', 'utf-16be', 'gb18030', 'gbk', 'big5', 'shift_jis', 'euc-kr', 'windows-1252'];

export function decodeTxtBuffer(buffer: Buffer, forcedEncoding?: string): DecodedTxtResult {
  if (forcedEncoding && iconv.encodingExists(forcedEncoding)) {
    return {
      text: iconv.decode(buffer, forcedEncoding),
      detectedEncoding: forcedEncoding.toLowerCase(),
      candidates: COMMON_ENCODINGS,
    };
  }

  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return {
      text: new TextDecoder('utf-8').decode(buffer.subarray(3)),
      detectedEncoding: 'utf-8',
      candidates: COMMON_ENCODINGS,
    };
  }
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return {
      text: iconv.decode(buffer.subarray(2), 'utf-16le'),
      detectedEncoding: 'utf-16le',
      candidates: COMMON_ENCODINGS,
    };
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    return {
      text: iconv.decode(buffer.subarray(2), 'utf-16be'),
      detectedEncoding: 'utf-16be',
      candidates: COMMON_ENCODINGS,
    };
  }

  try {
    const strictUtf8 = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    return {
      text: strictUtf8,
      detectedEncoding: 'utf-8',
      candidates: COMMON_ENCODINGS,
    };
  } catch {
  }

  const detected = jschardet.detect(buffer.subarray(0, Math.min(buffer.length, 65536)));
  const rawEnc = (detected?.encoding ?? 'gb18030').toLowerCase();
  const normalizedEnc = rawEnc === 'gb2312' ? 'gb18030' : rawEnc;
  const enc = iconv.encodingExists(normalizedEnc) ? normalizedEnc : 'gb18030';
  const candidates = Array.from(new Set([enc, ...COMMON_ENCODINGS]));

  return {
    text: iconv.decode(buffer, enc),
    detectedEncoding: enc,
    candidates,
  };
}
