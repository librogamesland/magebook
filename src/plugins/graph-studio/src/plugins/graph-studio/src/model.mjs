// 05 · Come il manoscritto diventa un grafo e torna testo
// Per leggere il libro segui splitBook → inspect → tokens. Per cambiare una scelta cerca
// setChoice. Per inviare la bozza a Magebook segui plan → encode → chunk.
// Qui si trasformano stringhe e dati. La scrittura in CodeMirror avviene in host.js.
import { classify, withoutNotes } from './analysis.mjs'
/** @typedef {import('./graph').Book} Book */
/** @typedef {import('./graph').Draft} Draft */
/** @typedef {import('./graph').Token} Token */
/** @typedef {import('./graph').Scene} Scene */
/** @typedef {import('./graph').Edge} Edge */
/** @typedef {import('./graph').Issue} Issue */
/** @typedef {import('./graph').Change} Change */

// Le due espressioni regolari riconoscono sia ![flag-final] sia ![][flag-final]. La prima
// identifica le righe speciali. La seconda estrae il nome del contrassegno, per esempio final.
const flagLine = /!\[(?:\]\[)?flag-/
const marker = /!\[(?:\]\[)?flag-([^\]]+)\]/g
// Un progetto con i marcatori di rientro di Studio richiede la sola lettura. Il controllo si
// ripete anche sulla bozza ricostruita, perché l’autore può digitare sintassi nel testo libero.
/** @param {string} text */
export const isProtected = (text) => /^(?:\s*studioBridge\s*:)|!\[(?:\]\[)?flag-gbs25-/im.test(text)
// Le chiavi sono stringhe. Per il rimescolamento sono numeriche solo "1", "2", "10" e simili.
// "02", "0" e "Regole" restano distinte. Così una chiave lunga conserva tutte le cifre.
/** @param {string} key */
export const numeric = (key) => /^[1-9]\d*$/.test(key)
// Prima di leggere i contrassegni nascondiamo il contenuto delle note. Le righe di gruppo o di
// marcatura vengono saltate durante la ricerca delle scelte.
/** @param {string} body */
export const flagsOf = (body) => [...withoutNotes(body).matchAll(marker)].map((m) => m[1].trim())
/** @param {string} line */
const special = (line) => flagLine.test(line) || line.includes('[group]:<> ("')

// splitBook riceve il sorgente completo e l’indice già calcolato da Magebook. Restituisce la base
// per i successivi confronti e un nodo per ogni capitolo, comprese le sezioni con nome.
/**
 * @param {string} text
 * @param {import('./graph').Index} index
 * @returns {Book}
 */
export function splitBook(text, index) {
  // lines.textStart indica la riga dell’intestazione. lines.start potrebbe comprendere righe vuote
  // precedenti. lineStarts converte il numero della riga in una posizione nel testo.
  const starts = index.chapters.map((c) => index.lineStarts[c.lines.textStart])
  const nodes = index.chapters.map((c, i) => {
    // raw conserva il blocco originale, dall’intestazione fino a prima della successiva. Per
    // l’ultimo blocco l’operatore ?? usa la lunghezza del testo.
    const start = starts[i],
      raw = text.slice(start, starts[i + 1] ?? text.length)
    // Esempio di blocco «### Lago {#2}\nAcqua.\n\n». header vale «### Lago {#2}», body vale
    // «Acqua.» e tail conserva i due a capo. cut vale -1 quando esiste solo l’intestazione.
    const cut = raw.indexOf('\n')
    const header = cut < 0 ? raw : raw.slice(0, cut)
    const rest = raw.slice(header.length)
    const tail = rest.match(/\n*$/)?.[0] ?? ''
    const body = rest.slice(1, rest.length - tail.length)
    // uid è l’identità interna assegnata all’apertura. key è la chiave del libro. Dopo un
    // rimescolamento la scena Lago può diventare §7 e mantenere il suo uid. Una nuova apertura
    // ricrea gli uid da capo.
    return {
      uid: i + 1,
      key: c.key,
      title: c.title,
      header,
      body,
      tail,
      start,
      raw,
      originalTitle: c.title,
      originalKey: c.key,
      group: c.group,
    }
  })
  // prefix contiene il frontespizio e le proprietà del libro. In assenza di capitoli conserva
  // l’intero sorgente.
  const prefix = text.slice(0, starts[0] ?? text.length)
  return {
    text,
    prefix,
    nodes,
    // Nel formato ospitante disableShortLinks è una stringa. Se vale 'true', il solo [2] non è una
    // scelta e serve la forma estesa, per esempio [Entra](#2).
    short: index.properties.disableShortLinks !== 'true',
    title: index.title,
    author: index.properties.author || '',
    protected: isProtected(text),
  }
}
// chunk ricompone un solo blocco. Se titolo e chiave coincidono con gli originali, riusa
// l’intestazione esatta, spazi compresi. Altrimenti genera la forma con titolo oppure la sola
// chiave.
/** @param {Draft} n */
export function chunk(n) {
  const head =
    n.key === n.originalKey && n.title === n.originalTitle
      ? n.header
      : '### ' + (n.title.trim() ? n.title.trim() + ' {#' + n.key + '}' : n.key)
  return head + (n.body ? '\n' + n.body : '') + n.tail
}
// encode unisce il frontespizio ai nodi nell’ordine della bozza. Aggiunge un separatore quando il
// pezzo precedente finisce senza a capo, per evitare di incollare due intestazioni.
/**
 * @param {Book} base
 * @param {Draft[]} nodes
 */
export function encode(base, nodes) {
  let out = base.prefix
  for (const n of nodes) {
    if (out && !out.endsWith('\n')) out += '\n\n'
    out += chunk(n)
  }
  return out
}
// fresh cerca il primo numero positivo libero. Riserva anche le destinazioni citate nel testo. Se
// esistono §1, §2, §3 e un rinvio rotto a §4, il nuovo nodo indipendente sarà §5. Per riparare §4
// si usa invece missing in Workspace.svelte.
/**
 * @param {Draft[]} nodes
 * @param {number} uid
 * @returns {Draft}
 */
export function fresh(nodes, uid) {
  // Qui tokens usa il suo valore predefinito per i rinvii brevi. La scelta prudenziale può
  // riservare anche un numero tra parentesi quadre in un libro che li disabilita.
  const keys = new Set(nodes.flatMap((n) => [n.key, ...tokens(n.body).map((t) => t.key)]))
  let k = 1
  while (keys.has(String(k))) k++
  return { uid, key: String(k), title: '', body: '', tail: '\n\n', group: '' }
}
// tokens restituisce una voce per ogni singolo rinvio nel corpo del paragrafo.
// Con «[A](#4) [B](#4)» si ottengono due voci, entrambe con key "4". La seconda va da start 8 a
// end 15 escluso. targetAt 13 indica la cifra 4 da sostituire.
// Le posizioni usano unità UTF-16 come slice di JavaScript e CodeMirror. Una singola emoji può
// occupare due unità. Contare i simboli visibili darebbe posizioni errate.
/** @param {string} body */
export function tokens(body, short = true, nativeIndex = false) {
  /** @type {Token[]} */
  const out = []
  let pos = 0
  // Nel grafo nascondiamo le note conservandone l’ingombro. Con nativeIndex attivo replichiamo la
  // lettura del parser di Magebook, che può indicizzare anche i rinvii nelle annotazioni.
  for (const line of (nativeIndex ? body : withoutNotes(body)).split('\n')) {
    if (!special(line)) {
      // collect applica una ricerca alla riga. m[0] è la corrispondenza completa. Nella forma
      // estesa m[1] contiene il testo cliccabile e m[2] la destinazione. Nella forma breve m[1] è
      // già la destinazione.
      /**
       * @param {RegExp} rx
       * @param {boolean} long
       */
      function collect(rx, long) {
        for (const m of line.matchAll(rx)) {
          const value = long ? m[2] : m[1]
          // m.index parte da zero a ogni riga. Sommando pos otteniamo la posizione nel corpo del
          // paragrafo, distinta dalla posizione di quel paragrafo nell’intero libro.
          if (m.index === undefined) throw Error('Posizione del rinvio non disponibile.')
          const key = value.trim(),
            start = pos + m.index
          // Nella forma estesa cerchiamo # dopo l’etichetta, che potrebbe contenerne uno. Il
          // calcolo successivo salta gli spazi iniziali interni alla destinazione senza
          // cancellarli.
          const at = start + (long ? m[0].indexOf('#', m[1].length + 2) + 1 : 1)
          const targetAt = at + value.length - value.trimStart().length
          const around = line.slice(0, m.index).replace(/[*_]+/g, '').trim()
          // raw serve a verificare che la stessa scelta sia ancora al proprio posto. label è il
          // testo modificabile. Per i rinvii brevi hint mostra fino a 90 caratteri precedenti per
          // riconoscere la scelta.
          out.push({
            start,
            end: start + m[0].length,
            targetAt,
            key,
            long,
            raw: body.slice(start, start + m[0].length),
            label: long ? m[1] : '',
            hint: long ? m[1] : around.slice(-90),
          })
        }
      }
      // Prima cerchiamo [testo](#chiave). Poi, se ammesso, cerchiamo [chiave]. La condizione
      // finale (?!\() esclude la parentesi quadra seguita da una tonda aperta.
      collect(/\[([^\[]*)\]\(\s*#([^)]+)\s*\)/g, true)
      if (short) collect(/\[([^\[]*)\](?!\()/g, false)
    }
    // Il +1 restituisce alla riga l’a capo eliminato da split. Alla fine si riordinano insieme le
    // due forme di rinvio secondo la posizione nella pagina.
    pos += line.length + 1
  }
  return out.sort((a, b) => a.start - b.start)
}
// formatChoice genera un nuovo rinvio. Con etichetta vuota produce [4] se ammesso oppure [](#4).
// Quest’ultima forma consente a Magebook di mostrare il nome della destinazione senza congelare
// nel testo un numero che potrebbe cambiare.
/**
 * @param {string} key
 * @param {string} label
 * @param {boolean} short
 */
export function formatChoice(key, label, short) {
  if (!key || /[\r\n()\[\]]/.test(key) || /[\r\n\[\]]/.test(label))
    throw Error('Verifica la destinazione ed evita parentesi quadre o a capo nella scelta.')
  return label || !short ? '[' + label + '](#' + key + ')' : '[' + key + ']'
}
// setChoice lavora sul corpo di un solo paragrafo. Se t manca, aggiunge una scelta. Se key è null,
// elimina il rinvio selezionato. Negli altri casi lo modifica e restituisce il nuovo testo.
/**
 * @param {string} body
 * @param {Token|null} t
 * @param {string|null} key
 * @param {string} label
 */
export function setChoice(body, t, key, label, short = true) {
  // Prima di usare le posizioni memorizzate verifichiamo la porzione originale. Una scelta
  // spostata da una modifica successiva richiede una nuova selezione.
  if (t && body.slice(t.start, t.end) !== t.raw) throw Error('La scelta è cambiata. Selezionala di nuovo.')
  if (key == null && !t) throw Error('Scelta assente.')
  if (t && key === t.key && label === t.label) return body
  const next = key == null ? '' : formatChoice(key, label, short)
  if (!t) return body + (body && !body.endsWith('\n') ? '\n' : '') + next
  // A etichetta invariata cambiamo soltanto la destinazione. Esempio «[Entra]( #4 )» diventa
  // «[Entra]( #12 )», compresi gli spazi voluti dall’autore.
  if (key != null && t.label === label)
    return body.slice(0, t.targetAt) + key + body.slice(t.targetAt + t.key.length)
  // Per riscrivere il rinvio o toglierlo conserviamo intatti il testo prima di start e quello da
  // end in poi. Due scelte con uguale destinazione sono così modificabili separatamente.
  return body.slice(0, t.start) + next + body.slice(t.end)
}
// toggle attiva o disattiva uno dei tre marcatori di sistema. Se manca lo inserisce su una riga
// dedicata. Se esiste elimina solo righe autonome riconoscibili, proteggendo le note.
/**
 * @param {string} body
 * @param {string} flag
 */
export function toggle(body, flag) {
  if (!['final', 'death', 'fixed'].includes(flag)) throw Error('Marcatore sconosciuto.')
  if (!flagsOf(body).includes(flag)) return '![][flag-' + flag + ']' + (body ? '\n' + body : '')
  const parts = body.split('\n')
  const visible = withoutNotes(body).split('\n')
  const keep = parts.filter(
    (s, i) => visible[i] !== s || !['![][flag-' + flag + ']', '![flag-' + flag + ']'].includes(s.trim()),
  )
  // Se il marcatore è mescolato alla prosa, lascia all’autore il compito di modificarlo nel campo
  // di testo. L’eccezione evita di consegnare una cancellazione parziale.
  if (keep.length === parts.length || flagsOf(keep.join('\n')).includes(flag))
    throw Error('Marcatore integrato nel testo. Modificalo nel campo del paragrafo.')
  return keep.join('\n')
}
// inspect ricostruisce l’indice usato dalla mappa a ogni variazione della bozza. errors impedisce
// di applicare il testo, warnings contiene situazioni da valutare. Ogni voce abbina uid e
// messaggio per poter tornare al nodo.
/**
 * @param {Draft[]} nodes
 * @param {boolean} short
 */
export function inspect(nodes, short) {
  /** @type {Map<string, Scene>} */
  const byKey = new Map()
  /** @type {Issue[]} */
  const errors = []
  /** @type {Issue[]} */
  const warnings = []
  /** @type {Map<string, Edge>} */
  const edges = new Map()
  // Primo passaggio. Per ciascun nodo estraiamo i dati dal corpo aggiornato. Riempiamo byKey prima
  // di risolvere i rinvii, perché una destinazione può comparire più avanti nel libro.
  const list = nodes.map((n) => {
    const f = flagsOf(n.body)
    const links = tokens(n.body, short)
    // Una nota tra accenti gravi può contenere [4]. Il confronto fra le due letture segnala la
    // differenza di conteggio. \x60 è il carattere che delimita la nota.
    if (n.body.includes('\x60') && tokens(n.body, short, true).length !== links.length)
      warnings.push([
        n.uid,
        '§' +
          n.key +
          ' · Magebook può contare rinvii nelle note. Il grafo li esclude dal percorso e dal rimescolamento.',
      ])
    // Un delimitatore rimasto dopo la mascheratura o una nota interna alla scelta rende incerta la
    // porzione da modificare. Il controllo blocca l’applicazione.
    if (withoutNotes(n.body).includes('\x60'))
      errors.push([n.uid, '§' + n.key + ' · Controlla la chiusura delle annotazioni'])
    if (links.some((t) => t.raw.includes('\x60')))
      errors.push([n.uid, '§' + n.key + ' · Nota interna a un rinvio da verificare'])
    if (n.body.split('\n').some((l) => l.includes('\x60') && special(l)))
      warnings.push([n.uid, '§' + n.key + ' · Verifica il marcatore nella riga di una nota'])
    // L’ultima riga di gruppo riconosciuta determina il gruppo visibile. ?. evita un errore se il
    // gruppo manca. La stringa vuota rappresenta un nodo senza gruppo.
    const group =
      withoutNotes(n.body)
        .split('\n')
        .filter((l) => l.includes('[group]:<> ("'))
        .at(-1)
        ?.match(/\[group\]:<> \("(.*)"\)/)?.[1] || ''
    // ...n copia i campi della bozza su un nuovo oggetto. incoming si riempirà nel secondo
    // passaggio. classify calcola una volta sola ruolo, raggiungibilità e riepilogo.
    /** @type {Scene} */
    const item = {
      ...n,
      group,
      flags: f,
      links,
      incoming: [],
      fromStart: false,
      canEnd: false,
      parents: 0,
      children: 0,
      kind: 'Passaggio',
      prose: '',
      summary: '',
      words: 0,
      characters: 0,
    }
    // Due capitoli con la stessa chiave rendono ambigua una destinazione. Anche una nuova
    // intestazione incollata nel corpo può cambiare il numero di nodi che Magebook vedrà.
    if (!n.key || byKey.has(n.key)) errors.push([n.uid, 'Identificatore assente o duplicato · §' + n.key])
    if (/[\r\n]|\{#/.test(n.title) || /^\s*### /m.test(n.body))
      errors.push([n.uid, '§' + n.key + ' · Intestazione inattesa. Crea un nodo separato.'])
    // Un finale con uscite può essere intenzionale. Qui viene segnalato all’autore per la
    // revisione.
    if (f.includes('final') && f.includes('death'))
      warnings.push([n.uid, '§' + n.key + ' · Due tipi di finale'])
    if (f.some((v) => v === 'death' || v === 'final') && links.length)
      warnings.push([n.uid, '§' + n.key + ' · Finale con uscite'])
    if (!links.length && !f.some((v) => v === 'death' || v === 'final') && numeric(n.key))
      warnings.push([n.uid, '§' + n.key + ' · Senza uscite né finale'])
    byKey.set(n.key, item)
    return item
  })
  // Secondo passaggio. Per ogni scelta da a verso b registriamo anche l’ingresso su b. Una
  // destinazione mancante conta come scelta, ma non può generare una freccia.
  let choices = 0
  for (const a of list)
    for (const [i, t] of a.links.entries()) {
      choices++
      // Se due intervalli di testo si sovrappongono, modificarne uno potrebbe alterare l’altro. La
      // stessa prudenza vale per parentesi quadre interne alla sintassi.
      if ((i && a.links[i - 1].end > t.start) || /[\[\]]/.test(t.label) || /[\[\]]/.test(t.key))
        errors.push([a.uid, '§' + a.key + ' · Rinvio ambiguo nel testo'])
      const b = byKey.get(t.key)
      if (!b) {
        errors.push([a.uid, '§' + a.key + ' → §' + t.key + ' · Destinazione mancante'])
        continue
      }
      // L’id dell’arco è la coppia ordinata degli uid. Nel racconto di prova due azioni portano
      // dalla biglietteria alla lettera. Si disegna una freccia con ×2 e si registrano due
      // ingressi.
      const id = a.uid + '-' + b.uid
      const edge = edges.get(id)
      if (edge) edge.links.push(t)
      else edges.set(id, { id, a: a.uid, b: b.uid, links: [t] })
      b.incoming.push({ from: a.uid, key: a.key, t })
    }
  // Un nodo senza ingressi si individua subito. Per scoprire un ciclo scollegato dall’inizio serve
  // la visita del grafo eseguita da classify in analysis.mjs.
  for (const n of list)
    if (!n.incoming.length && n.key !== '1' && numeric(n.key))
      warnings.push([n.uid, '§' + n.key + ' · Senza ingressi'])
  return classify({
    list,
    byKey,
    byId: new Map(list.map((n) => [n.uid, n])),
    errors,
    warnings,
    edges: [...edges.values()],
    choices,
  })
}
// shuffle riassegna i numeri e aggiorna le destinazioni. Restituisce una bozza nuova. La funzione
// random può essere fornita dal test per ottenere sempre la stessa sequenza.
/**
 * @param {Draft[]} nodes
 * @param {boolean} short
 */
export function shuffle(nodes, short, random = Math.random) {
  const info = inspect(nodes, short)
  if (info.errors.length) throw Error(info.errors[0][1])
  // slots elenca i posti che possono cambiare occupante. Il §1, i numeri bloccati, le sezioni con
  // nome e le chiavi non canoniche rimangono al loro posto.
  const slots = info.list.filter((n) => numeric(n.key) && n.key !== '1' && !n.flags.includes('fixed'))
  if (slots.length < 2) throw Error('Servono almeno due paragrafi mobili oltre al §1.')
  // pool è una copia degli occupanti. L’algoritmo Fisher–Yates sceglie, dalla fine verso l’inizio,
  // un elemento fra le posizioni da 0 a i incluse e lo scambia con quello in i.
  const pool = slots.slice()
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  // Se il caso ha lasciato ogni elemento al suo posto, ruotiamo la lista di uno. La permutazione
  // finale quindi esclude l’identità.
  if (pool.every((n, i) => n === slots[i])) pool.push(...pool.splice(0, 1))
  // map associa vecchia chiave e nuova chiave. Se Lago passa da §2 a §7, ogni scelta verso "2"
  // dovrà ora puntare a "7". src ritrova il contenuto iniziale tramite l’uid.
  const map = new Map(pool.map((n, i) => [n.key, slots[i].key]))
  const src = new Map(nodes.map((n) => [n.uid, n]))
  let i = 0
  return nodes.map((n) => {
    // Anche un paragrafo fisso può rinviare a una scena che si sposta. Per questo la riscrittura
    // dei collegamenti riguarda tutti i nodi.
    const old = map.has(n.key) ? src.get(pool[i++].uid) : n
    if (!old) throw Error('Nodo assente durante il rimescolamento.')
    let body = old.body
    // Procediamo dall’ultimo rinvio al primo. Sostituire 9 con 104 allunga la riga di due
    // posizioni. Le scelte più a sinistra conservano ancora le vecchie coordinate. Vale anche per
    // i rimandi a se stessi.
    for (const t of tokens(body, short).reverse())
      if (map.has(t.key)) {
        body = body.slice(0, t.targetAt) + map.get(t.key) + body.slice(t.targetAt + t.key.length)
      }
    // uid, titolo e testo seguono la scena. La chiave e gli a capo finali provengono dalla
    // posizione che la scena occupa ora.
    return { ...old, key: n.key, body, tail: n.tail }
  })
}
// differences alimenta il confronto visivo. Per ogni uid prima e dopo significano modifica, solo
// prima significa eliminazione, solo dopo significa creazione.
/**
 * @param {Book} base
 * @param {Draft[]} nodes
 */
export function differences(base, nodes) {
  const now = new Map(nodes.map((n) => [n.uid, n]))
  /** @type {{ before?: Draft, after?: Draft }[]} */
  const delta = []
  for (const n of base.nodes) {
    const v = now.get(n.uid)
    if (!v || chunk(v) !== n.raw) delta.push({ before: n, after: v })
    // Rimuovendo dalla mappa temporanea gli uid già esaminati, al termine rimangono esattamente i
    // nodi nuovi.
    now.delete(n.uid)
  }
  for (const v of now.values()) delta.push({ after: v })
  return delta
}
// plan prepara ciò che CodeMirror dovrà applicare. Restituisce il testo completo atteso e un
// elenco di modifiche. Tutte le posizioni from e to fanno riferimento al documento iniziale.
/**
 * @param {Book} base
 * @param {Draft[]} nodes
 * @param {typeof import('../../../javascript/book-utils').indexBook} indexBook
 */
export function plan(base, nodes, indexBook) {
  // Prima controlliamo sia il progetto di partenza sia la bozza. Un libro vuoto appena aperto può
  // restare vuoto, mentre cancellare l’ultimo contenuto richiede un intervento dell’autore.
  if (base.protected) throw Error('Il progetto contiene metadati protetti di Studio.')
  const info = inspect(nodes, base.short)
  if (info.errors.length) throw Error(info.errors[0][1])
  const text = encode(base, nodes)
  if (!text.trim() && base.text !== text)
    throw Error('Il manoscritto è vuoto. Conserva almeno un titolo o un nodo.')
  if (isProtected(text)) throw Error('Sono presenti marcatori riservati a Gamebook Studio.')
  // Chiediamo al parser nativo di reinterpretare il risultato. Una differenza in numero di
  // capitoli, chiave, titolo o destinazioni impedisce la scrittura.
  const result = indexBook(text)
  if (result.chapters.length !== nodes.length) throw Error('Il numero di nodi riletto da Magebook è diverso.')
  const parsed = splitBook(text, result)
  // L’indice di Magebook raccoglie destinazioni distinte. Il Set permette il confronto anche se
  // due scelte vanno allo stesso paragrafo. Qui si usa la lettura nativa, incluse le eventuali
  // citazioni nelle note.
  for (const [i, n] of info.list.entries()) {
    const c = result.chapters[i],
      targets = new Set(tokens(n.body, base.short, true).map((l) => l.key))
    if (
      c.key !== n.key ||
      c.title !== n.title.trim() ||
      c.links.length !== targets.size ||
      c.links.some((k) => !targets.has(k))
    )
      throw Error('§' + n.key + ' · Magebook interpreta diversamente titolo, chiave o scelte.')
  }
  // a indica da dove resta da confrontare il testo originale, b la posizione equivalente nel testo
  // nuovo. Dopo un inserimento i due valori possono essere diversi.
  /** @type {Change[]} */
  const changes = []
  let a = 0,
    b = 0
  // gap confronta i tratti tra due blocchi rimasti identici. Se il vecchio intervallo è vuoto si
  // tratta di un inserimento. Se insert è vuoto è una cancellazione. to è escluso.
  /**
   * @param {number} endA
   * @param {number} endB
   */
  function gap(endA, endB) {
    const insert = text.slice(b, endB)
    if (base.text.slice(a, endA) !== insert) changes.push({ from: a, to: endA, insert })
  }
  // Un blocco identico e ancora in ordine fa da punto di riferimento. Prima si risolve il tratto
  // precedente, poi si saltano i due blocchi uguali. Con n.start >= a si evita di tornare indietro
  // dopo un riordino.
  for (const [i, n] of nodes.entries()) {
    const p = parsed.nodes[i]
    if (n.raw === p.raw && n.start !== undefined && n.start >= a) {
      gap(n.start, p.start)
      a = n.start + n.raw.length
      b = p.start + p.raw.length
    }
  }
  // L’ultimo tratto non ha un blocco successivo a delimitare la fine. Va confrontato
  // esplicitamente, anche se è cambiato tutto il libro.
  gap(base.text.length, text.length)
  return { text, changes }
}
