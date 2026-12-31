CREATE VIRTUAL TABLE paragraphs_fts USING fts5(
  paragraph_id UNINDEXED,
  project_id UNINDEXED,
  chapter_id UNINDEXED,
  source_folded,
  translated_folded,
  tokenize = 'unicode61 remove_diacritics 2'
);

CREATE VIRTUAL TABLE bible_entries_fts USING fts5(
  entry_id UNINDEXED,
  project_id UNINDEXED,
  source_term_folded,
  target_term_folded,
  aliases_folded,
  notes_folded,
  tokenize = 'unicode61 remove_diacritics 2'
);
