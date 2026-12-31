import { parse as parseCsv } from 'csv-parse/sync';
import { stringify as stringifyCsv } from 'csv-stringify/sync';
import {
  BIBLE_CATEGORIES,
  BIBLE_STATUSES,
  bibleExportBundleSchema,
  type BibleCategory,
  type BibleEntry,
  type BibleExportBundle,
  type BibleStatus,
  type PronounRule,
} from '@novel-studio/shared';

export function exportBibleJson(
  projectTitle: string,
  entries: BibleEntry[],
  pronouns: PronounRule[],
): string {
  const bundle: BibleExportBundle = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    projectTitle,
    bibleEntries: entries.map((e) => ({
      category: e.category,
      sourceTerm: e.sourceTerm,
      targetTerm: e.targetTerm,
      aliases: e.aliases,
      notes: e.notes,
      status: e.status,
    })),
    pronounRules: pronouns.map((r) => ({
      speaker: r.speaker,
      listener: r.listener,
      contextKey: r.contextKey,
      speakerSelf: r.speakerSelf,
      listenerAddress: r.listenerAddress,
      contextNote: r.contextNote,
      status: r.status,
    })),
  };
  return JSON.stringify(bundle, null, 2);
}

export function exportEntriesCsv(entries: BibleEntry[]): string {
  return stringifyCsv(
    entries.map((e) => ({
      category: e.category,
      source_term: e.sourceTerm,
      target_term: e.targetTerm,
      aliases: e.aliases.join('|'),
      notes: e.notes,
      status: e.status,
    })),
    {
      header: true,
      bom: true,
      columns: ['category', 'source_term', 'target_term', 'aliases', 'notes', 'status'],
    },
  );
}

export function exportPronounsCsv(pronouns: PronounRule[]): string {
  return stringifyCsv(
    pronouns.map((r) => ({
      speaker: r.speaker,
      listener: r.listener,
      context_key: r.contextKey,
      speaker_self: r.speakerSelf,
      listener_address: r.listenerAddress,
      context_note: r.contextNote,
      status: r.status,
    })),
    {
      header: true,
      bom: true,
      columns: [
        'speaker',
        'listener',
        'context_key',
        'speaker_self',
        'listener_address',
        'context_note',
        'status',
      ],
    },
  );
}

export interface ParsedBibleImport {
  entries: BibleExportBundle['bibleEntries'];
  pronouns: BibleExportBundle['pronounRules'];
  invalidRows: string[];
}

export function parseBibleImport(
  format: 'json' | 'entries_csv' | 'pronouns_csv',
  content: string,
): ParsedBibleImport {
  const invalidRows: string[] = [];

  if (format === 'json') {
    const parsed = bibleExportBundleSchema.safeParse(JSON.parse(content));
    if (!parsed.success) {
      return {
        entries: [],
        pronouns: [],
        invalidRows: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      };
    }
    return {
      entries: parsed.data.bibleEntries,
      pronouns: parsed.data.pronounRules,
      invalidRows: [],
    };
  }

  const rows = parseCsv(content, {
    columns: true,
    skip_empty_lines: true,
    bom: true,
    trim: true,
  }) as Array<Record<string, string>>;

  if (format === 'entries_csv') {
    const entries: BibleExportBundle['bibleEntries'] = [];
    rows.forEach((row, idx) => {
      if (!row.source_term || !row.target_term) {
        invalidRows.push(`Dòng ${idx + 2}: thiếu source_term hoặc target_term`);
        return;
      }
      const category = (BIBLE_CATEGORIES as readonly string[]).includes(row.category)
        ? (row.category as BibleCategory)
        : 'term';
      const status = (BIBLE_STATUSES as readonly string[]).includes(row.status)
        ? (row.status as BibleStatus)
        : 'pending';
      entries.push({
        category,
        sourceTerm: row.source_term,
        targetTerm: row.target_term,
        aliases: (row.aliases ?? '')
          .split('|')
          .map((a) => a.trim())
          .filter(Boolean),
        notes: row.notes ?? '',
        status,
      });
    });
    return { entries, pronouns: [], invalidRows };
  }

  const pronouns: BibleExportBundle['pronounRules'] = [];
  rows.forEach((row, idx) => {
    if (!row.speaker || !row.listener || !row.speaker_self || !row.listener_address) {
      invalidRows.push(`Dòng ${idx + 2}: thiếu thông tin xưng hô bắt buộc`);
      return;
    }
    const status = (BIBLE_STATUSES as readonly string[]).includes(row.status)
      ? (row.status as BibleStatus)
      : 'pending';
    pronouns.push({
      speaker: row.speaker,
      listener: row.listener,
      contextKey: row.context_key || 'default',
      speakerSelf: row.speaker_self,
      listenerAddress: row.listener_address,
      contextNote: row.context_note ?? '',
      status,
    });
  });
  return { entries: [], pronouns, invalidRows };
}
