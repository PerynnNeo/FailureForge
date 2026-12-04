import { solverVersion, type Definition, type Comparison } from './BrowserWorkbenchPhysics';

export type BrowserRun = { id: string; projectId: string; revision: number; createdAt: string; sourceFile?: string;
  solverVersion: string; schema: 'failureforge.browser-comparison/v1'; definition: Definition; comparison: Comparison };
export type Project = { id: string; label: string; revision: number; lastRunId: string; modified: string };

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve,reject) => {
    const request=indexedDB.open('failureforge-browser-workbench',1);
    request.onupgradeneeded=()=>{
      request.result.createObjectStore('projects',{ keyPath:'id' });
      request.result.createObjectStore('runs',{ keyPath:'id' }).createIndex('project','projectId');
    };
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>resolve(request.result);
  });
}
export async function savedProjects(): Promise<Project[]> {
  const db=await openDatabase();
  try {
    const items=await new Promise<Project[]>((resolve,reject)=>{
      const request=db.transaction('projects').objectStore('projects').getAll();
      request.onsuccess=()=>resolve(request.result); request.onerror=()=>reject(request.error);
    });
    return items.sort((a,b)=>b.modified.localeCompare(a.modified));
  } finally { db.close(); }
}
export async function projectRuns(id: string): Promise<BrowserRun[]> {
  const db=await openDatabase();
  try {
    return await new Promise<BrowserRun[]>((resolve,reject)=>{
      const request=db.transaction('runs').objectStore('runs').index('project').getAll(id);
      request.onsuccess=()=>resolve((request.result as BrowserRun[]).sort((a,b)=>b.revision-a.revision));
      request.onerror=()=>reject(request.error);
    });
  } finally { db.close(); }
}
export function freshRun(definition: Definition, comparison: Comparison, projectId: string, sourceFile?: string): BrowserRun {
  return { id:crypto.randomUUID(), projectId, revision:0, createdAt:new Date().toISOString(), sourceFile,
    schema:'failureforge.browser-comparison/v1', solverVersion, definition, comparison };
}
export async function saveRun(run: BrowserRun): Promise<BrowserRun> {
  const db=await openDatabase();
  try {
    return await new Promise<BrowserRun>((resolve,reject)=>{
      // A writer owns both stores until commit. Concurrent tabs get distinct immutable revisions.
      const tx=db.transaction(['projects','runs'],'readwrite'), projects=tx.objectStore('projects');
      let saved: BrowserRun;
      const read=projects.get(run.projectId);
      read.onsuccess=()=>{
        saved={...run, revision:((read.result as Project | undefined)?.revision ?? 0)+1};
        tx.objectStore('runs').add(saved);
        projects.put({ id:saved.projectId,label:saved.definition.label,revision:saved.revision,lastRunId:saved.id,modified:saved.createdAt } satisfies Project);
      };
      tx.oncomplete=()=>resolve(saved);
      tx.onabort=()=>reject(tx.error ?? new Error('Storage transaction was interrupted.'));
    });
  } finally { db.close(); }
}
