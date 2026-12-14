// 07 · Come una scena trova posto sulla mappa
// Le coordinate appartengono al piano del grafo. Zoom e scorrimento cambiano il modo di guardarlo.
// Le coordinate memorizzate rimangono nello stesso sistema di riferimento.
import { palette } from './analysis.mjs'
/** @typedef {import('./graph').Graph} Graph */
/** @typedef {import('./graph').Scene} Scene */
/** @typedef {import('./graph').Draft} Draft */
/** @typedef {import('./graph').Book} Book */
/** @typedef {import('./graph').Point} Point */
/** @typedef {import('./graph').Positions} Positions */
/** @typedef {import('./graph').SavedPoint} SavedPoint */
/** @typedef {import('./graph').Stroke} Stroke */

// Un colore locale sconosciuto ripiega su Auto. W e H sono larghezza e altezza della scheda prima
// dello zoom. Anche aggancio delle frecce e risposta ai trascinamenti usano queste misure.
/** @param {string|undefined} s */
const authorizedPaint = (s) => (s && Object.hasOwn(palette, s) ? s : 'Auto')
export const W = 208,
  H = 104
// arrange dispone i nodi per livelli. Ogni riga raccoglie nodi scoperti alla stessa distanza dalla
// radice. Il risultato pos associa a ogni uid l’angolo superiore sinistro della scheda.
/** @param {Graph} graph */
export function arrange(graph) {
  const seen = new Set()
  /** @type {Scene[][]} */
  const rows = []
  /** @type {Scene[][]} */
  const bands = []
  // visit inserisce la prima volta soltanto. Serve sia per evitare duplicati nei bivi che
  // convergono sia per fermare i percorsi circolari.
  /**
   * @param {Scene|undefined} n
   * @param {number} k
   */
  function visit(n, k) {
    if (!n || seen.has(n.uid)) return
    seen.add(n.uid)
    if (!rows[k]) rows[k] = []
    rows[k].push(n)
  }
  // Partiamo da §1 oppure dalla prima scheda. Questa scelta riguarda il disegno. La partenza
  // narrativa calcolata in classify, se manca §1, cerca prima un numero valido.
  visit(graph.byKey.get('1') || graph.list[0], 0)
  // Visitando una riga, le uscite alimentano quella seguente. Il limite rows.length cresce durante
  // la visita. I nodi rimasti fuori vengono aggiunti dopo, uno per riga.
  for (let i = 0; i < rows.length; i++)
    for (const n of rows[i]) for (const t of n.links) visit(graph.byKey.get(t.key), i + 1)
  for (const n of graph.list) if (!seen.has(n.uid)) visit(n, rows.length)
  // Se un nodo non ha alcun collegamento, lo raduniamo con gli altri nodi isolati. Le fasce
  // ordinarie contengono fino a nove schede, le isolate fino a sei.
  const detached = rows.filter(
    (row) => row.length === 1 && row[0].incoming.length === 0 && row[0].links.length === 0,
  )
  const exclude = new Set(detached)
  for (const row of rows)
    if (!exclude.has(row)) for (let i = 0; i < row.length; i += 9) bands.push(row.slice(i, i + 9))
  const extra = detached.flat()
  for (let i = 0; i < extra.length; i += 6) bands.push(extra.slice(i, i + 6))
  // Per due nodi in una fascia, j vale 0 e 1. Sottraendo 0,5 e moltiplicando per 272 otteniamo x =
  // −136 e +136. Ogni fascia scende di 179 unità.
  /** @type {Positions} */
  const pos = {}
  bands.forEach((row, i) =>
    row.forEach((n, j) => {
      pos[n.uid] = { x: Math.round((j - (row.length - 1) / 2) * 272), y: i * 179 }
    }),
  )
  return pos
}
// line restituisce la stringa d di un percorso SVG. M sposta la punta iniziale, C descrive una
// curva cubica tramite due punti di controllo e un arrivo, L traccia un segmento. La punta della
// freccia è inserita dal componente Svelte.
/**
 * @param {Point} a
 * @param {Point} b
 */
export function line(a, b) {
  // Si esce dal centro del bordo inferiore di a e si entra al centro del bordo superiore di b.
  // Queste coordinate sono le destinazioni geometriche, prima della trasformazione di zoom.
  const x = a.x + W / 2,
    y = a.y + H,
    tx = b.x + W / 2,
    ty = b.y
  // Primo caso, rimando a se stessi. a e b sono lo stesso oggetto posizione. Una curva sporgente a
  // destra rende visibile il giro di ritorno.
  if (a === b)
    return (
      'M' +
      x +
      ' ' +
      y +
      ' C' +
      (x + 210) +
      ' ' +
      (y + 70) +
      ' ' +
      (tx + 210) +
      ' ' +
      (ty - 65) +
      ' ' +
      tx +
      ' ' +
      ty
    )
  // Secondo caso, la destinazione è sopra oppure all’altezza dell’uscita. Il tratto verticale
  // passa di lato, a 34 unità oltre il bordo della sorgente. Due curve lo raccordano ai nodi.
  if (ty <= y) {
    const dx = x + (tx >= x ? 1 : -1) * (W / 2 + 34)
    return (
      'M' +
      x +
      ' ' +
      y +
      ' C' +
      x +
      ' ' +
      (y + 55) +
      ' ' +
      dx +
      ' ' +
      (y + 55) +
      ' ' +
      dx +
      ' ' +
      (y + 12) +
      ' L' +
      dx +
      ' ' +
      (ty - 13) +
      ' C' +
      dx +
      ' ' +
      (ty - 56) +
      ' ' +
      tx +
      ' ' +
      (ty - 56) +
      ' ' +
      tx +
      ' ' +
      ty
    )
  }
  // Terzo caso, collegamento discendente. I due punti di controllo hanno la stessa altezza
  // intermedia per ottenere una curva morbida.
  const mid = (y + ty) / 2
  return 'M' + x + ' ' + y + ' C' + x + ' ' + mid + ' ' + tx + ' ' + mid + ' ' + tx + ' ' + ty
}
// points prepara le coppie da salvare. Nella bozza la scena porta lo stesso uid dopo uno scambio
// di numeri. Alla riapertura l’uid potrà essere diverso. Per questo nel file si scrivono le chiavi
// correnti del libro.
/**
 * @param {Draft[]} nodes
 * @param {Positions} pos
 */
function points(nodes, pos) {
  const keys = new Map(nodes.map((n) => [n.uid, n.key]))
  return nodes
    .filter((n) => pos[n.uid])
    .map((n) => {
      // Separiamo gli stili in uscita dalle altre proprietà del punto. Object.entries produce
      // chiavi di tipo stringa. +uid le riconverte nel numero interno usato dalla Map. Le
      // destinazioni ormai assenti vengono saltate.
      const { arrows = {}, ...rest } = pos[n.uid]
      const lines = Object.entries(arrows).flatMap(([uid, a]) =>
        keys.has(+uid) ? [[keys.get(+uid), a]] : [],
      )
      return [n.key, lines.length ? { ...rest, lines } : rest]
    })
}
// restorePoint fa il percorso inverso. Ricostruisce gli stili per uid a partire dalla chiave di
// destinazione. In modalità rigorosa, usata per l’importazione, una riga di arco non valida
// interrompe la lettura.
/**
 * @param {Graph} g
 * @param {SavedPoint} p
 */
function restorePoint(g, p, strict = false) {
  /** @type {Record<number, Stroke>} */
  const arrows = {}
  if (p.lines !== undefined) {
    if (!Array.isArray(p.lines)) throw Error('Elenco di archi non valido.')
    for (const [key, line] of p.lines) {
      const n = g.byKey.get(key)
      // Si controllano destinazione, tinta ammessa e valore booleano del tratteggio. Il ripristino
      // locale può saltare una singola voce non valida.
      if (!n || !line || !Object.hasOwn(palette, line.paint) || typeof line.dash !== 'boolean') {
        if (strict) throw Error('Stile di un arco non valido.')
        continue
      }
      arrows[n.uid] = { paint: line.paint, dash: line.dash }
    }
  }
  return { x: p.x, y: p.y, paint: authorizedPaint(p.paint), pin: p.pin === true, arrows }
}
// La chiave v2 contiene l’id della sessione racchiuso in una lista, come sulla 0.2.0.
// Due sessioni con lo stesso titolo e autore mantengono mappe separate.
/** @param {string|null} id */
export function coordinates(id) {
  const key = 'magebook.graph.v2.' + JSON.stringify([id])
  return {
    // Prima prepariamo una disposizione completa. Poi sostituiamo soltanto i punti disponibili con
    // coordinate finite e nell’intervallo previsto. Le schede nuove hanno già una posizione.
    /** @param {Graph} graph */
    load(graph) {
      const pos = arrange(graph)
      try {
        /** @type {Map<string, SavedPoint>} */
        const saved = new Map(JSON.parse(localStorage.getItem(key) || '[]'))
        for (const n of graph.list) {
          const p = saved.get(n.key)
          if (p && [p.x, p.y].every((x) => Number.isFinite(x) && Math.abs(x) < 1e7))
            pos[n.uid] = restorePoint(graph, p)
        }
      } catch {
        // Un problema nella memoria locale lascia utilizzabile la disposizione calcolata o
        // parzialmente ripristinata. Il manoscritto rimane intatto.
      }
      return pos
    },
    // Un errore di scrittura viene lasciato risalire al chiamante, che lo segnala all’autore.
    /**
     * @param {Draft[]} nodes
     * @param {Positions} pos
     */
    save(nodes, pos) {
      const pairs = points(nodes, pos)
      localStorage.setItem(key, JSON.stringify(pairs))
    },
  }
}

// exportMap produce il JSON della mappa. Viaggiano titolo, autore, chiavi, coordinate e stili. Per
// il testo e le scelte occorre anche il corrispondente .magebook.
/**
 * @param {Graph} graph
 * @param {Positions} pos
 * @param {Book} meta
 */
export function exportMap(graph, pos, meta) {
  return JSON.stringify(
    { format: 'magebook.graph.2', title: meta.title, author: meta.author, points: points(graph.list, pos) },
    null,
    2,
  )
}
// importMap verifica la compatibilità prima di proporre la nuova disposizione. Due revisioni
// omonime con le stesse chiavi possono superare il controllo. Usare il file della stessa
// revisione.
/**
 * @param {Graph} graph
 * @param {Positions} pos
 * @param {Book} meta
 * @param {string} src
 */
export function importMap(graph, pos, meta, src) {
  const data = JSON.parse(src)
  if (
    data.format !== 'magebook.graph.2' ||
    data.title !== meta.title ||
    data.author !== meta.author ||
    !Array.isArray(data.points) ||
    data.points.length !== graph.list.length
  )
    throw Error('Mappa incompatibile per titolo, autore o numero di nodi.')
  // Una Map contiene una sola voce per chiave. Se due punti hanno la stessa chiave, la sua
  // dimensione sarà inferiore al numero di capitoli.
  /** @type {Map<string, SavedPoint>} */
  const lookup = new Map(data.points)
  if (lookup.size !== graph.byKey.size || lookup.size !== graph.list.length)
    throw Error('Chiavi non univoche.')
  // Si lavora su una copia. Se il quinto punto è invalido, il chiamante non riceve i primi quattro
  // già spostati. L’assegnazione definitiva avviene solo dopo il ritorno della funzione.
  const next = { ...pos }
  for (const n of graph.list) {
    const p = lookup.get(n.key)
    if (
      !p ||
      ![p.x, p.y].every((x) => Number.isFinite(x) && Math.abs(x) < 1e7) ||
      (p.paint && !Object.hasOwn(palette, p.paint))
    )
      throw Error('Coordinate o colore non validi per §' + n.key)
    next[n.uid] = restorePoint(graph, p, true)
  }
  return next
}
// reposition ridispone i nodi mobili attorno a quelli fissati. La preferenza pin riguarda la
// geometria. Il marcatore fixed del libro protegge invece il numero.
/**
 * @param {Graph} graph
 * @param {Positions} pos
 */
export function reposition(graph, pos) {
  const next = { ...pos },
    auto = arrange(graph)
  const occupied = graph.list.filter((n) => pos[n.uid]?.pin).map((n) => pos[n.uid])
  for (const n of graph.list) {
    if (pos[n.uid]?.pin) continue
    // ...auto sovrascrive soltanto x e y, conservando colori e frecce. Se il rettangolo è troppo
    // vicino a uno già occupato, scendiamo di 170 unità finché c’è spazio.
    const c = { ...pos[n.uid], ...auto[n.uid] }
    while (occupied.some((p) => Math.abs(p.x - c.x) < W + 10 && Math.abs(p.y - c.y) < H + 14)) c.y += 170
    next[n.uid] = c
    occupied.push(c)
  }
  return next
}
