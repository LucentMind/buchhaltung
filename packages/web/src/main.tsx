import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { AgentProvider } from './kontext/AgentKontext';
import { JahrProvider } from './kontext/JahrKontext';
import { SperrProvider } from './kontext/SperrKontext';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-sans/700.css';
import '@fontsource/ibm-plex-mono/400.css';
import './stil.css';

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 5_000 } } });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <JahrProvider>
        <BrowserRouter>
          <SperrProvider>
            <AgentProvider>
              <App />
            </AgentProvider>
          </SperrProvider>
        </BrowserRouter>
      </JahrProvider>
    </QueryClientProvider>
  </StrictMode>,
);
