// Ganzseitige Screenshots aller Seiten. Aufruf: pnpm ui:screenshots -- http://localhost:5174 <ausgabeordner> [jahr]
// Browser über BROWSER (Pfad), sonst Edge oder Chrome an den Standardorten unter Windows.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// pnpm reicht das Trennzeichen „--“ aus `pnpm ui:screenshots -- …` als eigenes Argument weiter; es wird ignoriert.
const [basis = 'http://localhost:5174', aus = 'ui-screenshots', jahr = String(new Date().getFullYear())] = process.argv.slice(2).filter((a) => a !== '--');
const ausgabe = resolve(process.env.INIT_CWD ?? process.cwd(), aus);
mkdirSync(ausgabe, { recursive: true });
const kandidaten = [process.env.BROWSER, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
const browser = kandidaten.find((p) => p && existsSync(p));
if (!browser) throw new Error('Kein Browser gefunden; BROWSER=<pfad> setzen');

const SEITEN = [
  ['01-uebersicht', '/'], ['02-buchen', '/buchen'], ['03-bank-import', '/bank-import'], ['04-konten', '/konten'], ['05-anlagen', '/anlagen'],
  ['06-auswertungen', '/auswertungen'], ['07-abschluss', '/abschluss'], ['08-fristen-exporte', '/exporte'], ['09-elster', '/elster'],
  ['10-protokoll', '/protokoll'], ['11-einstellungen', '/einstellungen'],
];
const BREITEN = [1440, 1100, 390];

const profil = mkdtempSync(join(tmpdir(), 'ui-shots-'));
const prozess = spawn(browser, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--remote-debugging-port=9333', `--user-data-dir=${profil}`, 'about:blank'], { stdio: 'ignore' });
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
let ws;
try {
  let ziel;
  for (let i = 0; i < 40 && !ziel; i++) {
    await warte(250);
    try { ziel = (await (await fetch('http://127.0.0.1:9333/json/list')).json()).find((t) => t.type === 'page'); } catch { /* Browser startet noch */ }
  }
  if (!ziel) throw new Error('Browser antwortet nicht auf Port 9333');
  ws = new WebSocket(ziel.webSocketDebuggerUrl);
  await new Promise((r, f) => {
    ws.addEventListener('open', r);
    ws.addEventListener('error', () => f(new Error('WebSocket-Verbindung zum Browser fehlgeschlagen')));
  });
  let zaehler = 0;
  const offen = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && offen.has(m.id)) { offen.get(m.id)(m); offen.delete(m.id); } });
  const cdp = (method, params = {}) => new Promise((r) => { const id = ++zaehler; offen.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  const js = async (expression) => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
  await cdp('Page.enable');

  for (const breite of BREITEN) {
    for (const [name, pfad] of SEITEN) {
      await cdp('Emulation.setDeviceMetricsOverride', { width: breite, height: 900, deviceScaleFactor: 1, mobile: breite < 600 });
      await cdp('Page.navigate', { url: basis + pfad });
      await warte(500);
      await js(`localStorage.setItem('buchhaltung.jahr', '${jahr}')`);
      await cdp('Page.navigate', { url: basis + pfad });
      await warte(1800);
      const hoehe = breite < 600 ? 900 : Math.max(900, await js('document.documentElement.scrollHeight'));
      await cdp('Emulation.setDeviceMetricsOverride', { width: breite, height: hoehe, deviceScaleFactor: 1, mobile: breite < 600 });
      await warte(300);
      const bild = await cdp('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(ausgabe, `${name}-${breite}.png`), Buffer.from(bild.result.data, 'base64'));
      console.log(`${name}-${breite}.png (${hoehe} px)`);
    }
  }
} finally {
  ws?.close();
  const beendet = new Promise((r) => prozess.once('exit', r));
  prozess.kill();
  await Promise.race([beendet, warte(5000)]);
  // Das Browserprofil belegt je Lauf rund 90 MB; Kindprozesse halten es nach dem Beenden noch kurz offen.
  try {
    rmSync(profil, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  } catch (fehler) {
    console.warn(`Browserprofil ${profil} nicht entfernt: ${fehler.message}`);
  }
}
