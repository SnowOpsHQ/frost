import { useCallback, useEffect, useRef, useState } from 'react';
import { UNFILED_PROJECT_ID, UNFILED_PROJECT_NAME } from '@app/specs/capture-db.spec';
import type { ProjectsAnswer, ProjectSummary } from '@app/specs/projects.spec';
import { ipc } from '../../ipc';
import { defaultCaptureProject, pickedProject, pickerProjects } from '../../projects-view';
import { captureProject, setCaptureProject, useCaptureProject } from './capture-project';
import { openProjects, useProjectsGeneration } from './projects-sheet';

// The Changes panel's project picker, next to Capture now (acceptance `projects.feature.md`, Changes
// panel): which project a capture (here or from the palette) is filed in. It lists the projects and
// starts on the first one listing this page, else Unfiled; it drives `setCaptureProject`, the one
// seam both captures read, and gives it back to Unfiled when the page or panel goes. A choice the user
// made is never overridden by that default arriving late; a chosen project that is deleted falls back
// to the default. "Projects" opens the Projects sheet on the chosen project.

const UNFILED_ONLY: ProjectSummary[] = [{ id: UNFILED_PROJECT_ID, name: UNFILED_PROJECT_NAME, unfiled: true, renderProfile: null, retention: { mode: 'forever', value: null }, favorite: false, site: null, createdAt: 0, lastCapturedAt: null, cadence: 'off', autoCapture: false, due: false, pageCount: 0, searchCount: 0 }];

export function ProjectPicker({ url }: { readonly url: string }) {
  const projectId = useCaptureProject();
  const generation = useProjectsGeneration();
  const [projects, setProjects] = useState<readonly ProjectSummary[]>(UNFILED_ONLY);
  /** What is listed, for a read that has only the page's own projects to add to it. */
  const known = useRef(projects);
  /** Whether the user picked a project for this page (the default never overrides it). */
  const chosen = useRef(false);
  /** The page's default project (the first one listing it), once known. */
  const fallback = useRef<string | undefined>(undefined);
  /** Which mount a read belongs to: a read that answers after the picker left (or moved to another page) changes nothing. */
  const lifetime = useRef(0);
  /** What the last read did not answer: the projects (what is listed is then from before it, or Unfiled alone), or only the page's own. */
  const [failed, setFailed] = useState<'projects' | 'page' | null>(null);

  /** The list, and the choice kept only while its project is in it (or it is cut: `ProjectsAnswer.truncated`). */
  const listed = useCallback((list: readonly ProjectSummary[], cut: boolean) => {
    const shown = list.length > 0 ? pickerProjects(list) : UNFILED_ONLY;
    known.current = shown;
    setProjects(shown);
    const kept = pickedProject(shown, captureProject(), fallback.current, cut);
    if (kept !== captureProject()) {
      chosen.current = false;
      setCaptureProject(kept);
    }
  }, []);
  /** Reads the projects and the page's default again, each for itself; the default applies unless the user chose. */
  const read = useCallback(
    async (isLive: () => boolean): Promise<void> => {
      /** `null`: not read, as a call that failed. */
      const answered = (asked: Promise<ProjectsAnswer>) => asked.then((answer) => (answer.unread ? null : answer)).catch(() => null);
      const [all, own] = await Promise.all([answered(ipc.projects.list.query()), answered(ipc.projects.forPage.query({ url }))]);
      if (!isLive()) return;
      setFailed(all === null ? 'projects' : own === null ? 'page' : null);
      if (own !== null) {
        fallback.current = defaultCaptureProject(own.projects);
        if (!chosen.current) setCaptureProject(fallback.current);
      }
      // The page's own projects are there, also when a cut list does not have them; without the list, beside the ones known.
      if (all !== null || own !== null) listed([...(all?.projects ?? known.current), ...(own?.projects ?? [])], all === null || all.truncated === true);
    },
    [url, listed],
  );
  const refresh = useCallback(() => {
    const mount = lifetime.current;
    void read(() => lifetime.current === mount);
  }, [read]);

  useEffect(() => {
    const mount = ++lifetime.current;
    chosen.current = false;
    fallback.current = undefined;
    void read(() => lifetime.current === mount);
    return () => {
      lifetime.current += 1;
      setCaptureProject(undefined);
    };
  }, [read]);
  // The sheet changed the projects (or their pages): read them again.
  useEffect(() => {
    if (generation > 0) refresh();
  }, [generation, refresh]);

  const value = projectId ?? UNFILED_PROJECT_ID;
  return (
    <div className="changes-project-row">
      <label className="changes-project">
        <span className="changes-project-label">Project</span>
        <select
          className="changes-project-select"
          data-testid="changes-project"
          value={value}
          onFocus={refresh}
          onChange={(event) => {
            chosen.current = true;
            setCaptureProject(event.target.value === UNFILED_PROJECT_ID ? undefined : event.target.value);
          }}
        >
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
          {projects.some((project) => project.id === value) ? null : <option value={value}>…</option>}
        </select>
      </label>
      <button type="button" className="panel-button changes-open-projects" data-testid="changes-open-projects" onClick={() => openProjects({ projectId: value })}>
        Projects
      </button>
      {failed !== null ? (
        <p className="changes-note changes-projects-failed" data-testid="changes-projects-failed">
          {failed === 'page' ? 'This page’s own project could not be worked out.' : 'Projects could not be read.'} Saves go to {projects.find((project) => project.id === value)?.name ?? 'the project chosen'}.{' '}
          <button type="button" className="seo-action" onClick={refresh}>
            Retry
          </button>
        </p>
      ) : null}
    </div>
  );
}
