import { createRoot } from 'react-dom/client';
// First of all stylesheets: every design token (specs/design-tokens.spec.ts), before any rule that reads one.
import '../tokens.css';
import '../fonts.css';
import './theme';
import { FloatingView } from './FloatingView';
import './floating.css';

const root = document.getElementById('root');
if (!root) throw new Error('#root element missing');

createRoot(root).render(<FloatingView />);
