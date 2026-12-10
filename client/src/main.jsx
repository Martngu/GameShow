import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'framer-motion';
import './styles.css';
import Home from './views/Home.jsx';
import ScreenView from './views/ScreenView.jsx';
import HostView from './views/HostView.jsx';
import PlayView from './views/PlayView.jsx';
import TemplateManager from './views/TemplateManager.jsx';
import TemplateEditor from './views/TemplateEditor.jsx';
import HistoryPage from './views/HistoryPage.jsx';
import HostGate from './components/HostGate.jsx';

function App() {
  const [page = '', arg] = window.location.pathname.split('/').filter(Boolean);
  if (page === 'screen') return <ScreenView />;
  if (page === 'host') return <HostGate><HostView /></HostGate>;
  if (page === 'play') return <PlayView />;
  if (page === 'history') return <HostGate><HistoryPage id={arg} /></HostGate>;
  if (page === 'summary') return <HistoryPage token={arg} />;
  if (page === 'templates') return <HostGate>{arg ? <TemplateEditor id={arg} /> : <TemplateManager />}</HostGate>;
  return <Home />;
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <App />
    </MotionConfig>
  </StrictMode>,
);
