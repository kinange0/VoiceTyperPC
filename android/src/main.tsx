import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import App from './App';
import { store } from './store';
import './index.css';

// Soft UI shadows and glass blur are the first things to cost frames on weak
// hardware. Pick a safe default once, before first paint; the PC Setup screen
// can override it and stores the choice under a new key.
type PerfNavigator = Navigator & {
  deviceMemory?: number;
  connection?: { saveData?: boolean };
};

function resolvePerfMode(): 'lite' | 'full' {
  try {
    const stored = localStorage.getItem('vt:perf');
    if (stored === 'lite' || stored === 'full') return stored;
  } catch {
    // Storage unavailable; fall through to detection.
  }

  const reducedMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const nav = navigator as PerfNavigator;
  const lowMemory = nav.deviceMemory !== undefined && nav.deviceMemory <= 4;
  const lowCpu = (nav.hardwareConcurrency ?? 8) <= 4;
  const saveData = nav.connection?.saveData === true;

  return reducedMotion || lowMemory || lowCpu || saveData ? 'lite' : 'full';
}

document.documentElement.dataset.perf = resolvePerfMode();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Provider store={store}>
      <App />
    </Provider>
  </StrictMode>
);
