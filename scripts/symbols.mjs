// symbols.mjs — liste des tickers à télécharger, lue par scripts/fetch_yahoo.py.
import fs from 'node:fs';
import * as E from '../app/engine.js';
let wl = [];
try { wl = JSON.parse(fs.readFileSync(new URL('../config/watchlist.json', import.meta.url), 'utf8')).tickers || []; } catch { wl = []; }
const full = E.ASSETS.map(a => a.s).concat('^VIX');
const short = ['EURUSD=X', 'GBPUSD=X', 'JPY=X', 'EURCHF=X'].concat(wl.map(String).filter(s => /^[A-Za-z0-9^][A-Za-z0-9.=^&\-]{0,19}$/.test(s)).slice(0, 40));
process.stdout.write(JSON.stringify({ start: '2006-01-01', full, short }));
