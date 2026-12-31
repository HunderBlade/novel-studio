import { Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { BiblePage } from './pages/BiblePage';
import { ChaptersPage } from './pages/ChaptersPage';
import { EditorPage } from './pages/EditorPage';
import { ImportPage } from './pages/ImportPage';
import { ProjectsPage } from './pages/ProjectsPage';
import { PromptsPage } from './pages/PromptsPage';
import { RunsPage } from './pages/RunsPage';
import { SettingsPage } from './pages/SettingsPage';

export function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route path="/" element={<ProjectsPage />} />
        <Route path="/projects/:projectId/chapters" element={<ChaptersPage />} />
        <Route path="/projects/:projectId/import" element={<ImportPage />} />
        <Route path="/projects/:projectId/editor/:chapterId" element={<EditorPage />} />
        <Route path="/projects/:projectId/bible" element={<BiblePage />} />
        <Route path="/projects/:projectId/prompts" element={<PromptsPage />} />
        <Route path="/projects/:projectId/runs" element={<RunsPage />} />
        <Route path="/projects/:projectId/runs/:runId" element={<RunsPage />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Route>
    </Routes>
  );
}
