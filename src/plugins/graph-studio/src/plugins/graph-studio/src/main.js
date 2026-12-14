// 01 · Come compare la scheda Grafo
// Quando Vite include questo plugin, Magebook carica il modulo una volta. Le righe eseguite qui
// registrano la scheda. Il libro verrà letto solo al clic su «Apri il grafo».
// Segui il percorso in Widget.svelte, poi in mount.js e host.js.
import { addMessages } from 'svelte-i18n'
import { pluginPanel } from '../../../javascript/plugin-interface'
import widget from './Widget.svelte'

// La chiave di traduzione rimane graphStudio.tab. Soltanto il testo mostrato dipende dalla lingua.
// Le frasi interne del grafo sono scritte in italiano nei componenti.
addMessages('it', { graphStudio: { tab: 'Grafo' } })
addMessages('en', { graphStudio: { tab: 'Graph' } })
// extend aggiunge la scheda al pannello esistente. L’id deve coincidere con il valore controllato
// in Widget.svelte. L’icona SVG disegna tre riquadri collegati.
pluginPanel.extend({
  tabs: [
    {
      id: 'graphStudio',
      label: 'graphStudio.tab',
      icon: '<svg width="30" height="25" style="margin:auto" viewBox="0 0 32 26" fill="none" stroke="#99f6e4" stroke-width="2" aria-hidden="true"><path d="M16 8v5H5v5m11-5h11v5"/><rect x="11" y="1" width="10" height="7" rx="2"/><rect x="1" y="18" width="9" height="7" rx="2"/><rect x="22" y="18" width="9" height="7" rx="2"/></svg>',
    },
  ],
  // La proprietà abbreviata widget passa il componente omonimo. Magebook riceve il componente da
  // mostrare quando la scheda è attiva.
  widget,
})
