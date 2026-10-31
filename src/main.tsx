
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { startRemoteClient } from './integration/remote/client';

// Connects to the self-hosted server when built with `--mode server`.
startRemoteClient();

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <App />
);
