import React, { lazy, Suspense, useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import LandingPage from './LandingPage';
import { publicDemo } from './publicDemo';
import { hostedGuest, startHostedSession } from './hostedSession';

const App = lazy(() => publicDemo ? import('./PublicDemoWorkspace') : import('./App'));
const readRoute = () => window.location.hash.slice(1) || (hostedGuest ? '/workspace' : '/');

function GuestWorkspace() {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    startHostedSession().then(() => { if (current) setReady(true); }, cause => {
      if (current) setError(cause instanceof Error ? cause.message : 'The simulation host could not be reached.');
    });
    return () => { current = false; };
  }, [attempt]);
  if (ready) return <SiteRouter/>;
  return <main style={{minHeight:'100vh',display:'grid',placeItems:'center',background:'#f3f5f7',color:'#253746',fontFamily:'system-ui, sans-serif',padding:'1rem'}}>
    <section><h1>Your prototype workspace</h1>{error ? <><p role="alert">{error}</p>
      <button type="button" onClick={() => { setError(''); setAttempt(value => value + 1); }}>Retry connection</button></> :
      <p role="status">Opening your workspace…</p>}</section>
  </main>;
}

function SiteRouter() {
  const [route, setRoute] = useState(readRoute);
  const path = route.split('?')[0];
  const forwarded = publicDemo && (path === '/projects/new' || path === '/campaigns/new');
  const inWorkspace = (publicDemo && path === '/test') || /^\/(?:workspace|projects(?:\/[^/]+(?:\/analysis)?)?|campaigns(?:\/[^/]+)?|cases(?:\/[^/]+)?|runtime|settings)\/?$/.test(path);

  useEffect(() => {
    if (!forwarded) return;
    const shelf = new URLSearchParams(route.split('?')[1]).get('example') === 'shelf';
    window.location.replace('/live/?start=' + (path === '/campaigns/new' ? 'campaign' : shelf ? 'shelf' : 'project'));
  }, [forwarded, path, route]);

  useEffect(() => {
    let acceptedRoute = readRoute();
    const onHashChange = () => {
      const nextRoute = readRoute();
      if (nextRoute !== acceptedRoute && !window.dispatchEvent(new CustomEvent('failureforge:before-route-change', { cancelable: true }))) {
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#${acceptedRoute}`);
        return;
      }
      acceptedRoute = nextRoute;
      setRoute(nextRoute);
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    const path = route.split('?')[0].replace(/\/$/, '');
    if (path === '/settings' || path === '/runtime') {
      document.title = 'Settings · FailureForge';
      return;
    }
    document.title = inWorkspace
      ? 'FailureForge · Prototype workbench'
      : 'FailureForge · Discover and test prototype scenarios';
  }, [inWorkspace, route]);

  if (forwarded) return <p role="status">Opening your workbench…</p>;
  return inWorkspace
    ? <Suspense fallback={<div role="status" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#f3f5f7', color: '#253746', fontFamily: 'system-ui, sans-serif' }}>Opening your workspace…</div>}><App route={route}/></Suspense>
    : <LandingPage />;
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>{hostedGuest ? <GuestWorkspace/> : <SiteRouter/>}</React.StrictMode>,
);
