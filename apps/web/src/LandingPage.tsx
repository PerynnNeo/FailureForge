import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import '@fontsource-variable/space-grotesk';
import liftEvidence from '../../../output/verification/lift-hold-replay.json';
import { publicDemo, workbenchHref } from './publicDemo';
import LandingHero, { LandingNav } from './LandingHero';
import LandingWorkflow from './LandingWorkflow';
import './landing.css';

const archive = 'https://github.com/PerynnNeo/FailureForge';
const [reference, delayed] = liftEvidence.runs;
const crossing = delayed.first_above!;
const cases = [
  {
    kind: 'Structural mechanics', title: 'What if the weight moves inward?',
    image: 'beam-case.webp', alt: 'Simulated deflection of the aluminum teaching beam',
    text: 'One student-lab brief produced seven AI suggestions. Six ran. Moving the weight from the tip to midspan reduced simulated bend from 0.823 to 0.257 mm.',
    source: 'Read the beam study', path: 'tree/main/examples/reciprocity-rig',
  },
  {
    kind: 'Thermal analysis', title: 'What if the enclosure warms up?',
    image: 'thermal-case.webp', alt: 'Temperature field along the simulated rod in the warmer enclosure',
    text: 'Raising the enclosure from 300 to 330 K pushed the rod’s peak from 310 to 320 K. The paired views use one color scale to show where it exceeds 315 K.',
    source: 'Read the thermal study', path: 'tree/main/examples/enclosure-temperature',
  },
  {
    kind: 'Robot perception', title: 'What if the camera shifts?',
    image: 'robot-case.webp', alt: 'Robot arm and bowl seen by the main camera in the placement benchmark',
    text: 'A 7.74 mm camera shift changed a successful bowl placement into a timeout. Across ten held-out starts, it caused one new timeout and helped two runs succeed.',
    source: 'Read the robot benchmark', path: 'blob/main/docs/execution-host-results.md',
  },
];

function Arrow({ external = false }: { external?: boolean }) {
  return <svg width="17" height="17" viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path d={external ? 'M4 16 15 5M5 5h10v10' : 'M3 10h13m-5-5 5 5-5 5'} stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>;
}

function PeakComparison() {
  const runs = [reference, delayed];
  const scaleMax = Math.ceil(Math.max(delayed.tolerance_mm, ...runs.map(run => run.solver_peak_error_mm)) / 2) * 2;
  const scale = { '--limit': delayed.tolerance_mm / scaleMax * 100 + '%' } as CSSProperties;
  return <div className="ff-peak" style={scale}>
    <h3>Peak height error during hold</h3>
    <dl>{runs.map((run, index) => <div key={run.run_id}>
      <dt>{index === 0 ? 'Early press' : 'Late press'}</dt><dd>
        <span className={'ff-meter ' + (run.passed ? 'ff-pass' : 'ff-fail')} aria-hidden="true">
          <i style={{ width: run.solver_peak_error_mm / scaleMax * 100 + '%' }}/></span>
        <strong>{run.solver_peak_error_mm.toFixed(2)} mm</strong>
      </dd></div>)}</dl>
    <span className="ff-peak-key"><i aria-hidden="true"/>{delayed.tolerance_mm} mm hold limit</span>
  </div>;
}

function LiftReplay() {
  const player = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [opened, setOpened] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [atEvent, setAtEvent] = useState(false);
  async function playPair() {
    const video = player.current;
    if (!video) return;
    setOpened(true);
    try {
      await video.play();
      video.focus({ preventScroll: true });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) setUnavailable(true);
    }
  }
  function showEvent() {
    const video = player.current;
    if (!video || !ready) return;
    setOpened(true);
    video.pause();
    video.currentTime = delayed.decoded_video.mediaTime_s;
    setAtEvent(true);
  }
  return <section className="ff-feature" aria-labelledby="ff-replay-title">
    <div className="ff-feature-inner ff-width">
      <div className="ff-feature-copy" data-reveal>
        <p className="ff-case-kind">Packaging lift · Recorded simulation</p>
        <h2 id="ff-replay-title">A half-second <em>delay.</em></h2>
        <p className="ff-feature-text">The same tray rides the same lift. Start the press half a second later and the tray slips outside its 10 mm height tolerance.</p>
        <PeakComparison/>
      </div>
      <figure id="ff-replay" tabIndex={-1} className="ff-replay" aria-label="Recorded packaging lift comparison" data-reveal>
        <figcaption><span className="ff-film-label">Synchronized replay</span><span className="ff-camera-label">World camera</span></figcaption>
        <div className="ff-run-headings">
          <div><span>Reference</span><strong>Press at {(reference.inputs.head_onset_ms / 1000).toFixed(2)} s</strong></div>
          <div><span>Changed condition</span><strong>Press at {(delayed.inputs.head_onset_ms / 1000).toFixed(2)} s</strong></div>
        </div>
        <div className="ff-video-frame">
          <video ref={player} controls={opened} muted playsInline preload="metadata" width="800" height="360"
            poster="/media/packaging-lift-comparison.webp" aria-label="Synchronized reference and delayed-press simulations"
            onLoadedMetadata={() => setReady(true)} onPlay={() => setAtEvent(false)}
            onSeeked={() => { if (player.current && Math.abs(player.current.currentTime - delayed.decoded_video.mediaTime_s) > .02) setAtEvent(false); }}
            onError={() => setUnavailable(true)} src="/media/packaging-lift-comparison.mp4"/>
          {!opened && !unavailable && <button className="ff-cover-play" onClick={() => void playPair()} type="button">
            <span><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path fill="currentColor" d="M2 1.5 10 6l-8 4.5z"/></svg>Play both runs</span>
          </button>}
        </div>
        <div className="ff-film-event"><div><span className="ff-camera-label">First sample above {delayed.tolerance_mm} mm</span>
          <p>{crossing.error_mm.toFixed(3)} mm <span>at</span> {crossing.time_s} s</p></div>
          <button type="button" onClick={showEvent} disabled={!ready || unavailable} className="ff-event-button">Show crossing <Arrow/></button>
        </div>
        <span role="status" className={unavailable || atEvent ? 'ff-replay-status' : 'ff-sr-only'}>
          {unavailable ? 'Video playback is unavailable. The peak errors and first crossing are shown here.'
            : atEvent ? 'Paused at the first camera frame after the crossing. It represents the 1.14 s solver sample.' : ''}</span>
      </figure>
    </div>
  </section>;
}

function Experiments() {
  return <section className="ff-studies" aria-labelledby="ff-experiments"><div className="ff-width">
    <h2 id="ff-experiments" tabIndex={-1} data-reveal>Recorded <em>experiments.</em></h2>
    <div className="ff-case-grid">{cases.map((item, index) => <article className="ff-case" key={item.kind}
      data-reveal style={{ '--delay': index * 65 + 'ms' } as CSSProperties}>
      <div className="ff-case-media"><img src={'/media/' + item.image} alt={item.alt} width="640" height="360" loading="lazy" decoding="async"/></div>
      <div className="ff-case-body"><p className="ff-case-kind">{item.kind}</p><h3>{item.title}</h3><p>{item.text}</p>
        <a className="ff-link" href={archive + '/' + item.path}>{item.source} <Arrow external/></a></div>
    </article>)}</div>
  </div></section>;
}

function BenchCheck() {
  return <section className="ff-bench" aria-labelledby="ff-bench-title"><div className="ff-width ff-bench-inner">
    <div data-reveal><p className="ff-case-kind">Physical measurement · NIST cantilever</p>
      <h2 id="ff-bench-title">How close was <em>the prediction?</em></h2></div>
    <div className="ff-bench-reading" data-reveal>
      <strong>+4.45<span>%</span></strong>
      <p>Our frozen stiffness prediction came in above the published measurement, outside its reported uncertainty interval.</p>
      <a className="ff-link" href={archive + '/tree/main/examples/nist-reference-cantilever'}>Read the hardware check <Arrow external/></a>
    </div>
  </div></section>;
}

function jump(id: string) {
  const target = document.getElementById(id);
  if (!target) return;
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
}

export default function LandingPage() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!root.current || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('ff-entered');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: .12 });
    root.current.querySelectorAll('[data-reveal]').forEach(element => observer.observe(element));
    return () => observer.disconnect();
  }, []);
  return <div className="landing-page" ref={root}>
    <LandingNav onJump={jump}/>
    <main id="ff-main" tabIndex={-1}>
      <LandingHero onJump={jump}/>
      <LiftReplay/>
      <LandingWorkflow/>
      <Experiments/>
      <BenchCheck/>
    </main>
    <footer className="ff-page-footer"><div className="ff-width">
      <a className="ff-footer-brand" href="#/" onClick={() => jump('ff-main')} aria-label="FailureForge home"><img src="/favicon.svg" alt="" width="32" height="32"/>FailureForge</a>
      <div><a href={publicDemo ? workbenchHref : '#/projects'}>{publicDemo ? 'My workbench' : 'My projects'}</a>{publicDemo ? <a href="/demo.html">Saved studies</a> : <a href="#/settings">Settings</a>}<a href={archive}>GitHub <Arrow external/></a></div>
    </div></footer>
  </div>;
}
