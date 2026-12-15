import { render } from 'preact';
import '../styles/themes.css';
import { ViewerApp } from './ViewerApp';

const root = document.getElementById('app');
if (root) {
  render(<ViewerApp />, root);
}
