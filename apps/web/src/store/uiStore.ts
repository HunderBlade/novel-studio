import { create } from 'zustand';

type ThemeMode = 'light' | 'dark';

interface UiState {
  theme: ThemeMode;
  editorFontSize: number;
  qaFilterOnly: boolean;
  streamingBuffers: Record<string, string>;
  toggleTheme: () => void;
  setTheme: (theme: ThemeMode) => void;
  setEditorFontSize: (size: number) => void;
  setQaFilterOnly: (val: boolean) => void;
  appendStreamDelta: (jobId: string, delta: string) => void;
  clearStreamBuffer: (jobId: string) => void;
}

function getInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem('novel-studio-theme');
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
  }
  return 'light';
}

function applyTheme(theme: ThemeMode): void {
  document.documentElement.setAttribute('data-theme', theme);
  try {
    localStorage.setItem('novel-studio-theme', theme);
  } catch {
  }
}

const initialTheme = getInitialTheme();
applyTheme(initialTheme);

export const useUiStore = create<UiState>((set) => ({
  theme: initialTheme,
  editorFontSize: 17,
  qaFilterOnly: false,
  streamingBuffers: {},
  toggleTheme: () =>
    set((s) => {
      const next: ThemeMode = s.theme === 'light' ? 'dark' : 'light';
      applyTheme(next);
      return { theme: next };
    }),
  setTheme: (theme) => {
    applyTheme(theme);
    set({ theme });
  },
  setEditorFontSize: (editorFontSize) => set({ editorFontSize }),
  setQaFilterOnly: (qaFilterOnly) => set({ qaFilterOnly }),
  appendStreamDelta: (jobId, delta) =>
    set((s) => ({
      streamingBuffers: {
        ...s.streamingBuffers,
        [jobId]: (s.streamingBuffers[jobId] ?? '') + delta,
      },
    })),
  clearStreamBuffer: (jobId) =>
    set((s) => {
      const next = { ...s.streamingBuffers };
      delete next[jobId];
      return { streamingBuffers: next };
    }),
}));
