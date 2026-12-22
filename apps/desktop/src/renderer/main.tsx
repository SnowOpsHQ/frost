import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { WIDE_TRAFFIC_LIGHT_ZONE } from '@app/specs/title-bar.spec';
// First of all stylesheets: every design token (specs/design-tokens.spec.ts), before any rule that reads one.
import './tokens.css';
// Right after the tokens: the bundled Geist faces (fonts.css, @font-face only; loaded only when a rule uses them).
import './fonts.css';
import './theme';
// Before `App`: the chrome's uncaught errors go to main from here on (kept only when `errors` is on).
import './settings-telemetry-errors';
import { App } from './App';
import { actions } from './ipc';
import './surfaces.css';
import './styles.css';

// The window controls' native dimensions can change independently of Electron's version.
// Read the first visible overlay once. CSS continues to handle resizing and fullscreen.
const controls = (navigator as Navigator & { windowControlsOverlay?: EventTarget & { visible: boolean; getTitlebarAreaRect(): DOMRect } }).windowControlsOverlay;
function fitWindowButtons() {
  if (!controls?.visible) return;
  controls.removeEventListener('geometrychange', fitWindowButtons);
  const { x, height } = controls.getTitlebarAreaRect();
  if (x === WIDE_TRAFFIC_LIGHT_ZONE.x && height === WIDE_TRAFFIC_LIGHT_ZONE.height) void actions.fitWindowButtons();
}
if (navigator.userAgent.includes('Macintosh')) {
  controls?.addEventListener('geometrychange', fitWindowButtons);
  fitWindowButtons();
}

const root = document.getElementById('root');
if (!root) throw new Error('#root element missing');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
