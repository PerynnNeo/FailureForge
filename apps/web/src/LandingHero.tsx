import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import ForgeSceneFallback from './ForgeSceneFallback';
import { newPrototypeHref, publicDemo, sampleTestHref, workbenchHref } from './publicDemo';
import './landingHero.css';

const ForgeScene = lazy(() => import('./ForgeScene'));
const modes = [
  { id: 'placement', label: 'Object placement', question: 'What if the target moves?' },
  { id: 'obstacles', label: 'Obstacles', question: 'What if the path is blocked?' },
  { id: 'grip', label: 'Grip & contact', question: 'What if the grasp changes?' },
] as const;

function Crosshair() {
  return <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
    <path d="M6 2H2v4m12-4h4v4M2 14v4h4m12-4v4h-4M7 10h6m-3-3v6"/>
  </svg>;
}

type LandingNavProps = { onJump: (id: string) => void };

export function LandingNav({ onJump }: LandingNavProps) {
  const navToggle = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setOpen(false); navToggle.current?.focus(); }
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [open]);

  const jump = (id: string) => { setOpen(false); onJump(id); };
  return (
    <header className="ffh-header">
      <a className="ffh-skip" href="#ff-main" onClick={event => { event.preventDefault(); jump('ff-main'); }}>Skip to content</a>
      <a className="ffh-brand" href="#/" aria-label="FailureForge home" onClick={event => {
        event.preventDefault(); setOpen(false); window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
      }}>
        <svg viewBox="0 0 38 38" aria-hidden="true"><path fill="currentColor" d="M5 5h28v8H14v6h15v8H14v6H5z"/><path fill="#ff784b" d="M24 29h9v4h-9z"/></svg>
        FailureForge
      </a>
      <nav aria-label="Site navigation" id="ffh-navigation" className={'ffh-links' + (open ? ' ffh-open' : '')}>
        <button type="button" onClick={() => jump('ff-workflow')}>How it works</button>
        <button type="button" onClick={() => jump('ff-replay')}>Recorded replay</button>
        <button type="button" onClick={() => jump('ff-experiments')}>Experiments</button>
        <a className="ffh-mobile-link" href={workbenchHref}>Open workbench <span aria-hidden="true">↗</span></a>
      </nav>
      <a className="ffh-workbench" href={workbenchHref}>Open workbench <span aria-hidden="true">↗</span></a>
      <button className="ffh-menu" type="button" ref={navToggle} aria-controls="ffh-navigation" aria-expanded={open}
        onClick={() => setOpen(!open)}>{open ? 'Close' : 'Menu'} <span aria-hidden="true">{open ? '−' : '+'}</span></button>
    </header>
  );
}

export default function LandingHero({ onJump }: LandingNavProps) {
  const hero = useRef<HTMLElement>(null);
  const [mode, setMode] = useState<(typeof modes)[number]>(modes[0]);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const changed = () => setReduced(media.matches);
    media.addEventListener('change', changed);
    return () => media.removeEventListener('change', changed);
  }, []);
  useEffect(() => {
    if (paused || reduced) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const rect = hero.current?.getBoundingClientRect();
      if (rect) setProgress(Math.max(0, Math.min(1, -rect.top / rect.height)));
    };
    const queue = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue);
    return () => {
      window.removeEventListener('scroll', queue);
      window.removeEventListener('resize', queue);
      cancelAnimationFrame(frame);
    };
  }, [paused, reduced]);
  return (
    <section ref={hero} className="ffh-hero" aria-labelledby="ff-title">
      <div className="ffh-grid" aria-hidden="true"/>
      <div className="ffh-copy">
        <p className="ffh-eyebrow">{publicDemo ? 'Prototype testing' : 'Prototype testing / Local AI'}</p>
        <h1 id="ff-title" tabIndex={-1}>What haven’t<br/>you <em>tested?</em></h1>
        <p className="ffh-lead">{publicDemo ? 'Upload your prototype to an isolated hosted workspace over HTTPS, or try a sample test in this browser. Change an operating condition and compare the results side by side.' : 'Describe how your prototype will be used. A local AI suggests what could change. Test the scenarios your model supports and watch the results side by side in 3D.'}</p>
        <div className="ffh-actions">
          <a className="ffh-primary" href={newPrototypeHref}>{publicDemo ? 'Test your prototype' : 'Start a project'} <span aria-hidden="true">+</span></a>
          <a className="ffh-text-link" href={sampleTestHref}>{publicDemo ? 'Try a beam test' : 'Try the shelf example'} <span aria-hidden="true">↗</span></a>
          {publicDemo && <a className="ffh-text-link" href="#/workspace">Watch the bowl replay <span aria-hidden="true">↗</span></a>}
        </div>
      </div>
      <div className="ffh-art">
        <div className="ffh-scene" role="img" aria-label={'Robot workcell illustration. ' + mode.question}>
          <Suspense fallback={<ForgeSceneFallback scenario={mode.id}/>}>
            <ForgeScene scenario={mode.id} progress={reduced ? 0 : progress} paused={reduced || paused}/>
          </Suspense>
        </div>
        <div className="ffh-art-caption"><Crosshair/>Workcell illustration</div>
        <p className="ffh-question" id="ffh-question" aria-live="polite" aria-atomic="true">{mode.question}</p>
      </div>
      <div className="ffh-controls">
        <div className="ffh-modes" role="group" aria-label="Explore the workcell illustration">
          {modes.map(item => <button type="button" key={item.id} aria-pressed={mode === item} onClick={() => setMode(item)}>{item.label}</button>)}
          {!reduced && <button type="button" className="ffh-motion" aria-label={paused ? 'Play illustration motion' : 'Pause illustration motion'}
            title={paused ? 'Play illustration motion' : 'Pause illustration motion'} onClick={() => setPaused(!paused)}>
            <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">{paused ? <path d="m4 2 9 6-9 6z"/> : <path d="M4 3h2.5v10H4zm5.5 0H12v10H9.5z"/>}</svg>
          </button>}
        </div>
        <button type="button" className="ffh-scroll" onClick={() => onJump('ff-replay')}>Watch the lift replay <i aria-hidden="true"/></button>
      </div>
    </section>
  );
}
