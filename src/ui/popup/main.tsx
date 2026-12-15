import { render } from 'preact';
import '../styles/fonts.css';
import '../tokens/antigravity.tokens.css';
import '../tokens/aistudio.tokens.css';
import '../styles/themes.css';
import { PopupApp } from './PopupApp';

const root = document.getElementById('app');
if (root) {
  render(<PopupApp />, root);
}
