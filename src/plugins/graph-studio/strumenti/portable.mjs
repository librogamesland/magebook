// 10 · Come ottenere la prova in un unico file HTML
// Eseguire con Node dalla radice di Magebook, dopo aver aggiunto il plugin e copiato qui
// demo.magebook. Queste trasformazioni sono limitate alla compilazione portatile.
import { build } from 'vite'
import { readFileSync as read, writeFileSync as write } from 'node:fs'
import { resolve } from 'node:path'
const out = resolve('.graph-portable-temp')
// Vite costruisce l’applicazione in memoria. transform riceve il testo di ciascun modulo prima
// della compilazione. Le sostituzioni riguardano il codice passato a Vite e lasciano invariati i
// file di Magebook.
const result = await build({
  plugins: [
    {
      name: 'review-profile',
      enforce: 'pre',
      transform(code, id) {
        // Nel modulo virtuale dei plugin conserviamo l’importazione di Graph Studio. Ci aspettiamo una
        // sola voce per evitare di produrre una prova priva della scheda o con registrazioni doppie.
        if (id === 'mage-plugins') {
          const imports = code.split('\n').filter((l) => l.includes('/graph-studio/src/main.js'))
          if (imports.length !== 1) throw Error('Registrazione del grafo assente o duplicata')
          return imports.join('\n')
        }
        // Sostituiamo il libro iniziale con «L’ultimo battello». Una sessione già salvata può riaprire
        // il proprio libro. JSON.stringify preserva virgolette e a capo dell’esempio.
        if (id.endsWith('/src/javascript/database.ts')) {
          const data = read('demo.magebook', 'utf8')
          return code.replace("get(_)('books.local')", () => JSON.stringify(data))
        }
        // La prova aperta tramite file locale non deve tentare di registrare il service worker del
        // sito.
        if (id.endsWith('/src/main.ts'))
          return code.replace("if ('serviceWorker' in navigator && !isVSCode)", 'if (false)')
      },
    },
  ],
  // write:false tiene il risultato in memoria. inlineDynamicImports chiede a Rollup di riunire i
  // moduli caricati su richiesta nel medesimo script.
  build: {
    outDir: out,
    write: false,
    assetsInlineLimit: 10000000,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
})
// Estraiamo il CSS e controlliamo che ci sia un solo blocco JavaScript. Le verifiche successive
// fermano la produzione se il profilo dei plugin è inatteso.
const parts = result.output
const css = parts
  .filter((p) => p.fileName.endsWith('.css'))
  .map((p) => p.source)
  .join('\n')
const chunks = parts.filter((p) => p.type === 'chunk')
if (chunks.length !== 1 || !css)
  throw Error('Attesi un solo modulo compilato e il foglio di stile incorporato')
const js = chunks[0].code
if (js.includes('templateplugin.tabs.1') || !js.includes('graphStudio.tab'))
  throw Error('Profilo dei plugin inatteso')
// La sequenza di chiusura di uno script contenuta in una stringa potrebbe terminare in anticipo il
// blocco HTML. La proteggiamo prima di incorporare JavaScript e motore del grafo.
const safe = (s) => s.replace(/<\/script/gi, '<\\/script')
const title = 'Magebook 1.2.19 · Graph Studio 0.2.1 · Prova locale'
// Il documento finale include l’avviso di licenza, il CSS, il motore grafico e l’applicazione. Il
// nome di uscita è quello ufficiale della prova 0.2.1. Usare una directory di compilazione
// separata per conservare una prova precedente.
const html =
  '<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' +
  title +
  '</title><!--\n' +
  read('LICENSE', 'utf8') +
  '\n--><style>' +
  css +
  '</style></head><body><noscript>Attiva JavaScript per aprire il libro.</noscript><script>' +
  safe(read('src/public/viz/viz-standalone.js', 'utf8')) +
  '</script><script type="module">' +
  safe(js) +
  '</script></body></html>'
write('Magebook_Graph_Studio_0_2_1_Prova.html', html)
console.log('Dimensione HTML in byte', Buffer.byteLength(html))
