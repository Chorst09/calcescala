import {createRoot} from 'react-dom/client';
import {AuthGate} from './components/account/AuthGate.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(<AuthGate />);
