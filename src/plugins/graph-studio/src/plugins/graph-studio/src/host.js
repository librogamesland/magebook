// 04 · Il confine fra bozza e manoscritto aperto
// book è il libro che Magebook usa per l’indice. editor è la vista CodeMirror del sorgente. Devono
// descrivere lo stesso testo all’apertura e dopo la scrittura.
// Per un primo giro leggi connect, poi commit e cerca editor.dispatch. È lì che la bozza entra
// nell’editor principale.
import { EditorView } from 'codemirror'
import { get } from 'svelte/store'
import Dexie from 'dexie'
import { isFirebase } from '../../../javascript/database'
import { isVSCode } from '../../../javascript/vscode'
import { urlParams } from '../../../javascript/urls'
import { s } from '../../../javascript/settings'
import { lockStore } from '../../../components/Dialogs.svelte'
import { indexBook } from '../../../javascript/book-utils'
import { isolateHistory } from '../../../javascript/history'
import { plan, splitBook } from './model.mjs'

// Dexie semplifica l’uso di IndexedDB, il database locale del browser. Nella raccolta copies, id
// identifica una sessione e time permette di ordinare le copie per data.
/** @type {Dexie} */
const db = new Dexie('magebook-graph-studio')
db.version(1).stores({ copies: 'id,time' })
// table legge la stessa raccolta dello schema e permette di verificare record e chiave.
/** @type {import('dexie').Table<import('./graph').Backup, string>} */
const copies = db.table('copies')
// connect restituisce le operazioni che Workspace riceverà come bridge. Le funzioni interne
// continuano ad avere accesso al libro e alla fotografia iniziale anche dopo il ritorno di
// connect.
/** @param {import('./graph').Host} host */
export function connect(host) {
  const { book, editor } = host
  const base = splitBook(book.text, book.index)
  // msession identifica la sessione. lock() legge il valore attuale della chiave di blocco.
  // initialLock conserva quello trovato all’apertura, per rilevare il passaggio a un’altra scheda.
  const id = urlParams.get('msession')
  const lock = () => id && localStorage.getItem('mage-lock-' + id)
  const initialLock = lock()
  // Convenzione usata in tutta la finestra. Una stringa vuota permette la modifica. Qualsiasi
  // messaggio spiega il motivo della sola lettura. Il controllo va ripetuto quando si applica.
  const restricted = () => {
    // I marcatori di rientro di Gamebook Studio legano il libro ai dati originali. Modificarli qui
    // rischierebbe di rompere quel collegamento.
    if (base.protected)
      return 'Progetto Gamebook Studio protetto. Puoi esplorare e spostare i nodi. La struttura resta invariata.'
    if (isVSCode || get(isFirebase) || urlParams.get('fsession'))
      return 'Apri una copia locale nel browser per modificare il libro.'
    // La vista a paragrafo singolo non offre il documento completo da confrontare.
    if (String(get(s.singleChapterMode)) === '2')
      return 'Disattiva la modalità a paragrafo singolo per modificare il libro.'
    // Il possesso della sessione deve essere ancora verificabile. Leggiamo sia la chiave del
    // browser sia lo stato di blocco mantenuto da Magebook.
    if (
      !id ||
      !initialLock ||
      lock() !== initialLock ||
      get(lockStore).lock ||
      id !== urlParams.get('msession')
    )
      return 'Sessione non attiva o aperta in un’altra scheda.'
    if (editor.state.readOnly || !editor.state.facet(EditorView.editable)) return 'Editor in sola lettura.'
    // Se un altro intervento ha modificato il testo, le posizioni calcolate sulla prima versione
    // potrebbero puntare ad altre frasi. Si ferma la scrittura per evitare sovrascritture.
    if (book.text !== base.text || editor.state.doc.toString() !== base.text)
      return 'Il manoscritto è cambiato. Scarica la bozza e riapri il grafo.'
    return ''
  }
  // commit riceve tutti i nodi della bozza. In caso di successo restituisce { persisted }. Un
  // errore interrompe il percorso e viene mostrato da apply in Workspace.svelte.
  /** @param {import('./graph').Draft[]} nodes */
  async function commit(nodes) {
    const reason = restricted()
    if (reason || !id) throw Error(reason || 'Sessione assente.')
    // 1 · plan rilegge la bozza con il parser di Magebook. text è il risultato completo previsto.
    // changes è l’elenco delle sostituzioni da inviare a CodeMirror.
    const { changes, text } = plan(base, nodes, indexBook)
    if (!changes.length) throw Error('Nessuna variazione da applicare.')
    // 2 · Stima dello spazio nella memoria locale. Si prova una chiave temporanea con la crescita
    // prevista dopo la conversione in JSON e 2.048 caratteri di margine. Si elimina subito la
    // chiave. È una stima perché lo spazio può cambiare anche dopo il controllo.
    const probe = 'magebook.graph.capacity.' + id + '.' + Math.random().toString(36).slice(2)
    try {
      const size = JSON.stringify(text).length - JSON.stringify(base.text).length
      localStorage.setItem(probe, ' '.repeat(Math.max(0, size) + 2048))
      localStorage.removeItem(probe)
    } catch {
      throw Error(
        'Spazio insufficiente per la sessione. Scarica la bozza prima di chiudere. Il libro resta invariato.',
      )
    }
    // 3 · Copia del testo iniziale. La transazione raggruppa salvataggio e pulizia. Un errore in
    // questa fase impedisce di arrivare alla scrittura nell’editor.
    try {
      await db.transaction('rw', copies, async () => {
        // put sostituisce la copia precedente della stessa sessione. Ordinando dalla più recente e
        // saltando le prime 20, restano le chiavi da eliminare.
        await copies.put({ id, time: Date.now(), text: base.text })
        const old = await copies.orderBy('time').reverse().offset(20).primaryKeys()
        await copies.bulkDelete(old)
      })
    } catch {
      throw Error('Backup locale non riuscito. Libera spazio e riprova. Nessuna modifica applicata.')
    }
    // 4 · Durante l’attesa del database un’altra scheda potrebbe aver preso il controllo. Da qui
    // fino al dispatch evitiamo ulteriori attese.
    const stale = restricted()
    if (stale) throw Error(stale)
    // 5 · state.update prepara la transazione senza applicarla. isolateHistory separa questa
    // azione dalle battute precedenti e successive. Un solo Ctrl+Z può così annullare tutto il
    // trasferimento.
    const transaction = editor.state.update({
      changes,
      annotations: isolateHistory.of('full'),
      userEvent: 'input.graphstudio',
    })
    // Confrontiamo l’anteprima di CodeMirror con il testo atteso prima di toccare il documento.
    if (transaction.newDoc.toString() !== text)
      throw Error('La transazione non corrisponde alla bozza. Operazione interrotta.')
    // 6 · Punto di scrittura effettivo. Dopo dispatch un errore descrive una verifica fallita a
    // scrittura già tentata. Il codice non esegue un ripristino automatico.
    editor.dispatch(transaction)
    if (book.text !== text || editor.state.doc.toString() !== text)
      throw Error(
        'Verifica dopo la scrittura non riuscita. Controlla l’editor e la copia precedente prima di salvare.',
      )
    // 7 · Ultima verifica indipendente. Anche se l’editor mostra il nuovo testo, il browser
    // potrebbe non averlo memorizzato. Se il JSON manca o non è leggibile, persisted resta false.
    // apply tenterà di scaricare una copia di recupero.
    let persisted = false
    try {
      const session = JSON.parse(localStorage.getItem('mage-session-last-data') ?? 'null')
      persisted = session?.id === id && session?.data?.book === text
    } catch {
      // Una sessione illeggibile richiede lo stesso recupero di una sessione assente.
      persisted = false
    }
    return { persisted }
  }
  // readBackup cerca la copia con l’id di questa sessione. Le altre copie conservate restano
  // separate.
  return { base, id, restricted, commit, readBackup: () => (id ? copies.get(id) : Promise.resolve(null)) }
}
