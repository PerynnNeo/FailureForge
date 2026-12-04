import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Notice, SectionHeading } from './components';
import { adapters, compare, example, readDefinition, type Adapter, type Definition } from './BrowserWorkbenchPhysics';
import { freshRun, projectRuns, savedProjects, saveRun, type BrowserRun, type Project } from './BrowserWorkbenchStore';
import './BrowserWorkbench.css';

const Replay=lazy(()=>import('./BrowserWorkbenchReplay'));
const aliases: Record<string,Adapter>={ lift:'packaging_lift_timed_v2', beam:'structural_beam', thermal:'thermal_rod' };
function download(filename: string, data: unknown) {
  const href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  const a=document.createElement('a'); a.download=filename; a.href=href; a.click();
  window.setTimeout(()=>URL.revokeObjectURL(href),2000);
}
const template=(route: string) => example(aliases[new URLSearchParams(route.split('?')[1]).get('example') ?? 'lift'] ?? 'packaging_lift_timed_v2');

export default function BrowserWorkbench({route='/test'}: {route?: string}) {
  const [draft,setDraft]=useState(()=>template(route));
  const [projects,setProjects]=useState<Project[]>([]), [history,setHistory]=useState<BrowserRun[]>([]);
  const [run,setRun]=useState<BrowserRun|null>(null), [project,setProject]=useState<string|null>(null);
  const [error,setError]=useState(''), [storage,setStorage]=useState(''), [busy,setBusy]=useState(false);
  const [source,setSource]=useState<string>();
  const input=useRef<HTMLInputElement>(null), workspaceGeneration=useRef(0), working=useRef(false);
  const resultHeading=useRef<HTMLHeadingElement>(null), focusNewResult=useRef(false);
  function reset(d: Definition,filename?: string) {
    workspaceGeneration.current++;
    setDraft(d);setProject(null);setRun(null);setHistory([]);setSource(filename);setError('');
  }
  useEffect(()=>{reset(template(route));},[route]);
  useEffect(()=>{
    if(run && focusNewResult.current){focusNewResult.current=false;resultHeading.current?.focus();}
  },[run]);
  useEffect(()=>{
    let active=true;
    const refresh=()=>{savedProjects().then(list=>{if(active)setProjects(list);}).catch(()=>{if(active)setStorage('Browser storage is unavailable. Download your evidence after running a comparison.');});};
    refresh();window.addEventListener('focus',refresh);
    return ()=>{active=false;window.removeEventListener('focus',refresh);};
  },[]);
  function restore(item: BrowserRun) {
    setDraft(structuredClone(item.definition));setRun(item);setProject(item.projectId);setSource(item.sourceFile);setError('');
  }
  async function selectProject(id: string) {
    const generation=++workspaceGeneration.current;
    try {
      const entries=await projectRuns(id);
      if(generation!==workspaceGeneration.current) return;
      if(!entries.length) throw new Error('This project has no saved comparison.');
      setHistory(entries);restore(entries[0]);
    } catch { if(generation===workspaceGeneration.current)setError('This saved project could not be opened.');}
  }
  async function importFile(file?: File) {
    if(!file)return;
    const generation=++workspaceGeneration.current;
    try {
      if(file.size>1024*1024) throw new Error('Choose a prototype JSON file smaller than 1 MiB.');
      const content=await file.text();
      let parsed:unknown;
      try {parsed=JSON.parse(content);} catch {throw new Error('This file does not contain valid JSON. Download a template for the expected fields.');}
      const loaded=readDefinition(parsed);
      if(generation===workspaceGeneration.current)reset(loaded,file.name);
    } catch(e) {if(generation===workspaceGeneration.current)setError(e instanceof Error?e.message:'The prototype file could not be read.');}
  }
  async function execute() {
    if(working.current)return;
    working.current=true;setBusy(true);setError('');
    const generation=workspaceGeneration.current;
    try {
      const d=readDefinition(draft);
      const result=compare(d);
      const item=freshRun(d,result,project??crypto.randomUUID(),source);
      let saved=item;
      try {saved=await saveRun(item);}
      catch {setStorage('This comparison ran successfully, but browser storage is unavailable. Download the evidence to keep it.');}
      if(generation!==workspaceGeneration.current)return;
      focusNewResult.current=true;
      setRun(saved);setProject(saved.projectId);
      setHistory(old=>[saved,...old]);
      if(saved.revision) {
        setStorage('');
        try {const list=await savedProjects();if(generation===workspaceGeneration.current)setProjects(list);} catch { /* Run already committed. */ }
      }
    } catch(e) {if(generation===workspaceGeneration.current)setError(e instanceof Error?e.message:'The comparison could not run.');}
    finally {working.current=false;setBusy(false);}
  }
  const model=adapters[draft.adapter], activeFields=model.fields.filter(f=>Object.hasOwn(draft.inputs,f.key));
  const factors=activeFields.filter(f=>model.factors.includes(f.key)), factor=factors.find(f=>f.key===draft.change.field)!;
  const changed=run && JSON.stringify(draft)!==JSON.stringify(run.definition);
  return <div className="browser-workbench">
    <SectionHeading title="Test a prototype" description="Run a reference and a changed operating condition. Your files and saved comparisons stay in this browser."/>
    <section className="card card-pad browser-inputs">
      <div className="browser-tools">
        <label>Prototype model<select value={draft.adapter} onChange={e=>reset(example(e.target.value as Adapter))}>
          {Object.entries(adapters).map(([key,m])=><option key={key} value={key}>{m.title}</option>)}</select></label>
        <button type="button" className="button secondary" onClick={()=>reset(example(draft.adapter))}>New prototype</button>
        <button type="button" className="button secondary" onClick={()=>input.current?.click()}>Import prototype JSON</button>
        <input ref={input} hidden type="file" accept=".json,application/json" aria-label="Prototype JSON file" onChange={e=>{void importFile(e.target.files?.[0]);e.target.value='';}}/>
        <button type="button" className="project-inline-button" onClick={()=>download(draft.adapter+'-prototype.json',example(draft.adapter))}>Download template</button>
      </div>
      {projects.length>0 && <label>Saved prototypes<select value={projects.some(p=>p.id===project)?project??'':''} onChange={e=>{if(e.target.value)void selectProject(e.target.value);else reset(example(draft.adapter));}}>
        <option value="">Unsaved prototype</option>{projects.map(p=><option key={p.id} value={p.id}>{p.label} · revision {p.revision}</option>)}</select></label>}
      <label>Prototype name<input maxLength={120} value={draft.label} onChange={e=>setDraft({...draft,label:e.target.value})}/></label>
      {source && <p>Imported file · {source}</p>}
      <p>{model.description}</p>
      <details><summary>Reference model and operating inputs</summary><div className="browser-fields">
        {activeFields.map(f=><label key={f.key}>{f.label}{f.unit?' ('+f.unit+')':''}<input type="number" step={f.integer?1:'any'}
          value={Number.isFinite(draft.inputs[f.key])?draft.inputs[f.key]:''} min={f.min} max={f.max}
          onChange={e=>setDraft({...draft,inputs:{...draft.inputs,[f.key]:e.target.valueAsNumber}})}/></label>)}
      </div></details>
      <div className="browser-change">
        <label>Operating condition<select value={draft.change.field} onChange={e=>setDraft({...draft,change:{field:e.target.value,value:draft.inputs[e.target.value]}})}>
          {factors.map(f=><option key={f.key} value={f.key}>{f.label}{f.unit?' ('+f.unit+')':''}</option>)}</select></label>
        <label>Reference value ({factor.unit})<input type="number" step={factor.integer?1:'any'} value={Number.isFinite(draft.inputs[factor.key])?draft.inputs[factor.key]:''}
          onChange={e=>setDraft({...draft,inputs:{...draft.inputs,[factor.key]:e.target.valueAsNumber}})}/></label>
        <label>Changed value ({factor.unit})<input type="number" step={factor.integer?1:'any'} value={Number.isFinite(draft.change.value)?draft.change.value:''}
          onChange={e=>setDraft({...draft,change:{...draft.change,value:e.target.valueAsNumber}})}/></label>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      <button className="button primary" type="button" disabled={busy} onClick={()=>void execute()}>{busy?'Running…':'Run comparison'}</button>
    </section>
    {storage && <Notice tone="warning">{storage}</Notice>}
    {run && <section className="card card-pad browser-results">
      <div className="browser-tools"><h3 tabIndex={-1} ref={resultHeading}>{run.definition.label}{run.revision?' · Revision '+run.revision:''}</h3>
        {history.length>1 && <label>Saved comparison<select value={run.id} onChange={e=>{const item=history.find(v=>v.id===e.target.value);if(item)restore(item);}}>
          {history.map(v=><option value={v.id} key={v.id}>Revision {v.revision} · {new Date(v.createdAt).toLocaleString()}</option>)}</select></label>}
        <button className="button secondary" type="button" onClick={()=>download('failureforge-'+run.id+'.json',run)}>Download evidence</button></div>
      <p>{adapters[run.definition.adapter].fields.find(f=>f.key===run.definition.change.field)?.label} · {run.definition.inputs[run.definition.change.field]} → {run.definition.change.value} {adapters[run.definition.adapter].fields.find(f=>f.key===run.definition.change.field)?.unit}</p>
      {changed && <Notice>The inputs have changed. Run another comparison to see their effect.</Notice>}
      <Suspense fallback={<p>Loading the comparison…</p>}><Replay definition={run.definition} pair={run.comparison}/></Suspense>
    </section>}
  </div>;
}
