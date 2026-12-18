import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { WorkspaceProvider } from './lib/workspaceContext.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <WorkspaceProvider>
    <App />
  </WorkspaceProvider>
);
