// 06 · Che cosa si può dedurre dai collegamenti
// inspect in model.mjs prepara la lista dei nodi e degli archi. Qui classifichiamo le scene,
// individuiamo i percorsi e trasformiamo le proprietà del modulo in testo Magebook. Nessuna
// funzione di questo file scrive sul disco o nell’editor.
/** @typedef {import('./graph').Graph} Graph */
/** @typedef {import('./graph').Scene} Scene */
/** @typedef {import('./graph').Position} Position */

// La mappa conserva il nome del colore. Auto, essendo una stringa vuota, lascia a paint in
// Workspace.svelte la scelta della tinta secondo il ruolo.
/** @type {Record<string, string>} */
export const palette = {
  Auto: '',
  Oceano: '#1c55b0',
  Giada: '#117857',
  Ambra: '#b7500b',
  Viola: '#7951a7',
  Rubino: '#b02d52',
  Ardesia: '#47606a',
}
// I nomi a sinistra devono coincidere con i valori di kind assegnati da classify. Cambiare un
// codice esadecimale qui cambia la tinta del ruolo e della sua legenda.
export const roleColors = {
  Inizio: '#1c55b0',
  Bivio: '#6f45a5',
  Confluenza: '#08757e',
  Passaggio: '#466278',
  Sezione: '#75593e',
  Finale: '#138258',
  Morte: '#ae3145',
  Aperto: '#af570a',
  Errore: '#ba1743',
}
// reach restituisce l’insieme degli uid raggiungibili, punti di partenza inclusi. reverse = true
// risale gli ingressi. Partendo dal §4 del racconto di prova, la risalita incontra prima il §2,
// poi il §1.
/**
 * @param {Graph} g
 * @param {number[]} starts
 */
export function reach(g, starts, reverse = false) {
  // found registra i nodi già scoperti. pending conserva quelli ancora da esaminare. Una lista
  // esplicita evita di accumulare chiamate ricorsive su un libro molto lungo.
  const found = new Set(starts),
    pending = Array.from(found)
  while (pending.length) {
    const id = pending.pop()
    if (id === undefined) break
    const n = g.byId.get(id)
    if (!n) continue
    // Gli ingressi contengono già un uid in from. Per le uscite bisogna cercare la chiave testuale
    // in byKey e leggere l’uid della destinazione. Se manca, il controllo seguente la salta.
    for (const k of reverse ? n.incoming.map((x) => x.from) : n.links.map((x) => g.byKey.get(x.key)?.uid))
      if (k !== undefined && !found.has(k)) {
        // Segniamo il nodo appena lo aggiungiamo alla lista. In un ciclo §2 → §3 → §2, il secondo
        // incontro con §2 non aggiunge altro lavoro.
        pending.push(k)
        found.add(k)
      }
  }
  return found
}
// classify completa gli oggetti creati da inspect. Un paragrafo può avere ingressi e tuttavia
// restare isolato dall’inizio. Per scoprirlo servono i percorsi, oltre al conteggio delle frecce.
/** @param {Graph} g */
export function classify(g) {
  // byId permette la ricerca tramite uid. Per scegliere la partenza proviamo in ordine §1, il
  // primo numero canonico e il primo nodo presente. Un libro vuoto non ha una partenza.
  g.start = g.byKey.get('1')?.uid ?? g.list.find((n) => /^[1-9]\d*$/.test(n.key))?.uid ?? g.list[0]?.uid
  // Scendendo dall’inizio otteniamo yes. Risalendo contemporaneamente da tutti i finali e le morti
  // otteniamo canEnd. Due visite bastano per rispondere alle due domande per ogni nodo.
  const ends = g.list.filter((n) => n.flags.includes('final') || n.flags.includes('death')).map((n) => n.uid)
  const yes = reach(g, g.start ? [g.start] : []),
    canEnd = reach(g, ends, true)
  const bad = new Set(g.errors.map((x) => x[0]))
  for (const n of g.list) {
    // fromStart e canEnd sono indipendenti. Una scena può essere raggiungibile e condurre solo a
    // un ciclo. Un finale isolato può essere già un esito pur restando fuori dal percorso
    // iniziale.
    n.fromStart = yes.has(n.uid)
    n.canEnd = canEnd.has(n.uid)
    // I Set eliminano le ripetizioni. Con due azioni dallo stesso §2 al §4, il §4 ha due ingressi
    // e un solo predecessore distinto.
    n.parents = new Set(n.incoming.map((i) => i.from)).size
    n.children = new Set(n.links.map((i) => i.key)).size
    // Il primo criterio soddisfatto vince. Un nodo con errori è evidenziato anche se marcato
    // finale. Il bivio dipende dal numero di scelte, la confluenza dal numero di provenienze
    // distinte.
    n.kind = bad.has(n.uid)
      ? 'Errore'
      : n.flags.includes('death')
        ? 'Morte'
        : n.flags.includes('final')
          ? 'Finale'
          : n.uid === g.start
            ? 'Inizio'
            : !/^[1-9]\d*$/.test(n.key)
              ? 'Sezione'
              : !n.links.length
                ? 'Aperto'
                : n.links.length > 1
                  ? 'Bivio'
                  : n.parents > 1
                    ? 'Confluenza'
                    : 'Passaggio'
    // inspect ha già segnalato i numeri senza ingressi. Qui segnaliamo quelli con ingressi da un
    // ramo isolato e i rami percorribili che non raggiungono alcun esito marcato.
    if (!n.fromStart && n.incoming.length && /^[1-9]\d*$/.test(n.key))
      g.warnings.push([n.uid, '§' + n.key + ' · Irraggiungibile dalla partenza, pur avendo ingressi'])
    if (n.fromStart && !n.canEnd && n.links.length && /^[1-9]\d*$/.test(n.key))
      g.warnings.push([n.uid, '§' + n.key + ' · Nessun percorso verso un finale marcato'])
    // In [2](#3) il lettore vede 2 ma arriva al §3. Un numero digitato come etichetta potrebbe
    // avere un altro significato. Lo segnaliamo senza riscriverlo.
    for (const t of n.links) {
      if (t.long && /^\d+$/.test(t.label) && t.label !== t.key)
        g.warnings.push([n.uid, '§' + n.key + ' · Testo numerico ' + t.label + ' diretto a §' + t.key])
    }
    // Prepariamo una vista semplificata per riepilogo, conteggi e prova. Si saltano righe con
    // indicatori di gruppo o flag e si mantiene la parte leggibile dei rinvii. Il corpo originale
    // rimane in n.body.
    const prose = withoutNotes(n.body)
      .split('\n')
      .filter((l) => !l.includes('[group]:') && !l.includes('flag-'))
      .join('\n')
      .replace(/\[([^\[\]]*)\]\(#[^)]+\)/g, '$1')
      .replace(/\[(\d+)\]/g, '$1')
      .replace(/\*+/g, '')
      .trim()
    n.prose = prose
    // La sintesi si ferma a 200 unità UTF-16. La ricerca di parole accetta lettere Unicode, numeri
    // e apostrofi interni. Array.from conta punti di codice. Una lettera e un accento combinato
    // possono valere due. Gli spazi interni che coprono note possono entrare nel totale.
    n.summary = prose.slice(0, 200)
    n.words = prose.match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu)?.length || 0
    n.characters = Array.from(prose).length
  }
  return g
}
// withoutNotes copre le note con spazi e preserva gli a capo. La prima parentesi cattura una
// sequenza di accenti gravi. Il riferimento \1 cerca la stessa sequenza a chiusura.
// Una citazione [2] in nota sparisce dalle scelte, ma la scelta successiva mantiene la sua
// posizione nel sorgente. Per delimitatori complessi controllare il testo originale.
/** @param {string} s */
export function withoutNotes(s) {
  return s.replace(/(\x60+)([\s\S]*?)\1/g, (part) => part.replace(/[^\n]/g, ' '))
}
// groupColor calcola una tonalità ripetibile dal nome del gruppo. Il resto della divisione per 360
// dà l’angolo nella ruota dei colori. Due nomi diversi possono produrre la stessa tinta.
/** @param {string} s */
export function groupColor(s) {
  let hash = 0
  for (const c of s) hash = (31 * hash + c.charCodeAt(0)) | 0
  return 'hsl(' + (Math.abs(hash) % 360) + ' 52% 36%)'
}
// Il carattere con codice 96 è l’accento grave. Il prefisso riconosce le note create dalla scheda.
// groupRE accetta una riga di gruppo autonoma, per esempio [group]:<> ("Porto").
export const notePrefix = String.fromCharCode(96) + 'Nota d’autore · '
const groupRE = /^\s*\[group\]:<> \("([^"\n]*)"\)\s*$/
// readFields copia i valori del nodo n e della sua posizione p nei campi della finestra. Si
// possono cambiare e annullare prima della conferma. notes permette di impedire la modifica
// guidata di più note omonime.
/**
 * @param {Scene} n
 * @param {Position} p
 */
export function readFields(n, p) {
  const lines = n.body.split('\n'),
    notes = lines.filter((x) => x.startsWith(notePrefix) && x.endsWith('\x60'))
  return {
    title: n.title,
    group: n.group,
    ending: n.flags.includes('death') ? 'death' : n.flags.includes('final') ? 'final' : '',
    fixed: n.flags.includes('fixed'),
    // pin mantiene le coordinate sulla mappa. fixed, sopra, protegge il numero durante il
    // rimescolamento. Le due opzioni sono indipendenti.
    pin: !!p.pin,
    paint: p.paint || 'Auto',
    note: notes[0]?.slice(notePrefix.length, -1) || '',
    notes: notes.length,
    tags: n.flags.filter((f) => !['final', 'death', 'fixed'].includes(f)).join(', '),
  }
}
// writeFields restituisce il corpo aggiornato. initial contiene i valori di apertura e v quelli
// richiesti. Il chiamante saveProps si occupa separatamente del titolo e dell’aspetto. toggle
// arriva da model.mjs come parametro.
/**
 * @param {Scene} n
 * @param {ReturnType<typeof readFields>} initial
 * @param {ReturnType<typeof readFields>} v
 * @param {typeof import('./model.mjs').toggle} toggle
 */
export function writeFields(n, initial, v, toggle) {
  let body = n.body
  // line riceve un criterio di ricerca, la nuova riga e il nome da usare in eventuali errori. Con
  // due corrispondenze la sostituzione sarebbe ambigua e viene interrotta.
  /**
   * @param {(text: string) => boolean} test
   * @param {string} next
   * @param {string} desc
   */
  function line(test, next, desc) {
    const parts = body.split('\n'),
      matches = parts.filter(test)
    if (matches.length > 1) throw Error(desc + ' ripetuto. Usa il testo del paragrafo.')
    // flatMap permette di restituire zero righe per eliminare, una riga per sostituire o la riga
    // originale per conservare. Se il campo mancava si inserisce in testa.
    if (matches.length) body = parts.flatMap((x) => (test(x) ? (next ? [next] : []) : [x])).join('\n')
    else if (next) body = next + (body ? '\n' + body : '')
  }
  // Si riscrive il gruppo solo se cambiato. Nomi riservati, virgolette o un formato già presente
  // ma inconsueto potrebbero alterare l’interpretazione del parser.
  if (v.group !== initial.group) {
    if (Object.hasOwn(Object.prototype, v.group.trim()) || v.group.includes('flag-'))
      throw Error('Nome di gruppo riservato. Usane un altro.')
    if (/["\n\r\x60]/.test(v.group)) throw Error('Usa un nome di gruppo senza virgolette o accenti gravi.')
    if (body.split('\n').some((x) => x.includes('[group]:') && !groupRE.test(x)))
      throw Error('Gruppo non standard. Modificalo nel testo.')
    line((x) => groupRE.test(x), v.group.trim() ? '[group]:<> ("' + v.group.trim() + '")' : '', 'Gruppo')
  }
  // Una nota guidata occupa una riga. I delimitatori interni potrebbero chiuderla troppo presto e
  // i marcatori di gruppo o flag potrebbero cambiare l’indice di Magebook.
  if (v.note !== initial.note) {
    if (/!\[(?:\]\[)?flag-|\[group\]:/.test(v.note))
      throw Error('Scrivi la nota senza marcatori di gruppo o contrassegni.')
    if (/[\n\r\x60]/.test(v.note)) throw Error('La nota deve occupare una sola riga senza accenti gravi.')
    line(
      (x) => x.startsWith(notePrefix) && x.endsWith('\x60'),
      v.note.trim() ? notePrefix + v.note.trim() + '\x60' : '',
      'Nota',
    )
  }
  // Confrontiamo i contrassegni personalizzati precedenti con la nuova lista. «luogo, indizio,
  // luogo» diventa un insieme di due nomi. I marcatori di esito e numero fisso hanno campi
  // dedicati.
  if (v.tags !== initial.tags) {
    const old = n.flags.filter((f) => !['final', 'death', 'fixed'].includes(f))
    const tags = [
      ...new Set(
        v.tags
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    ]
    // I nomi pubblici sono limitati alla sintassi ammessa. Il prefisso gbs25- è riservato ai dati
    // di rientro di Gamebook Studio.
    for (const f of tags)
      if (
        Object.hasOwn(Object.prototype, f) ||
        !/^[\p{L}\d_:-]+$/u.test(f) ||
        /^(fixed|final|death)$|^gbs25-/i.test(f)
      )
        throw Error('Contrassegno riservato o non valido. Usa parole senza spazi separate da virgole.')
    // Togliamo solo le righe autonome dei nomi rimossi. Un marcatore scritto nella prosa richiede
    // una decisione dell’autore. I nuovi nomi vengono aggiunti senza ricostruire gli altri.
    for (const f of old)
      if (!tags.includes(f)) {
        if (!body.split('\n').some((s) => s.trim() === '![][flag-' + f + ']'))
          throw Error('Contrassegno integrato. Usa il testo del paragrafo.')
        line((s) => s.trim() === '![][flag-' + f + ']', '', 'Contrassegno')
      }
    for (const f of tags) if (!old.includes(f)) body = '![][flag-' + f + ']' + (body ? '\n' + body : '')
  }
  // Per ciascun marcatore gestito, toggle va chiamato solo se lo stato desiderato è diverso. Se
  // l’autore non ha toccato il campo esito conserviamo la combinazione iniziale.
  for (const f of ['fixed', 'final', 'death']) {
    if (f !== 'fixed' && v.ending === initial.ending) continue
    if (n.flags.includes(f) !== (f === 'fixed' ? v.fixed : v.ending === f)) body = toggle(body, f)
  }
  return body
}
// filterGraph restituisce un sottoinsieme dei nodi per la vista. anchor è l’uid selezionato al
// momento della richiesta. key indica il gruppo o il tipo quando il filtro lo richiede.
/**
 * @param {Graph} graph
 * @param {string} kind
 * @param {string} key
 * @param {number|undefined} anchor
 */
export function filterGraph(graph, kind, key, anchor) {
  const n = anchor === undefined ? undefined : graph.byId.get(anchor)
  // up risale gli ingressi, down segue le uscite. ending conserva l’intersezione tra i nodi
  // raggiungibili dalla partenza e quelli che possono arrivare all’obiettivo. Mostra possibili
  // passaggi, senza enumerare tutte le sequenze.
  const part =
    n && (kind === 'up' || kind === 'down' || kind === 'ending')
      ? reach(graph, [n.uid], kind !== 'down')
      : null
  return graph.list.filter((x) => {
    if (kind === 'group') return x.group === key
    if (kind === 'type') return x.kind === key
    if (kind === 'isolated') return !x.fromStart
    if (kind === 'closed') return !x.canEnd
    if (kind === 'endings') return x.flags.some((f) => ['death', 'final'].includes(f))
    if (kind === 'fixed') return x.flags.includes('fixed')
    if (part && n) return part.has(x.uid) && (kind !== 'ending' || x.fromStart)
    return true
  })
}
