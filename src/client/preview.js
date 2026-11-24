import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/dm-sans/latin-500.css';
import '@fontsource/dm-sans/latin-700.css';
import {requestExpandedMode} from '@devvit/web/client';
import './preview.css';

const time = document.querySelector('time');
const day = new Date();
time.dateTime = day.toISOString().slice(0,10);
time.textContent = day.toLocaleDateString('en-US', {weekday:'long', month:'short', day:'numeric', timeZone:'UTC'});
document.querySelector('button').addEventListener('click', event => {
  try { requestExpandedMode(event, 'game', {title:'Crosstown Rush'}); }
  catch { document.querySelector('[role=status]').textContent = 'Open this post in Reddit to launch the game.'; }
});
