import { MARKER_LINE_REGEX, type Paragraph } from '@novel-studio/shared';

export interface ParsedAlignment {
  translations: Map<string, string>;
  summary: string | null;
  missingMarkers: string[];
  duplicateMarkers: string[];
  unknownMarkers: string[];
  emptyMarkers: string[];
}

export function extractSummaryBlock(rawOutput: string): { body: string; summary: string | null } {
  const match = rawOutput.match(/<<SUMMARY>>([\s\S]*?)<<\/SUMMARY>>/i);
  if (!match) {
    return { body: rawOutput, summary: null };
  }
  const summary = match[1].trim() || null;
  const body = (rawOutput.slice(0, match.index) + rawOutput.slice((match.index ?? 0) + match[0].length)).trim();
  return { body, summary };
}

export function parseAndValidateAlignment(
  rawOutput: string,
  expectedParagraphs: Paragraph[],
): ParsedAlignment {
  const { body, summary } = extractSummaryBlock(rawOutput);
  const expectedSet = new Set(expectedParagraphs.map((p) => p.marker));
  const translations = new Map<string, string>();
  const duplicateSet = new Set<string>();
  const unknownSet = new Set<string>();

  let activeMarker: string | null = null;
  let activeLines: string[] = [];

  const flushActive = () => {
    if (!activeMarker) return;
    const text = activeLines.join('\n').trim();
    if (!expectedSet.has(activeMarker)) {
      unknownSet.add(activeMarker);
    } else if (translations.has(activeMarker)) {
      duplicateSet.add(activeMarker);
    } else {
      translations.set(activeMarker, text);
    }
    activeMarker = null;
    activeLines = [];
  };

  for (const rawLine of body.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    const match = trimmed.match(MARKER_LINE_REGEX);
    if (match) {
      flushActive();
      activeMarker = match[1];
      activeLines = match[2] ? [match[2]] : [];
    } else if (activeMarker && trimmed) {
      activeLines.push(trimmed);
    }
  }
  flushActive();

  const missingMarkers: string[] = [];
  const emptyMarkers: string[] = [];

  for (const p of expectedParagraphs) {
    if (!translations.has(p.marker)) {
      missingMarkers.push(p.marker);
    } else if (!translations.get(p.marker)?.trim() && p.sourceText.trim()) {
      emptyMarkers.push(p.marker);
    }
  }

  return {
    translations,
    summary,
    missingMarkers,
    duplicateMarkers: Array.from(duplicateSet),
    unknownMarkers: Array.from(unknownSet),
    emptyMarkers,
  };
}
