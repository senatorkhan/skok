import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { createGame } from './game.js';
import './style.css';

const game = createGame();
createRoot(document.getElementById('root')).render(<App game={game} />);
