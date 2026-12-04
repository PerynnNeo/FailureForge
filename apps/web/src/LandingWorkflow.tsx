import { useEffect, useRef, useState } from 'react';
import beamBatch from '../../../examples/reciprocity-rig/repaired-results.json';
import beamReference from '../../../examples/reciprocity-rig/reference.json';
import './landingWorkflow.css';

const pinnedQuery = '(min-width: 1001px) and (min-height: 720px) and (prefers-reduced-motion: no-preference)';
const stages = [
  {
    title: 'Describe the task',
    text: 'Start with how the prototype is used and what you want to measure. A brief is enough to ask for ideas. Add a reference model when you’re ready to simulate.',
  },
  {
    title: 'Discover scenarios',
    text: 'Ask the local model what could change during the task. Run supported ideas together and keep questions that need a new measurement or different physics.',
  },
  {
    title: 'Inspect the evidence',
    text: 'Compare each result with its reference. Inspect a replay, read the recorded measurements, or freeze a prediction to check against hardware.',
  },
];
const { counts } = beamBatch;
const { inputs } = beamReference;
const midpoint = beamBatch.rows.find(row => row.title === 'Concentrated Load at Midspan')!.measurement!;
const deflections = [
  { load: 'Tip load', mm: midpoint.reference_value },
  { load: 'Midspan load', mm: midpoint.value },
];

function StageFigure({ step }: { step: number }) {
  const captions = [
    'Where students place the hanger can change how far the beam bends.',
    'The solver measured six changes in loading. Predicting permanent bending after unloading needs a different material model.',
    'Moving the same weight from the tip to midspan reduced the maximum simulated bend. This study specified no pass/fail limit.',
  ];
  return <figure className="ff-method-figure" data-step={step}>
    <div className="ff-method-plate-head"><span>Aluminum teaching rig</span><span>{['Test brief', 'Scenario batch', 'Solver results'][step]}</span></div>
    <div className="ff-method-plate-body" key={step}>
      {step === 0 ? <>
        <img className="ff-method-beam" src="/media/beam-case.webp" width="640" height="360" loading="lazy" alt="Recorded midpoint-load simulation of the teaching beam, with deflection magnified"/>
        <dl className="ff-method-spec"><div><dt>Free span</dt><dd>{inputs.length_m * 1000} mm</dd></div>
          <div><dt>Hanging load</dt><dd>{inputs.tip_force_n} N</dd></div></dl>
      </> : step === 1 ? <div className="ff-method-data">
        <p className="ff-method-count"><strong>{counts.proposed}</strong> AI suggestions</p>
        <div className="ff-method-batch" aria-hidden="true">{beamBatch.rows.map(row =>
          <i key={row.candidate_id} className={row.measurement ? 'measured' : 'open'}/>)}</div>
        <div className="ff-method-batch-key"><span>{counts.measurement_only} simulated</span><span>{counts.blocked} open question</span></div>
      </div> : <div className="ff-method-data">
        <p className="ff-method-plot-title">Maximum deflection</p>
        {deflections.map(({ load, mm }) =>
          <div className="ff-method-bar" key={load}>
            <div><span>{load}</span><strong>{mm.toFixed(3)} <small>{midpoint.unit}</small></strong></div>
            <div className="ff-method-bar-track" aria-hidden="true"><i style={{ width: (mm / midpoint.reference_value * 100) + '%' }}/></div>
          </div>)}
      </div>}
    </div>
    <figcaption>{captions[step]}</figcaption>
  </figure>;
}

export default function LandingWorkflow() {
  const track = useRef<HTMLElement>(null);
  const pin = useRef<HTMLDivElement>(null);
  const [pinned, setPinned] = useState(() => window.matchMedia(pinnedQuery).matches);
  const [step, setStep] = useState(0);

  useEffect(() => {
    const media = window.matchMedia(pinnedQuery);
    const change = () => setPinned(media.matches);
    media.addEventListener('change', change);
    change();
    return () => media.removeEventListener('change', change);
  }, []);
  useEffect(() => {
    if (!pinned) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      if (!track.current || !pin.current) return;
      const travel = track.current.offsetHeight - pin.current.offsetHeight;
      if (travel <= 0) return;
      const fraction = -track.current.getBoundingClientRect().top / travel;
      setStep(Math.max(0, Math.min(stages.length - 1, Math.floor(fraction * stages.length))));
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      cancelAnimationFrame(frame);
    };
  }, [pinned]);

  function selectStage(index: number) {
    if (!track.current || !pin.current) return;
    const top = window.scrollY + track.current.getBoundingClientRect().top;
    const travel = track.current.offsetHeight - pin.current.offsetHeight;
    window.scrollTo({ top: top + travel * ((index + .5) / stages.length), behavior: 'instant' });
    setStep(index);
  }

  return <section id="ff-workflow" className="ff-method" tabIndex={-1} aria-labelledby="ff-workflow-title" ref={track} data-pinned={pinned}>
    <div className="ff-method-pin" ref={pin}><div className="ff-method-inner">
      <h2 className="ff-method-heading" id="ff-workflow-title">From a brief<br/>to a <em>test.</em></h2>
      {pinned ? <div className="ff-method-layout">
        <div className="ff-method-controls" role="group" aria-label="Experiment workflow">
          {stages.map((item, index) => <button className="ff-method-stage" key={item.title} type="button"
            aria-label={item.title} aria-pressed={step === index} onClick={() => selectStage(index)}>
            <span className="ff-method-index" aria-hidden="true">0{index + 1}</span>
            <span className="ff-method-stage-copy"><strong>{item.title}</strong>{step === index && <span>{item.text}</span>}</span>
            <span className="ff-method-toggle" aria-hidden="true">{step === index ? '−' : '+'}</span>
          </button>)}
        </div>
        <StageFigure step={step}/>
      </div> : <div className="ff-method-chapters">
        {stages.map((item, index) => <article className="ff-method-chapter" key={item.title}>
          <div><h3><span className="ff-method-index" aria-hidden="true">0{index + 1}</span>{item.title}</h3>
            <p>{item.text}</p></div>
          <StageFigure step={index}/>
        </article>)}
      </div>}
    </div></div>
  </section>;
}
