import {
  DEFAULT_PROMPT_TEMPLATES,
  GENRE_STYLE_PRESETS,
  type PipelineStep,
  type Project,
  type StepRouteConfig,
  type StepRoutingMap,
  type StyleProfile,
} from '@novel-studio/shared';

export function resolveStyleProfile(project: Project): StyleProfile {
  return {
    ...GENRE_STYLE_PRESETS[project.genrePreset],
    ...project.styleProfileOverride,
  };
}

export function formatStyleProfile(profile: StyleProfile): string {
  const lines = [
    `- Mức độ Hán-Việt: ${profile.hanVietLevel}`,
    `- Nhịp câu: ${profile.sentenceRhythm}`,
    `- Giọng kể: ${profile.narrativeVoice}`,
    `- Thoại: ${profile.dialogueStyle}`,
    ...(profile.customNotes ? [`- Ghi chú thêm: ${profile.customNotes}`] : []),
    ...(profile.samplePair
      ? [`- Ví dụ gốc: ${profile.samplePair.source}`, `- Ví dụ dịch: ${profile.samplePair.target}`]
      : []),
  ];
  return lines.join('\n');
}

export function resolvePromptTemplate(
  step: PipelineStep,
  project: Project,
  runOverride?: string,
): { template: string; source: 'run' | 'project' | 'default' } {
  if (runOverride?.trim()) {
    return { template: runOverride, source: 'run' };
  }
  const projectOverride = project.promptOverrides[step];
  if (projectOverride?.trim()) {
    return { template: projectOverride, source: 'project' };
  }
  return { template: DEFAULT_PROMPT_TEMPLATES[step], source: 'default' };
}

export function renderPromptTemplate(
  template: string,
  vars: Record<string, string>,
): string {
  return template.replace(/\{\{([a-z_]+)\}\}/g, (match, key: string) => {
    return key in vars ? vars[key] : match;
  });
}

export function resolveStepRoute(
  step: PipelineStep,
  globalRouting: StepRoutingMap,
  projectRouting: StepRoutingMap,
  runRouting?: StepRoutingMap,
): StepRouteConfig | null {
  return runRouting?.[step] ?? projectRouting[step] ?? globalRouting[step] ?? null;
}
