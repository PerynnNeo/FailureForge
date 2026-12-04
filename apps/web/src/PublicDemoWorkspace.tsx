import { lazy, Suspense, useEffect, useState } from 'react';
import { label, request } from './api';
import { CampaignDetail } from './App';
import { campaignHistory } from './campaignHistory';
import { CampaignTable, useProjectBatches } from './CampaignWorkspace';
import { PhaseAnswers } from './CampaignPhaseReview';
import CaseInspector from './CaseInspector';
import { Icon, Loading, Notice, SectionHeading } from './components';
import type { Project } from './projectTypes';
import ReplayWorkspace from './ReplayWorkspace';
import type { Candidate } from './ScenarioReview';
import type { Campaign } from './types';
import './projects.css';
import './publicDemo.css';

const BrowserWorkbench = lazy(() => import('./BrowserWorkbench'));

type Links = Record<string, string>;
type Scenario = {id: string; task: string; status: string; clarifications: string[]; candidates: Candidate[]};

function useSnapshot<T>(path: string) {
  const [state, setState] = useState<{path: string; data?: T; error?: string}>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    request<T>(path).then(data => { if (active) setState({path, data}); },
      error => { if (active) setState({path, error: error.message}); });
    return () => { active = false; };
  }, [path, attempt]);
  const current = state?.path === path ? state : undefined;
  return {data: current?.data, error: current?.error, retry: () => setAttempt(value => value + 1)};
}

function Reading({error, retry}: {error?: string; retry: () => void}) {
  return error ? <Notice tone="error">{error} <button type="button" className="project-inline-button" onClick={retry}>Retry</button></Notice> : <Loading/>;
}

function StudyLinks({links, project}: {links: Links; project?: string}) {
  const prefix = project ? '#/projects/' + encodeURIComponent(project) : '#/projects/';
  const studies = Object.entries(links).filter(([, href]) => href.startsWith(prefix));
  if (!studies.length) return null;
  return <nav className="demo-study-links" aria-label="Saved studies">{studies.map(([name, href]) =>
    <a key={name} className="button secondary" href={href}>{name}<Icon name="chevron" size={15}/></a>)}</nav>;
}

function Projects({links}: {links: Links}) {
  const state = useSnapshot<{items: Project[]}>('/projects');
  return <><SectionHeading title="Saved projects" description="Open a prototype to inspect its recorded conditions, measurements, and replays."/>
    <StudyLinks links={links}/>
    {state.data ? <div className="demo-projects">{state.data.items.map(p =>
      <a className="card demo-project" key={p.id} href={'#/projects/' + encodeURIComponent(p.id)}>
        <span className="small muted">{label(p.analysis_type)} · Revision {p.revision}</span><h3>{p.name}</h3><p>{p.goal}</p>
        <span className="text-link">Open project <Icon name="chevron" size={15}/></span>
      </a>)}</div> : <Reading {...state}/>}</>;
}

function Scenarios({project, generation}: {project: string; generation: string | null}) {
  const state = useSnapshot<{batches: Scenario[]}>('/projects/' + encodeURIComponent(project) + '/scenarios' +
    (generation ? '?generation=' + encodeURIComponent(generation) : ''));
  if (!state.data) return <Reading {...state}/>;
  const groups = state.data.batches.filter(b => !generation || b.id === generation);
  return <section aria-label="Scenario review" className="card card-pad project-form-stack"><h3>Scenario review</h3>
    {!groups.length && <p>No scenario review was saved for this selection.</p>}
    {groups.map(batch => <div key={batch.id} className="project-form-stack"><p>{batch.task}</p>
      {batch.clarifications.map(q => <p key={q}>{q}</p>)}
      {batch.candidates.filter(c => !c.dismissed).map(c => <article key={c.id} className="demo-scenario">
        <h4>{c.draft.title}</h4><p>{c.draft.hypothesis}</p>
        {c.review && <p><strong>{label(c.review.state)}</strong> · {c.review.reason}</p>}
        {c.draft.question && <p>{c.draft.question}</p>}
        {c.execution && <a className="text-link" href={'#/projects/' + encodeURIComponent(project) + '/analysis?' +
          new URLSearchParams({batch: c.execution.suite_id, reference: c.execution.runs[0], run: c.execution.runs[1]})}>Compare recorded runs</a>}
      </article>)}</div>)}
  </section>;
}

function ProjectView({id, analysis, params, links}: {id: string; analysis: boolean; params: URLSearchParams; links: Links}) {
  const state = useSnapshot<Project>('/projects/' + encodeURIComponent(id));
  if (!state.data) return <Reading {...state}/>;
  const p = state.data;
  const url = '#/projects/' + encodeURIComponent(id);
  const trial = links['Physical trial'];
  const physical = Boolean(trial && trial.split('?')[0] === url + '/analysis' &&
    new URLSearchParams(trial.split('?')[1]).get('run') === params.get('run'));
  return <div className="projects-workspace">
    <a className="back-link" href={analysis ? url : '#/projects'}>{analysis ? 'Back to project' : 'All saved projects'}</a>
    <SectionHeading title={p.name} description={p.goal}/>
    {analysis ? <ReplayWorkspace projectId={id} runId={params.get('run')} batchId={params.get('batch')} showPhysicalTrial={physical}/> :
      <><StudyLinks links={links} project={id}/><a className="button secondary demo-all-runs" href={url + '/analysis'}>All recorded runs</a>
        {params.get('tab') === 'scenarios' ? <Scenarios project={id} generation={params.get('generation')}/> :
          <section className="card card-pad project-form-stack"><h3>Acceptance criteria</h3><p>{p.success_criteria || 'No acceptance criteria recorded.'}</p>
            {p.test_plans.map((plan, i) => <div className="demo-scenario" key={i}><h4>{plan.name}</h4><p>{plan.objective}</p><p>{plan.success_criteria}</p></div>)}
            {p.parameters.length > 0 && <details><summary>Recorded parameters</summary><dl className="definition-list">{p.parameters.map((v, i) =>
              <div key={i}><dt>{v.name}</dt><dd>{v.value} {v.unit} · {label(v.source)}</dd></div>)}</dl></details>}
            {p.task_phases.length > 0 && <details open={params.get('tab') === 'phases' || undefined}><summary>Task phases and open conditions</summary><PhaseAnswers phases={p.task_phases}/></details>}
            {p.assets.length > 0 && <details open={params.get('tab') === 'files' || undefined}><summary>Source files</summary><ul>{p.assets.map(asset =>
              <li key={asset.id}><a href={'/api/projects/' + encodeURIComponent(id) + '/assets/' + encodeURIComponent(asset.id)} download={asset.filename}>{asset.filename}</a> · {label(asset.kind)}</li>)}</ul></details>}
          </section>}</>}
  </div>;
}

function Campaigns() {
  const benchmarks = useSnapshot<{items: Campaign[]}>('/campaigns');
  const batches = useProjectBatches(true);
  return <><SectionHeading title="Saved campaigns" description="Select a campaign to inspect its tested conditions and recorded outcomes."/>
    {benchmarks.data && batches.items ? <section className="card"><CampaignTable rows={campaignHistory(batches.items, benchmarks.data.items)}/></section>
      : <Reading error={benchmarks.error || batches.error} retry={() => { benchmarks.retry(); batches.retry(); }}/>}</>;
}

export default function PublicDemoWorkspace({route}: {route: string}) {
  const [links, setLinks] = useState<Links>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [menu, setMenu] = useState(false);
  useEffect(() => { setMenu(false); }, [route]);
  useEffect(() => {
    const abort = new AbortController();
    fetch('/judge-links.json', {signal: abort.signal}).then(async response => {
      if (!response.ok) throw new Error();
      const value = await response.json() as Links;
      if (typeof value['Bowl case'] !== 'string' || !value['Bowl case'].startsWith('#/cases/')) throw new Error();
      if (!abort.signal.aborted) { setLinks(value); setError(''); }
    }).catch(() => { if (!abort.signal.aborted) setError('The saved study index could not be loaded.'); });
    return () => abort.abort();
  }, [attempt]);
  const [path, query] = route.split('?');
  const [, area, id, sub] = path.split('/');
  const testing = area === 'test';
  const projects = area === 'projects' && id !== 'new';
  const campaigns = area === 'campaigns' && id !== 'new';
  const directCase = area === 'cases' && id;
  const caseId = directCase || links?.['Bowl case'].split('/')[2];
  const heading = testing ? 'Browser tests' : projects ? 'Projects' : campaigns ? 'Campaigns' : 'Bowl replay';
  return <div className="app-shell">
    {menu && <button className="sidebar-backdrop" aria-label="Close navigation" onClick={() => setMenu(false)}/>}
    <aside className={'sidebar' + (menu ? ' open' : '')}>
      <a className="brand" href="#/" aria-label="FailureForge home"><img src="/favicon.svg" width="34" height="34" alt=""/><span>FailureForge<small>PROTOTYPE TESTING</small></span></a>
      <div className="workspace-label">YOUR WORKSPACE</div><nav aria-label="Prototype testing">
        <a href="/live/"><Icon name="layers"/>Full workbench</a>
        <a className={testing ? 'active' : ''} href="#/test" aria-current={testing ? 'page' : undefined}><Icon name="sliders"/>Browser tests</a>
      </nav><div className="workspace-label">SAVED EVIDENCE</div><nav aria-label="Recorded studies">
        <a className={heading === 'Bowl replay' ? 'active' : ''} href={links?.['Bowl case'] || '#/workspace'}><Icon name="camera"/>Bowl replay</a>
        <a className={projects ? 'active' : ''} href="#/projects"><Icon name="layers"/>Projects</a>
        <a className={campaigns ? 'active' : ''} href="#/campaigns"><Icon name="campaign"/>Campaigns</a>
        <a href="/demo.html"><Icon name="overview"/>Study guide</a>
      </nav>
    </aside>
    <div className="main-shell"><header className="topbar"><div className="breadcrumb"><button className="icon-button mobile-menu" aria-label="Open navigation" onClick={() => setMenu(true)}><Icon name="menu"/></button>Workbench <Icon name="chevron" size={14}/><strong>{heading}</strong></div>{!testing && <span className="demo-mode">Recorded evidence</span>}</header>
      <main id="main-content">
        {testing ? <Suspense fallback={<Loading/>}><BrowserWorkbench route={route}/></Suspense> :
          !links ? <Reading error={error} retry={() => setAttempt(n => n + 1)}/> :
          projects ? id ? <ProjectView id={id} analysis={sub === 'analysis'} params={new URLSearchParams(query)} links={links}/> : <Projects links={links}/> :
          campaigns ? id ? <CampaignDetail key={id} id={id} notify={() => {}}/> : <Campaigns/> :
          caseId && <CaseInspector key={caseId} id={caseId} notify={() => {}}/>}
      </main>
      <footer className="page-footer"><a href="#/">FailureForge home</a><a href="/demo.html">Saved study guide</a></footer>
    </div>
  </div>;
}
