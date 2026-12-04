/// <reference types="vite/client" />

export const publicDemo = import.meta.env.VITE_FAILUREFORGE_PUBLIC_DEMO === '1';
export const workbenchHref = publicDemo ? '/live/' : '#/workspace';
export const newPrototypeHref = publicDemo ? '/live/?start=project' : '#/projects/new';
export const sampleTestHref = publicDemo ? '#/test?example=beam' : '#/projects/new?example=shelf';
