import { useEffect, useRef, useState, type RefObject } from 'react';
import * as THREE from 'three';
import { adapters, type Definition, type Comparison, type Point, type Result } from './BrowserWorkbenchPhysics';

function nearest(points: Point[], x: number) {
  let best = points[0];
  for (const point of points) { if (Math.abs(x-point.x) < Math.abs(x-best.x)) best = point; }
  return best;
}
const valueText = (value: number) => Number(value.toPrecision(6)).toString();
type CameraSource = { canvas: HTMLCanvasElement; paint: (position: number) => void };
function headForce(definition: Definition, changed: boolean, t: number) {
  const get = (key: string) => changed && definition.change.field === key ? definition.change.value : definition.inputs[key];
  const ms=t*1000, onset=get('head_onset_ms');
  return ms>=onset && ms<onset+get('head_duration_ms') ? get('head_force_n') : 0;
}

function Camera({ definition, result, pair, x, detail, title, factor, capture }: {
  definition: Definition; result: Result; pair: Comparison; x: number; detail: boolean; title: string; factor: number;
  capture: RefObject<CameraSource | null>;
}) {
  const host = useRef<HTMLDivElement>(null);
  const draw = useRef<((x: number) => void) | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false }); }
    catch { setUnavailable(true); return; }
    setUnavailable(false);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0xeaf0ef);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x73868b, 2.6));
    const key = new THREE.DirectionalLight(0xfff2da, 2);
    key.position.set(1,6,4); scene.add(key);
    function box(w: number, h: number, d: number, color: number, px: number, py: number, pz: number, parent: THREE.Object3D = scene) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w,h,d),new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.16 }));
      mesh.position.set(px,py,pz); parent.add(mesh); return mesh;
    }
    const isLift = definition.adapter === 'packaging_lift_timed_v2', isThermal = definition.adapter === 'thermal_rod';
    const params = definition.inputs;
    const lens = new THREE.OrthographicCamera(-3,3,2,-2,0.01,100);
    lens.position.set(detail ? 0.2 : 3.1, detail ? 1.95 : 2.9, detail ? 6 : 5.2);
    lens.lookAt(0, isLift ? 1.0 : 0.6, 0);
    box(5.5,0.13,2.15,0x90a1a4,0,-0.1,0);
    const moving = new THREE.Group(); scene.add(moving);
    const half = 1.8, beamScale = 3.6 / (1000 * (params.length_m ?? 1)) * factor;
    let marker: THREE.Mesh | undefined, pulse: THREE.Group | undefined;
    if (isLift) {
      box(1.95,0.18,1.15,0x3b515c,0,0.07,0);
      for (const side of [-1,1]) {
        box(0.11,2.35,0.14,0x6d8085,side*0.76,1.25,-0.26);
        box(0.18,0.35,0.27,0x394f5b,side*0.76,0,-0.26,moving);
      }
      box(1.87,0.15,1.0,0x267472,0,0,0,moving);
      box(0.82,0.29,0.61,0xb68a51,0,0.23,0,moving);
      box(1.7,0.18,0.38,0x51666b,0,2.45,-0.25);
      box(0.28,0.48,0.28,0x7d8f93,0,2.17,0);
      box(0.85,0.10,0.6,0xb77b49,0,1.90,0);
      // A visible downward arrow marks the prescribed external force. The
      // mechanical model supplies a force schedule, so head motion is unmeasured.
      pulse=new THREE.Group();scene.add(pulse);
      box(0.05,0.24,0.05,0xc74f25,0,0.15,0,pulse);
      const tip=new THREE.Mesh(new THREE.ConeGeometry(0.085,0.15,16),new THREE.MeshStandardMaterial({color:0xc74f25}));
      tip.rotation.z=Math.PI;pulse.add(tip);
    } else {
      box(0.23,1.25,0.76,0x566a70,-half-0.10,0.55,0);
      const all = [...pair.reference.points,...pair.changed.points].map(p => p.y);
      const low = Math.min(...all,result.limit), high = Math.max(...all,result.limit);
      const tempColor = (temp: number) => new THREE.Color().setHSL((1 - Math.max(0, Math.min(1,(temp-low)/(high-low || 1))))*0.60, 0.72, 0.45);
      const radius = Math.min(0.75,Math.max(0.008, 3.6*Math.sqrt((params.area_m2 ?? 0)/Math.PI)/params.length_m));
      const thickness = Math.min(0.8,Math.max(0.012,3.6*(params.height_m ?? 0)/params.length_m));
      const width = Math.min(1.5,Math.max(0.025,3.6*(params.width_m ?? 0)/params.length_m));
      for (let i=1; i<result.points.length; i++) {
        const left=result.points[i-1], right=result.points[i];
        const dx=(right.x-left.x)*3.6/params.length_m, px=-half+(right.x+left.x)*half/params.length_m;
        if (isThermal) {
          const segment=new THREE.Mesh(new THREE.CylinderGeometry(radius,radius,dx,20),
            new THREE.MeshStandardMaterial({ color: tempColor((left.y+right.y)/2) }));
          segment.rotation.z=Math.PI/2; segment.position.set(px,0.83,0); scene.add(segment);
        } else {
          const dy = -(right.y-left.y)*beamScale;
          const segment = box(Math.hypot(dx,dy),thickness,width,0x4d8992,px,0.83-(right.y+left.y)*beamScale/2,0);
          segment.rotation.z=Math.atan2(dy,dx);
        }
      }
      marker = new THREE.Mesh(new THREE.ConeGeometry(0.068,0.17,16),new THREE.MeshStandardMaterial({ color: 0x233d43 }));
      marker.rotation.z=Math.PI; scene.add(marker);
      marker.userData.offset = isThermal ? radius+0.13 : thickness/2+0.13;
    }
    let position = 0;
    function render(next: number) {
      position = next;
      const point = nearest(result.points,next);
      if (isLift) {
        moving.position.y = 0.28+point.y*0.0075;
        if(pulse){pulse.position.set(0.52,moving.position.y+0.16,0.43);pulse.visible=headForce(definition,result===pair.changed,point.x)>0;}
      }
      else if (marker) marker.position.set(-half+3.6*point.x/params.length_m,
        0.83+(isThermal ? 0 : -point.y*beamScale)+marker.userData.offset,0);
      renderer.render(scene,lens);
    }
    function resize() {
      const w = el!.clientWidth || 360, h = el!.clientHeight || 220;
      const vertical = Math.max(detail ? 1.18 : 1.42, (isLift ? 1.6 : 2.2)*h/w);
      lens.left=-vertical*w/h; lens.right=vertical*w/h; lens.top=vertical; lens.bottom=-vertical;
      lens.updateProjectionMatrix(); renderer.setSize(w,h,false); render(position);
    }
    draw.current=render; capture.current={canvas:renderer.domElement,paint:render}; resize();
    const observer = new ResizeObserver(resize); observer.observe(el);
    return () => {
      observer.disconnect(); draw.current=null; capture.current=null;
      scene.traverse(object => { if (object instanceof THREE.Mesh) {
        object.geometry.dispose(); const materials=Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach(material => material.dispose());
      }});
      renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove();
    };
  }, [definition,result,pair,detail,factor,capture]);
  useEffect(() => { draw.current?.(x); }, [x,detail,result]);
  const point=nearest(result.points,x), lift=definition.adapter === 'packaging_lift_timed_v2';
  return <figure className="browser-camera"><figcaption><strong>{title}</strong><span className={'browser-verdict '+result.verdict.toLowerCase()}>{result.verdict}</span></figcaption>
    <div className="browser-camera-view" role="img" aria-label={title+' 3D view of '+adapters[definition.adapter].title} ref={host}>
      {unavailable && <span>3D graphics unavailable on this device. The measurements are available below.</span>}</div>
    <p>{lift ? 'Height '+valueText(point.y)+' mm · Error ' : definition.adapter === 'thermal_rod' ? 'Temperature ' : 'Deflection '}
      <strong>{valueText(point.measured)} {result.unit}</strong></p>
    {lift && <p>Downward head force <strong>{valueText(headForce(definition,result===pair.changed,point.x))} N</strong></p>}
    <p>{result.measure} <strong>{valueText(result.peak)} {result.unit}</strong> at {valueText(result.at)} {lift ? 's' : 'm'}. Limit {valueText(result.limit)} {result.unit}.</p>
  </figure>;
}

export default function BrowserWorkbenchReplay({ definition, pair }: { definition: Definition; pair: Comparison }) {
  const [x,setX] = useState(0), [playing,setPlaying] = useState(false), [detail,setDetail]=useState(false);
  const [exporting,setExporting]=useState(false), [videoError,setVideoError]=useState('');
  const referenceCamera=useRef<CameraSource|null>(null), changedCamera=useRef<CameraSource|null>(null);
  const cancelCapture=useRef<(()=>void)|null>(null);
  const lift=definition.adapter==='packaging_lift_timed_v2', end=lift ? 2 : definition.inputs.length_m;
  const maxDisp=Math.max(pair.changed.peak,pair.reference.peak);
  const factor=definition.adapter==='structural_beam' && maxDisp>0 ? Math.min(1000,0.55*definition.inputs.length_m*1000/(3.6*maxDisp)) : 1;
  useEffect(() => { setX(0); setPlaying(false); setExporting(false); setVideoError(''); return ()=>cancelCapture.current?.(); }, [pair]);
  useEffect(() => {
    if (!playing) return;
    let id: number, previous=performance.now();
    const tick = (now: number) => {
      const delta=(now-previous)/1000; previous=now;
      setX(value => Math.min(end,value+delta*end/(lift ? 2 : 5)));
      id=requestAnimationFrame(tick);
    };
    id=requestAnimationFrame(tick); return () => cancelAnimationFrame(id);
  }, [playing,end,lift]);
  useEffect(() => { if (x>=end) setPlaying(false); }, [x,end]);
  const event = pair.changed.firstOutside;
  function exportVideo() {
    const sources=[referenceCamera.current,changedCamera.current];
    if(!sources[0] || !sources[1] || typeof MediaRecorder==='undefined' || !HTMLCanvasElement.prototype.captureStream) {
      setVideoError('Video export needs WebGL and browser recording support. You can download the numeric evidence on this device.');return;
    }
    const sheet=document.createElement('canvas'); sheet.width=960; sheet.height=360;
    const ctx=sheet.getContext('2d');
    if(!ctx) {setVideoError('A recording surface could not be created.');return;}
    const format=['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm','video/mp4'].find(v=>MediaRecorder.isTypeSupported(v));
    if(!format) {setVideoError('This browser cannot encode a supported video format.');return;}
    let stream: MediaStream | undefined, recorder: MediaRecorder;
    try { stream=sheet.captureStream(24);recorder=new MediaRecorder(stream,{mimeType:format,videoBitsPerSecond:2000000}); }
    catch {stream?.getTracks().forEach(track=>track.stop());setVideoError('This browser could not start the video encoder.');return;}
    setVideoError('');setPlaying(false);setExporting(true);
    const parts:BlobPart[]=[];let frame=0,aborted=false;
    function cleanup() {cancelAnimationFrame(frame);stream?.getTracks().forEach(track=>track.stop());if(cancelCapture.current===cancel)cancelCapture.current=null;}
    function cancel(){aborted=true;cancelAnimationFrame(frame);if(recorder.state!=='inactive')recorder.stop();else cleanup();}
    cancelCapture.current=cancel;
    recorder.ondataavailable=e=>{if(e.data.size)parts.push(e.data);};
    recorder.onerror=()=>{aborted=true;cleanup();setExporting(false);setVideoError('The browser interrupted the video encoding.');};
    recorder.onstop=()=>{
      cleanup();if(aborted)return;setExporting(false);setX(end);
      if(!parts.length){setVideoError('The encoder returned no video frames.');return;}
      const url=URL.createObjectURL(new Blob(parts,{type:format})), a=document.createElement('a');
      a.href=url;a.download=definition.adapter+'-comparison.'+(format.startsWith('video/mp4')?'mp4':'webm');a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
    };
    const duration=lift?2000:5000;let start=0;
    function paint(now:number) {
      if(!start)start=now;
      const position=end*Math.min(1,(now-start)/duration);
      ctx!.fillStyle='#16303c';ctx!.fillRect(0,0,960,360);
      for(let i=0;i<2;i++) {
        const source=sources[i]!, r=i?pair.changed:pair.reference;
        source.paint(position);
        const w=480,h=258, scale=Math.min(w/source.canvas.width,h/source.canvas.height);
        const dw=scale*source.canvas.width,dh=scale*source.canvas.height;
        ctx!.fillStyle='#eaf0ef';ctx!.fillRect(i*w,37,w,h);
        ctx!.drawImage(source.canvas,i*w+(w-dw)/2,37+(h-dh)/2,dw,dh);
        ctx!.fillStyle='white';ctx!.font='bold 18px sans-serif';ctx!.fillText((i?'Changed condition':'Reference')+' · '+r.verdict,i*w+12,25);
        ctx!.font='16px sans-serif';ctx!.fillText((lift?'Height error':definition.adapter==='thermal_rod'?'Temperature':'Deflection')+' '+valueText(nearest(r.points,position).measured)+' '+r.unit+' · limit '+valueText(r.limit)+' '+r.unit,i*w+12,320);
        ctx!.font='14px sans-serif';ctx!.fillText((lift?'Time ':'Station ')+valueText(position)+(lift?' s':' m')+' · '+
          (lift?'Downward head force '+valueText(headForce(definition,i===1,position))+' N':adapters[definition.adapter].title),i*w+12,344);
      }
      if(now-start<duration+180)frame=requestAnimationFrame(paint);else recorder.stop();
    }
    try {recorder.start();frame=requestAnimationFrame(paint);} catch {cleanup();setExporting(false);setVideoError('The browser could not record this camera view.');}
  }
  return <section className="browser-replay" aria-label="Fresh 3D comparison"><div className="browser-replay-title"><h3>Compare your runs</h3>
    <label>Camera <select aria-label="Camera angle" value={detail ? 'detail' : 'main'} disabled={exporting} onChange={e=>setDetail(e.target.value==='detail')}><option value="main">Main</option><option value="detail">Detail</option></select></label></div>
    <div className="browser-cameras"><Camera definition={definition} result={pair.reference} pair={pair} x={x} title="Reference" detail={detail} factor={factor} capture={referenceCamera}/>
      <Camera definition={definition} result={pair.changed} pair={pair} x={x} title="Changed condition" detail={detail} factor={factor} capture={changedCamera}/></div>
    <div className="browser-playback"><button className="button secondary" type="button" disabled={exporting} onClick={()=>{ if (x>=end) setX(0); setPlaying(!playing); }}>{playing?'Pause':'Play both'}</button>
      <label>{lift?'Elapsed time':'Station'} <output>{valueText(x)} {lift?'s':'m'}</output><input type="range" min="0" max={end} step={end/500} value={x} disabled={exporting} onChange={e=>{setPlaying(false);setX(Number(e.target.value));}}/></label>
      {event!==null && <button type="button" className="button secondary" disabled={exporting} onClick={()=>{setPlaying(false);setX(pair.changed.points[event].x);}}>First sample outside limit</button>}
      <button type="button" className="button secondary" disabled={exporting} onClick={exportVideo}>{exporting?'Recording replay…':'Download replay video'}</button></div>
    {videoError && <p role="alert">{videoError}</p>}
    {definition.adapter==='structural_beam' && <p>Both views use a displacement scale of ×{valueText(factor)}.</p>}
    {definition.adapter==='thermal_rod' && <p>Both views share one temperature scale, from {valueText(Math.min(pair.changed.limit,...pair.reference.points.map(p=>p.y),...pair.changed.points.map(p=>p.y)))} K (blue) to {valueText(Math.max(pair.changed.limit,...pair.reference.points.map(p=>p.y),...pair.changed.points.map(p=>p.y)))} K (red). The rod has an equivalent circular section.</p>}
    <p>{pair.changed.note}</p>
    <details><summary>Inspect the calculated samples</summary><div className="browser-data-tables">{[pair.reference,pair.changed].map((r,i)=><div key={i}><h4>{i?'Changed':'Reference'}</h4>
      <table><thead><tr><th>{lift?'Time (s)':'Station (m)'}</th><th>{r.measure.replace('Peak ','')} ({r.unit})</th></tr></thead>
      <tbody>{r.points.map(p=><tr key={p.x}><td>{valueText(p.x)}</td><td>{valueText(p.measured)}</td></tr>)}</tbody></table></div>)}</div></details>
  </section>;
}
