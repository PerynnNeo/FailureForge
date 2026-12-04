import React, { lazy, Suspense, useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import LandingPage from './LandingPage';
import { publicDemo } from './publicDemo';

const App = lazy(() => publicDemo ? import('./PublicDemoWorkspace') : import('./App'));
const readRoute = () => window.location.hash.slice(1) || '/';

function SiteRouter() {
  const [route, setRoute] = useState(readRoute);
  const inWorkspace = /^\/(?:workspace|projects(?:\/[^/]+(?:\/analysis)?)?|campaigns(?:\/[^/]+)?|cases(?:\/[^/]+)?|runtime|settings)\/?$/.test(route.split('?')[0]);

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

  return inWorkspace
    ? <Suspense fallback={<div role="status" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#f3f5f7', color: '#253746', fontFamily: 'system-ui, sans-serif' }}>Opening your workspace…</div>}><App route={route}/></Suspense>
    : <LandingPage />;
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><SiteRouter /></React.StrictMode>,
);
