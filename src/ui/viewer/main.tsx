import { render } from 'preact';
import '../styles/fonts.css';
import '../tokens/antigravity.tokens.css';
import '../tokens/aistudio.tokens.css';
import '../styles/themes.css';
import '../styles/antigravity-shell.css';
import '../styles/aistudio-shell.css';
import '../styles/viewer-modals.css';
import { ViewerApp } from './ViewerApp';

const root = document.getElementById('app');
if (root) {
  render(<ViewerApp />, root);
}
