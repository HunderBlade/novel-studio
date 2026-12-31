import path from 'node:path';
import JSZip from 'jszip';
import { XMLParser } from 'fast-xml-parser';
import { normalizeRawText, segmentParagraphs } from '../segmentation.js';
import type { SplitChapter } from '../chapterSplitter.js';

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function extractTitleAndTextFromXhtml(xhtml: string): { title: string; text: string } {
  const withoutScripts = xhtml
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '');

  const headingMatch = withoutScripts.match(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i);
  const titleMatch = withoutScripts.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const rawHeading = headingMatch ? headingMatch[1] : titleMatch ? titleMatch[1] : '';
  const cleanTitle = decodeHtmlEntities(rawHeading.replace(/<[^>]+>/g, '')).trim();

  const bodyMatch = withoutScripts.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  const body = bodyMatch ? bodyMatch[1] : withoutScripts;
  const textWithBreaks = body
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, '');

  return {
    title: cleanTitle,
    text: normalizeRawText(decodeHtmlEntities(textWithBreaks)),
  };
}

function asArray<T>(val: T | T[] | undefined): T[] {
  if (!val) return [];
  return Array.isArray(val) ? val : [val];
}

export async function importEpubBuffer(buffer: Buffer): Promise<{
  chapters: SplitChapter[];
  rawText: string;
}> {
  const zip = await JSZip.loadAsync(buffer);
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_' });

  const containerFile = zip.file('META-INF/container.xml');
  if (!containerFile) {
    throw new Error('EPUB thiếu META-INF/container.xml');
  }
  const containerXml = await containerFile.async('string');
  const container = parser.parse(containerXml) as {
    container?: { rootfiles?: { rootfile?: { '@_full-path'?: string } | Array<{ '@_full-path'?: string }> } };
  };
  const rootfiles = asArray(container.container?.rootfiles?.rootfile);
  const opfPath = rootfiles[0]?.['@_full-path'];
  if (!opfPath) throw new Error('Không tìm thấy file OPF trong EPUB.');

  const opfFile = zip.file(opfPath);
  if (!opfFile) throw new Error(`Không tìm thấy ${opfPath} trong EPUB.`);
  const opfXml = await opfFile.async('string');
  const opf = parser.parse(opfXml) as {
    package?: {
      manifest?: { item?: Array<{ '@_id'?: string; '@_href'?: string; '@_media-type'?: string }> };
      spine?: { itemref?: Array<{ '@_idref'?: string }> };
    };
  };

  const opfDir = path.posix.dirname(opfPath);
  const manifestMap = new Map<string, { href: string; mediaType: string }>();
  for (const item of asArray(opf.package?.manifest?.item)) {
    const id = item['@_id'];
    const href = item['@_href'];
    if (id && href) {
      manifestMap.set(id, {
        href,
        mediaType: item['@_media-type'] ?? '',
      });
    }
  }

  const chapters: SplitChapter[] = [];
  const rawParts: string[] = [];
  let idx = 1;

  for (const ref of asArray(opf.package?.spine?.itemref)) {
    const idref = ref['@_idref'];
    if (!idref) continue;
    const item = manifestMap.get(idref);
    if (!item || !/html/i.test(item.mediaType + item.href)) continue;
    const resolvedPath =
      opfDir === '.' ? item.href : path.posix.normalize(path.posix.join(opfDir, item.href));
    const entry = zip.file(resolvedPath) ?? zip.file(decodeURIComponent(resolvedPath));
    if (!entry) continue;

    const xhtml = await entry.async('string');
    const { title, text } = extractTitleAndTextFromXhtml(xhtml);
    const paragraphs = segmentParagraphs(text, 'single_newline');
    if (paragraphs.length === 0) continue;

    const finalTitle = title || `Chương ${idx}`;
    const bodyParagraphs =
      paragraphs.length > 1 && paragraphs[0] === finalTitle ? paragraphs.slice(1) : paragraphs;

    chapters.push({
      titleSource: finalTitle,
      paragraphs: bodyParagraphs.length > 0 ? bodyParagraphs : paragraphs,
    });
    rawParts.push(`${finalTitle}\n${paragraphs.join('\n')}`);
    idx++;
  }

  return {
    chapters,
    rawText: rawParts.join('\n\n'),
  };
}
