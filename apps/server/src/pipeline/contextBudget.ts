import {
  countWords,
  estimateTokens,
  foldVietnameseText,
  type BibleEntry,
  type Paragraph,
  type PronounRule,
} from '@novel-studio/shared';

export interface TranslationChunk {
  index: number;
  paragraphs: Paragraph[];
}

export function splitParagraphsIntoChunks(
  paragraphs: Paragraph[],
  sourceLang: string,
  options?: { maxWords?: number; maxParagraphs?: number },
): TranslationChunk[] {
  const maxWords = options?.maxWords ?? 4500;
  const maxParagraphs = options?.maxParagraphs ?? 120;

  if (paragraphs.length === 0) return [];
  const chunks: TranslationChunk[] = [];
  let current: Paragraph[] = [];
  let currentWords = 0;

  for (const p of paragraphs) {
    const w = countWords(p.sourceText, sourceLang);
    if (
      current.length > 0 &&
      (current.length >= maxParagraphs || currentWords + w > maxWords)
    ) {
      chunks.push({ index: chunks.length, paragraphs: current });
      current = [];
      currentWords = 0;
    }
    current.push(p);
    currentWords += w;
  }

  if (current.length > 0) {
    chunks.push({ index: chunks.length, paragraphs: current });
  }
  return chunks;
}

function matchesText(term: string, rawText: string, foldedText: string): boolean {
  const clean = term.trim();
  if (!clean) return false;
  if (rawText.includes(clean)) return true;
  const foldedTerm = foldVietnameseText(clean);
  if (foldedTerm.length >= 2 && foldedText.includes(foldedTerm)) return true;
  return false;
}

export function filterBookBibleForText(
  rawText: string,
  allEntries: BibleEntry[],
  allPronouns: PronounRule[],
  budgetTokens = 4000,
): { entries: BibleEntry[]; pronouns: PronounRule[]; bibleText: string; pronounText: string } {
  const foldedText = foldVietnameseText(rawText);
  const eligibleEntries = allEntries.filter((e) => e.status === 'locked' || e.status === 'approved');
  const eligiblePronouns = allPronouns.filter((r) => r.status === 'locked' || r.status === 'approved');

  const tier1Entries: BibleEntry[] = [];
  const tier2Candidates: BibleEntry[] = [];

  for (const e of eligibleEntries) {
    const matched =
      matchesText(e.sourceTerm, rawText, foldedText) ||
      e.aliases.some((a) => matchesText(a, rawText, foldedText));
    if (matched) {
      tier1Entries.push(e);
    } else if (e.category === 'character' || e.category === 'realm' || e.category === 'sect') {
      tier2Candidates.push(e);
    }
  }

  tier1Entries.sort((a, b) => (a.status === 'locked' ? -1 : 1) - (b.status === 'locked' ? -1 : 1));
  tier2Candidates.sort((a, b) => {
    const statusDiff = (a.status === 'locked' ? -1 : 1) - (b.status === 'locked' ? -1 : 1);
    if (statusDiff !== 0) return statusDiff;
    return (a.firstChapterIndex ?? 999999) - (b.firstChapterIndex ?? 999999);
  });

  const matchedPronouns = eligiblePronouns.filter(
    (r) =>
      matchesText(r.speaker, rawText, foldedText) ||
      matchesText(r.listener, rawText, foldedText),
  );
  matchedPronouns.sort((a, b) => (a.status === 'locked' ? -1 : 1) - (b.status === 'locked' ? -1 : 1));

  const chosenEntries: BibleEntry[] = [];
  const chosenPronouns: PronounRule[] = [];
  let usedTokens = 0;

  const formatEntry = (e: BibleEntry) => {
    const aliasText = e.aliases.length > 0 ? ` (bí danh: ${e.aliases.join(', ')})` : '';
    const noteText = e.notes ? ` — ${e.notes}` : '';
    return `- [${e.status.toUpperCase()}][${e.category}] ${e.sourceTerm} => ${e.targetTerm}${aliasText}${noteText}`;
  };

  const formatPronoun = (r: PronounRule) =>
    `- [${r.status.toUpperCase()}] ${r.speaker} → ${r.listener} (${r.contextKey}): tự xưng "${r.speakerSelf}", gọi đối phương "${r.listenerAddress}"${r.contextNote ? ` — ${r.contextNote}` : ''}`;

  for (const e of tier1Entries) {
    const line = formatEntry(e);
    const t = estimateTokens(line);
    if (usedTokens + t > budgetTokens && chosenEntries.length > 0) break;
    chosenEntries.push(e);
    usedTokens += t;
  }

  for (const r of matchedPronouns) {
    const line = formatPronoun(r);
    const t = estimateTokens(line);
    if (usedTokens + t > budgetTokens && chosenPronouns.length > 0) break;
    chosenPronouns.push(r);
    usedTokens += t;
  }

  let tier2Count = 0;
  for (const e of tier2Candidates) {
    if (tier2Count >= 30) break;
    const line = formatEntry(e);
    const t = estimateTokens(line);
    if (usedTokens + t > budgetTokens) break;
    chosenEntries.push(e);
    usedTokens += t;
    tier2Count++;
  }

  return {
    entries: chosenEntries,
    pronouns: chosenPronouns,
    bibleText: chosenEntries.length > 0 ? chosenEntries.map(formatEntry).join('\n') : '(chưa có mục liên quan)',
    pronounText: chosenPronouns.length > 0 ? chosenPronouns.map(formatPronoun).join('\n') : '(chưa có quy tắc liên quan)',
  };
}
