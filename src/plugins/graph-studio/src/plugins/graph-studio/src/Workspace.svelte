<script>
  // 08 · Il grafo interattivo, dalla pressione del mouse alla conferma
  // Se è la prima volta, segui un solo gesto. Cerca nodePress, poi end, property e saveProps. Per
  // arrivare al manoscritto prosegui con update e apply. Per capire una freccia cerca edgeDialog,
  // link e saveLink.
  // Lo script gestisce lo stato della finestra. Dopo il tag di chiusura dello script trovi i
  // controlli visibili, che richiamano queste funzioni. L’aspetto è in screen.css.
  import { palette, roleColors, readFields, writeFields, filterGraph, groupColor } from './analysis.mjs'
  import { importMap, exportMap, reposition, line, coordinates, W, H } from './layout.mjs'
  import { onMount, tick } from 'svelte'
  import {
    tokens,
    inspect,
    chunk,
    fresh,
    encode,
    differences,
    shuffle,
    toggle,
    setChoice,
    numeric,
  } from './model.mjs'
  /** @typedef {import('./graph').Draft} Draft */
  /** @typedef {import('./graph').Scene} Scene */
  /** @typedef {import('./graph').Edge} Edge */
  /** @typedef {import('./graph').Token} Token */
  /** @typedef {import('./graph').Position} Position */
  /** @typedef {import('./graph').Positions} Positions */
  /** @typedef {import('./graph').Point} Point */
  /** @typedef {import('./graph').Choice} Choice */
  /** @typedef {import('./graph').Snapshot} Snapshot */
  /** @typedef {import('./graph').Drag} Drag */
  /** @typedef {import('./graph').Backup} Backup */

  // mount.js passa due proprietà. bridge espone i dati iniziali e l’accesso controllato
  // all’editor. finish chiude il grafo e comunica al pannello se la bozza è stata applicata.
  /** @type {ReturnType<typeof import('./host.js').connect>} */
  export let bridge
  /** @type {(applied: boolean) => void} */
  export let finish
  const { base } = bridge
  const layout = coordinates(bridge.id)
  // base resta il riferimento iniziale. nodes comincia con gli stessi oggetti. Le modifiche
  // sostituiscono la lista e copiano i nodi cambiati per conservare la versione precedente.
  // selected è un uid, anche se sullo schermo si legge una chiave come §2.
  /** @type {Draft[]} */
  let nodes = base.nodes
  /** @type {number|undefined} */
  let selected = (base.nodes.find((n) => n.key === '1') || nodes[0])?.uid
  // counter fornisce un’identità nuova a ogni aggiunta. pos associa a ciascun uid le coordinate e
  // l’aspetto. Non usare il numero del paragrafo come indice di pos, perché può cambiare.
  let counter = nodes.length,
    pos = layout.load(inspect(nodes, base.short))
  // readonly è una stringa. Vuota consente la scrittura, altrimenti spiega il blocco. Il controllo
  // aggiornato avviene anche in host.js al momento della conferma.
  const readonly = bridge.restricted()
  /** @type {HTMLDivElement} */
  let studio
  // I primi cinque nomi riceveranno elementi della pagina tramite bind:this. zoom = 1 significa
  // dimensioni naturali. tx e ty rappresentano lo spostamento della vista in pixel.
  /** @type {HTMLDivElement} */
  let board
  /** @type {HTMLElement} */
  let panel
  /** @type {HTMLElement} */
  let outline
  /** @type {HTMLInputElement} */
  let firstInput
  /** @type {HTMLInputElement} */
  let editTitle
  let zoom = 1
  let tx = 0
  let ty = 0
  // drag descrive il gesto in corso. over indica quale nodo potrebbe ricevere il collegamento.
  // mode sceglie la finestra interna. busy evita altri comandi durante la scrittura. notice è
  // breve, failure rimane visibile nell’operazione che ha incontrato un errore.
  /** @type {Drag|null} */
  let drag = null
  /** @type {number|null|undefined} */
  let over = null
  let notice = ''
  let failure = ''
  let busy = false
  let mode = ''
  /** @type {Backup|null|undefined} */
  let backup = null
  // focusMode limita la vista ai vicini. query è la ricerca testuale. history e future contengono
  // le versioni per Annulla e Ripeti. batch e lastEdit riuniscono più battute consecutive.
  let focusMode = false
  let query = ''
  let searching = false
  /** @type {Snapshot[]} */
  let history = []
  /** @type {Snapshot[]} */
  let future = []
  let batch = ''
  let lastEdit = 0
  // choice conserva l’operazione aperta, dest la chiave di arrivo e label la parte cliccabile
  // della scelta. Il testo effettivo viene prodotto solo alla conferma.
  /** @type {Choice|null} */
  let choice = null
  let dest = ''
  let label = ''
  /** @type {ReturnType<typeof setTimeout>} */
  let timer
  const kinds = { fixed: 'Fisso', final: 'Finale', death: 'Morte' }
  // initialFields conserva il modulo appena aperto. fields raccoglie le modifiche ancora da
  // confermare. edgeKey individua un arco. anchor è il punto di partenza del filtro anche se si
  // seleziona un altro nodo.
  /** @type {ReturnType<typeof readFields>} */
  let initialFields
  /** @type {ReturnType<typeof readFields>} */
  let fields
  let edgeKey = ''
  /** @type {{ n: Scene, x: number, y: number }|null} */
  let hover = null
  /** @type {ReturnType<typeof setTimeout>} */
  let hoverTimer
  let filter = 'all'
  let filterKey = ''
  /** @type {number|undefined} */
  let anchor
  // route conserva la sequenza della prova, comprese le ripetizioni. visited conta ogni uid una
  // sola volta. fileMap è il selettore di file e menuPoint il punto in cui si è fatto clic sullo
  // sfondo.
  let colorMode = 'role'
  let mini = false
  /** @type {number[]} */
  let route = []
  /** @type {Set<number>} */
  let visited = new Set()
  /** @type {HTMLInputElement} */
  let fileMap
  /** @type {Point|null} */
  let menuPoint = null
  let rightClickTime = 0
  // In Svelte il prefisso $ seguito dai due punti indica un calcolo reattivo. Quando cambia una
  // dipendenza il risultato viene ricalcolato. Il compilatore ordina i calcoli, perciò graph può
  // essere definito più avanti.
  $: activeEdge = graph.edges.find((e) => e.id === edgeKey)
  // Una sequenza non vuota attiva la prova. Con [1, 2, 4], l’elemento di indice lunghezza meno due
  // è 2, cioè la provenienza. Alla prima tappa prev vale undefined.
  $: trial = route.length > 0
  $: prev = route[route.length - 2]
  $: groups = [...new Set(graph.list.map((n) => n.group).filter(Boolean))].sort()
  $: bounds = mapBounds(visible, pos)
  $: filtered = filterGraph(graph, filter, filterKey, anchor)
  // Gli identificatori del filtro sono quelli che filterGraph riconosce in analysis.mjs. Le
  // etichette in italiano sono ciò che legge l’autore.
  /** @type {Record<string, string>} */
  const filters = {
    all: 'Tutto il libro',
    up: 'Chi porta qui',
    down: 'Da qui in avanti',
    ending: 'Percorsi fino a qui',
    isolated: 'Irraggiungibili',
    closed: 'Senza finale accessibile',
    endings: 'Tutti i finali',
    fixed: 'Numeri fissi',
    type: 'Tipo di nodo',
    group: 'Gruppo',
  }
  // paint sceglie il colore effettivo della scheda. Durante il playtest prima viene il nodo
  // attuale, poi il precedente, le destinazioni, gli altri ingressi e infine lo sfondo. Il colore
  // memorizzato rimane disponibile all’uscita.
  /**
   * @param {Scene} n
   * @param {Position} p
   * @param {string} modeColor
   * @param {Scene|undefined} current
   * @param {number} previous
   * @param {boolean} playing
   */
  function paint(n, p, modeColor, current, previous, playing) {
    if (playing && current) {
      if (n.uid === current.uid) return '#1c55b0'
      if (n.uid === previous) return '#db5409'
      if (current.links.some((x) => x.key === n.key)) return '#118258'
      if (current.incoming.some((x) => x.from === n.uid)) return '#b07023'
      return '#627783'
    }
    // In modifica la vista per gruppo ha la precedenza per chi ha un gruppo. Altrimenti usiamo il
    // colore scelto nella scheda oppure il colore automatico del ruolo.
    if (modeColor === 'group' && n.group) return groupColor(n.group)
    return palette[p.paint || 'Auto'] || roleColors[n.kind]
  }
  // mapBounds costruisce il riquadro della minimappa. Partiamo dagli estremi delle posizioni
  // visibili e aggiungiamo l’ingombro delle schede più un margine di 40. Senza punti usiamo una
  // superficie minima di 1 × 1.
  /**
   * @param {Scene[]} list
   * @param {Positions} loc
   */
  function mapBounds(list, loc) {
    const points = list.map((n) => loc[n.uid])
    if (!points.length) return { x: 0, y: 0, w: 1, h: 1 }
    const x = Math.min(...points.map((p) => p.x)) - 40,
      y = Math.min(...points.map((p) => p.y)) - 40
    return {
      x,
      y,
      w: Math.max(...points.map((p) => p.x)) + W + 40 - x,
      h: Math.max(...points.map((p) => p.y)) + H + 40 - y,
    }
  }
  // tipOut annulla sia la comparsa programmata sia una scheda informativa già aperta. Evita che
  // l’anteprima di un vecchio nodo copra quello nuovo.
  function tipOut() {
    clearTimeout(hoverTimer)
    hover = null
  }
  // tip attende 480 millisecondi di permanenza. Usa coordinate dello schermo, sceglie il lato con
  // spazio disponibile ed evita l’anteprima al tocco o durante un gesto.
  /**
   * @param {PointerEvent & {currentTarget: HTMLElement}} e
   * @param {Scene} n
   */
  function tip(e, n) {
    tipOut()
    if (drag || mode || e.pointerType === 'touch') return
    const box = e.currentTarget.getBoundingClientRect()
    const x = box.right + 12 + 297 > window.innerWidth ? Math.max(8, box.left - 307) : box.right + 12
    const y = Math.max(8, Math.min(box.top, window.innerHeight - 245))
    hoverTimer = setTimeout(() => {
      if (!drag && !mode) hover = { n, x, y }
    }, 480)
  }
  // property apre «Proprietà del nodo». readFields unisce i valori del libro a quelli della mappa.
  // La copia con ... consente ad Annulla di abbandonare il modulo senza riscrivere il nodo.
  /** @param {number} uid */
  function property(uid) {
    if (trial) return
    tipOut()
    const node = graph.byId.get(uid)
    if (!node) return
    select(uid)
    initialFields = readFields(node, pos[uid])
    fields = { ...initialFields }
    show('props')
  }
  // saveProps separa due destinazioni. Prima writeFields costruisce il corpo del paragrafo. Se il
  // titolo o il corpo differiscono, update registra una modifica annullabile nella bozza.
  function saveProps() {
    if (!picked || selected === undefined) return
    try {
      const body = readonly ? picked.body : writeFields(picked, initialFields, fields, toggle)
      if (!readonly && (fields.title !== picked.title || body !== picked.body)) {
        if (fields.title.includes('{#')) throw Error('Non inserire la chiave nel titolo.')
        update(nodes.map((n) => (n.uid !== selected ? n : { ...n, body, title: fields.title })))
      }
      // Colore e posizione fissa appartengono a pos. Una modifica solo visiva può essere
      // memorizzata anche quando il libro è in consultazione. In questo caso «Rivedi e applica»
      // rimane disattivato.
      pos[selected] = { ...pos[selected], paint: fields.paint, pin: fields.pin }
      remember()
      backdrop()
    } catch (e) {
      failure = e instanceof Error ? e.message : String(e)
    }
  }
  // nodePress riceve la pressione sulla scheda. Il pulsante 2 è il destro. All’inizio non sappiamo
  // se l’utente farà clic o trascinerà. start conserva l’origine e end deciderà al rilascio.
  /**
   * @param {PointerEvent} e
   * @param {Scene} n
   */
  function nodePress(e, n) {
    if (trial) return
    if (e.button === 2 && !e.shiftKey) {
      rightClickTime = Date.now()
      start(e, 'port', n.uid, true)
      return
    }
    // Una posizione fissata consente ancora la selezione con il pulsante principale. Il gesto
    // destro, gestito sopra, rimane disponibile.
    if (pos[n.uid].pin) {
      if (e.button === 0) select(n.uid)
      return
    }
    start(e, 'node', n.uid)
  }
  // Il browser può inviare contextmenu prima o dopo il rilascio. Evitiamo una seconda apertura
  // delle proprietà entro 650 ms dal gesto già gestito. Con Maiusc lasciamo libero il
  // comportamento del browser.
  /**
   * @param {MouseEvent} e
   * @param {Scene} n
   */
  function contextNode(e, n) {
    if (e.shiftKey) return
    e.preventDefault()
    if (!drag && Date.now() - rightClickTime > 650) property(n.uid)
  }
  // La finestra dell’arco prepara le due opzioni grafiche. L’ordine di arrowColors è condiviso con
  // i marcatori SVG. I primi quattro colori servono alle frecce ordinarie, uscenti, entranti e
  // appena percorse.
  let strokePaint = 'Auto',
    strokeDash = false
  const arrowColors = ['#879ea6', '#00776c', '#b36a2d', '#db5409', ...Object.values(palette).slice(1)]
  // Un elemento SVG non riceve automaticamente l’attivazione da tastiera di un pulsante HTML.
  // Invio e Spazio richiamano la stessa azione del clic ed evitano lo scorrimento della pagina.
  /**
   * @param {KeyboardEvent} event
   * @param {() => void} action
   */
  function activate(event, action) {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    if (!event.repeat) action()
  }

  // saveArrow salva lo stile per la coppia ordinata a → b in pos[a].arrows[b]. Due scelte con gli
  // stessi estremi condividono la freccia. La direzione b → a può avere un altro aspetto.
  function saveArrow() {
    if (!activeEdge) return
    const { a, b } = activeEdge
    const arrows = { ...pos[a].arrows }
    // Con colore automatico e linea continua si elimina la personalizzazione. Il collegamento nel
    // manoscritto resta presente.
    if (strokePaint === 'Auto' && !strokeDash) delete arrows[b]
    else arrows[b] = { paint: strokePaint, dash: strokeDash }
    pos[a] = { ...pos[a], arrows }
    remember()
    backdrop()
  }
  // edgeDialog seleziona l’origine, perché ogni scelta è scritta nel testo del nodo da cui parte.
  // Per cambiare una specifica occorrenza si prosegue con link.
  /** @param {Edge} edge */
  function edgeDialog(edge) {
    if (trial) return
    const style = pos[edge.a].arrows?.[edge.b]
    strokePaint = style?.paint || 'Auto'
    strokeDash = !!style?.dash
    tipOut()
    edgeKey = edge.id
    select(edge.a)
    show('edge')
  }
  // walk registra un passo e centra l’arrivo. La sequenza §1 → §2 → §1 contiene tre tappe, ma
  // soltanto due nodi distinti in visited.
  /** @param {number|undefined} uid */
  function walk(uid) {
    if (!uid) return
    tipOut()
    route = [...route, uid]
    visited = new Set([...visited, uid])
    select(uid, true)
  }
  // testStart parte dall’uid scelto, azzera il percorso precedente e riapre tutti i rami. Il
  // pulsante «Dall’inizio» passa graph.start alla stessa funzione.
  /** @param {number|undefined} uid */
  function testStart(uid) {
    if (!uid) return
    backdrop()
    filter = 'all'
    focusMode = false
    visited = new Set()
    route = []
    walk(uid)
  }
  // walkClick controlla la destinazione tra i rinvii del nodo attuale. Le condizioni scritte
  // dall’autore nella prosa restano da valutare durante il gioco.
  /** @param {number} uid */
  function walkClick(uid) {
    const n = graph.byId.get(uid)
    if (n && picked?.links.some((t) => t.key === n.key)) walk(uid)
    else flash('Scegli una destinazione collegata al paragrafo attuale.')
  }
  // leaveTest svuota i dati temporanei della prova e conserva come selezione l’ultima scena
  // visitata.
  function leaveTest() {
    route = []
    visited = new Set()
    center(selected)
  }
  // filterBy calcola prima i risultati. Se il filtro non trova alcun nodo, mostra il motivo e
  // lascia la vista precedente. Altrimenti conserva l’origine del filtro e sceglie una selezione
  // visibile.
  /** @param {string} which */
  async function filterBy(which, k = '') {
    const found = filterGraph(graph, which, k, selected)
    if (!found.length && which !== 'all') {
      failure = 'Nessun nodo con questo criterio.'
      return
    }
    focusMode = false
    filter = which
    filterKey = k
    anchor = selected
    if (found.length && !found.some((n) => n.uid === selected)) select(found[0].uid)
    backdrop()
    // tick attende che Svelte aggiorni il disegno. Solo allora fit può misurare l’insieme appena
    // filtrato.
    await tick()
    fit()
  }
  // Il menu dello sfondo usa il punto effettivo sulla mappa. Durante un trascinamento destro lo
  // sfondo può ricevere anch’esso contextmenu. La guardia evita una seconda azione.
  /** @param {MouseEvent} e */
  function background(e) {
    if (e.shiftKey || trial) return
    e.preventDefault()
    if (drag?.right || mode || Date.now() - rightClickTime < 400) return
    menuPoint = world(point(e))
    show('place')
  }
  // La creazione guidata accetta chiavi semplici e scarta i nomi già presenti nel prototipo
  // standard di JavaScript.
  /** @param {string} key */
  const repairable = (key) => /^[a-zA-Z0-9_-]+$/.test(key) && !Object.hasOwn(Object.prototype, key)
  // missing ripara un rinvio rotto su richiesta esplicita. Se manca §4 usiamo proprio "4", anche
  // se fresh, per creare un nodo indipendente, avrebbe proposto il numero libero successivo.
  /** @param {Token} t */
  function missing(t) {
    if (readonly || graph.byKey.has(t.key) || !repairable(t.key)) return
    const n = { ...fresh(nodes, ++counter), key: t.key }
    pos[n.uid] = freeSpot(world({ x: board.clientWidth / 2, y: board.clientHeight / 2 }))
    filter = 'all'
    focusMode = false
    update([...nodes, n], n.uid)
    center(n.uid)
    tick().then(() => editTitle?.focus())
  }
  // saveLayout offre un file JSON senza scrivere il libro. Blob contiene i dati e l’URL temporaneo
  // li rende scaricabili. Dopo 30 secondi il browser può liberare il riferimento.
  function saveLayout() {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([exportMap(graph, pos, base)], { type: 'application/json' }))
    a.download = 'Disposizione.mappa.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 30000)
  }
  // loadLayout legge un file scelto dall’utente fino a 3.000.000 di byte. L’assegnazione a pos
  // avviene solo dopo la validazione di importMap. Lo svuotamento finale del selettore consente di
  // riprovare con lo stesso file.
  async function loadLayout() {
    const file = fileMap.files?.[0]
    if (!file) return
    try {
      if (file.size > 3000000) throw Error('File di mappa troppo grande.')
      pos = importMap(graph, pos, base, await file.text())
      remember()
      fit()
      backdrop()
      flash('Mappa caricata. Manoscritto invariato.')
    } catch (e) {
      failure = 'Impossibile leggere la mappa. ' + (e instanceof Error ? e.message : String(e))
    } finally {
      fileMap.value = ''
    }
  }

  // Il centro del calcolo reattivo. Digitare nel testo cambia nodes. inspect genera il nuovo
  // grafo. picked ritrova il nodo selezionato con ingressi e uscite aggiornati. differences
  // prepara il confronto con l’originale.
  $: graph = inspect(nodes, base.short)
  $: picked = graph.list.find((n) => n.uid === selected)
  $: changes = differences(base, nodes)
  // dirty segnala modifiche al manoscritto. Spostare una scheda cambia pos, quindi non crea una
  // differenza testuale.
  $: dirty = changes.length > 0
  $: total = graph.list.filter((n) => numeric(n.key)).length
  // La ricerca considera chiave, titolo e corpo. Una corrispondenza esatta della chiave viene
  // favorita, così cercando 2 si può arrivare a §2 anche se il numero compare in altre pagine.
  $: hits = graph.list
    .filter(
      (n) =>
        !query ||
        (n.key + ' ' + n.title + ' ' + n.body).toLocaleLowerCase().includes(query.toLocaleLowerCase()),
    )
    .sort((a, b) => (a.key === query ? -1 : b.key === query ? 1 : 0))
  // target è la destinazione richiesta nel modulo. nearby raccoglie il nodo corrente e gli estremi
  // delle frecce incidenti. Il Set evita di mostrare due volte una scheda.
  $: target = graph.byKey.get(dest)
  $: nearby = new Set([
    selected,
    ...graph.edges.filter((e) => e.a === selected || e.b === selected).flatMap((e) => [e.a, e.b]),
  ])
  // «Solo vicini» ha la precedenza sui filtri. Disegniamo un arco solo se sono visibili entrambi
  // gli estremi. Nella vista locale mostriamo solo quelli che toccano la selezione.
  $: partial = focusMode && !!picked
  $: visible = partial ? graph.list.filter((n) => nearby.has(n.uid)) : filtered
  $: visibleIds = new Set(visible.map((n) => n.uid))
  $: shownEdges = graph.edges.filter(
    (e) => visibleIds.has(e.a) && visibleIds.has(e.b) && (!partial || e.a === selected || e.b === selected),
  )
  // I conteggi per i paragrafi numerici classificano per origine. Un rinvio da «Regole» verso §1 è
  // compreso nel totale del libro e resta escluso dal subtotale numerico.
  $: numericChoices = graph.list.filter((n) => numeric(n.key)).reduce((count, n) => count + n.links.length, 0)
  $: numericEdges = graph.list
    .filter((n) => numeric(n.key))
    .reduce(
      (count, n) => count + new Set(n.links.filter((t) => graph.byKey.has(t.key)).map((t) => t.key)).size,
      0,
    )
  // localView alterna vista completa e vicinato della selezione, poi adatta lo zoom. I nodi
  // esclusi rimangono nel manoscritto.
  async function localView() {
    filter = 'all'
    focusMode = !focusMode
    await tick()
    fit()
  }
  // La linea provvisoria appare solo creando un collegamento. L’indicatore dei controlli dà la
  // precedenza agli errori, seguiti dagli avvisi.
  $: message = graph.errors.length
    ? graph.errors.length + (graph.errors.length === 1 ? ' errore' : ' errori')
    : graph.warnings.length
      ? graph.warnings.length + (graph.warnings.length === 1 ? ' avviso' : ' avvisi')
      : 'Controlli OK'
  $: if (mode) {
    searching = false
  }
  // Un titolo mancante lascia posto alla sintesi. Se manca anche il testo usiamo la chiave, così
  // il nodo rimane riconoscibile mentre lo si scrive.
  /** @param {Scene} n */
  const sectionName = (n) => n.title || n.summary || (numeric(n.key) ? 'Paragrafo ' + n.key : n.key)
  // flash sostituisce il messaggio breve e riavvia l’attesa di 3,4 secondi. Il vecchio timer non
  // deve cancellare quello nuovo.
  /** @param {string} s */
  function flash(s) {
    notice = s
    clearTimeout(timer)
    timer = setTimeout(() => (notice = ''), 3400)
  }
  // remember salva la mappa contro le chiavi del libro ancora aperto. Per le scene appena create
  // serve applicare la bozza o esportare la mappa corrente. Dopo la conferma apply userà le nuove
  // chiavi.
  function remember() {
    try {
      layout.save(base.nodes, pos)
    } catch {
      flash('Disposizione non salvata. Controlla lo spazio disponibile.')
    }
  }
  // onMount viene eseguito quando la finestra esiste nella pagina. In caso di uscita con modifiche
  // pendenti chiediamo al browser di avvisare l’autore. È il browser a decidere se mostrare
  // l’avviso.
  onMount(() => {
    // Solo i comandi che risalgono da questo grafo possono attivare le sue scorciatoie.
    studio.addEventListener('keydown', keys)
    /** @param {BeforeUnloadEvent} e */
    const leave = (e) => {
      if (dirty) {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', leave)
    // Recuperiamo l’ultima copia della sessione in modo asincrono. La vista iniziale viene
    // inquadrata subito, senza attendere la risposta del database.
    bridge
      .readBackup()
      .then((v) => (backup = v))
      .catch(() => flash('Archivio delle copie non disponibile'))
    fit(true)
    // Svelte richiama questa funzione alla distruzione del componente. Disattivare eventi e timer
    // evita che una finestra chiusa interferisca con quella successiva.
    return () => {
      clearTimeout(timer)
      tipOut()
      studio.removeEventListener('keydown', keys)
      window.removeEventListener('beforeunload', leave)
    }
  })
  // download prepara un file di testo .magebook. Il suffisso tag distingue bozza, copia precedente
  // o recupero. Il comando usa il download del browser e lascia all’autore la scelta del percorso.
  /**
   * @param {string} text
   * @param {string} tag
   */
  function download(text, tag) {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
    a.download = 'Magebook-' + tag + '.magebook'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 30000)
  }
  // badge colloca il contatore ×2 delle scelte multiple. Nei ritorni lo avvicina al bordo di
  // uscita. Sugli archi discendenti usa il punto intermedio.
  /**
   * @param {Point} a
   * @param {Point} b
   */
  function badge(a, b) {
    const same = a === b
    if (same || b.y <= a.y + H) return { x: a.x + W / 2 + (same || b.x > a.x ? 49 : -49), y: a.y + H + 37 }
    return { x: (a.x + b.x + W) / 2 - 11, y: (a.y + H + b.y) / 2 }
  }
  // backdrop chiude la finestra interna, elimina l’errore corrente e attende l’aggiornamento della
  // pagina prima di restituire la tastiera al grafo.
  function backdrop() {
    if (busy) return
    failure = ''
    mode = ''
    tick().then(() => board?.focus())
  }
  // dismiss è esportata per mount.js. Esc agisce sul livello aperto, nell’ordine finestra,
  // ricerca, playtest e infine grafo. In presenza di modifiche chiede se scartarle o rivederle.
  export function dismiss() {
    if (busy) return
    if (mode) {
      backdrop()
      return
    }
    if (searching) {
      searching = false
      return
    }
    if (trial) {
      leaveTest()
      return
    }
    if (dirty) show('exit')
    else finish(false)
  }
  // show attiva il pannello indicato da name e aspetta che sia presente. Nella finestra dei rinvii
  // porta subito il cursore nel primo campo.
  /** @param {string} name */
  async function show(name) {
    tipOut()
    failure = ''
    mode = name
    searching = false
    await tick()
    ;(name === 'link' ? firstInput : outline)?.focus()
  }
  // keys gestisce le scorciatoie. In una finestra interna Tab e Maiusc+Tab scorrono soltanto i
  // controlli abilitati. composedPath individua il vero bersaglio dell’evento nello Shadow DOM.
  /** @param {KeyboardEvent} e */
  function keys(e) {
    if (mode && e.key === 'Tab') {
      const items = Array.from(
        outline.querySelectorAll(
          'button:enabled,input:enabled:not([hidden]),select:enabled,textarea:enabled,[tabindex="0"]',
        ),
      )
      if (!items.length) return
      const current = items.findIndex((elem) => elem === e.composedPath()[0])
      if (current < 0 || (current === 0 && e.shiftKey) || (current === items.length - 1 && !e.shiftKey)) {
        e.preventDefault()
        const next = items[e.shiftKey ? items.length - 1 : 0]
        if (next instanceof HTMLElement) next.focus()
      }
    }
    // Ctrl+S o Cmd+S apre il confronto se la bozza è cambiata. Il comando File → Salva nell’editor
    // principale rimane il passaggio per scaricare il file.
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault()
      if (!mode && dirty && !trial) show('review')
    }
    // Quando il cursore è in un campo di scrittura lasciamo agire la sua cronologia. Altrove
    // Ctrl+Z usa la cronologia della bozza, Ctrl+Y o Ctrl+Maiusc+Z ripete.
    if (mode || trial || (e.target instanceof Element && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)))
      return
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      rewind(e.shiftKey)
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault()
      rewind(true)
    }
    if (e.key === 'Home') fit()
  }
  // update è il punto comune delle modifiche al libro in bozza. next è la nuova lista e uid la
  // selezione successiva. Niente viene ancora scritto in CodeMirror.
  /** @param {Draft[]} next */
  function update(next, uid = selected, group = '') {
    if (readonly || busy || trial) return
    const now = Date.now()
    // A ogni nuova azione salviamo lo stato precedente. Le battute dello stesso campo a distanza
    // massima di 950 ms formano un solo passo. Gli ultimi 69 stati più quello aggiunto danno un
    // massimo di 70.
    if (!group || group !== batch || now - lastEdit > 950) {
      history = [...history.slice(-69), { nodes, selected }]
    }
    lastEdit = now
    batch = group
    // Una nuova modifica dopo Annulla rende superato il percorso di Ripeti. Assegnare nodes = next
    // fa ricalcolare grafo e differenze.
    future = []
    nodes = next
    selected = uid
  }
  // rewind scambia lo stato corrente con quello in cima a una delle due liste. Annulla prende da
  // history e alimenta future. Ripeti compie il tragitto inverso. Le preferenze di posizione
  // restano separate.
  function rewind(redo = false) {
    const list = redo ? future : history
    if (!list.length || busy || readonly || trial) return
    const prev = list[list.length - 1],
      cur = { nodes, selected }
    if (redo) {
      history = [...history, cur]
      future = future.slice(0, -1)
    } else {
      future = [...future, cur]
      history = history.slice(0, -1)
    }
    nodes = prev.nodes
    selected = prev.selected
    batch = ''
    if (selected !== undefined && pos[selected]) center(selected)
  }
  // change aggiorna un campo del solo nodo selezionato. Con field uguale a 'title', [field]: value
  // imposta il titolo. Gli altri nodi sono riusati senza modificarli.
  /**
   * @param {'body'|'title'} field
   * @param {string} value
   */
  function change(field, value, group = '') {
    update(
      nodes.map((n) => (n.uid === selected ? { ...n, [field]: value } : n)),
      selected,
      group,
    )
  }
  // flag chiede a toggle di inserire o togliere il marcatore nel corpo. Se la sintassi non
  // permette un intervento sicuro, mostra il motivo senza registrare la modifica.
  /** @param {string} f */
  function flag(f) {
    if (!picked) return
    try {
      change('body', toggle(picked.body, f))
    } catch (e) {
      flash(e instanceof Error ? e.message : String(e))
    }
  }
  // select cambia il nodo attivo. Con go uguale a true sposta anche la vista. Se il nodo è fuori
  // dal filtro corrente ripristina la vista del libro prima di raggiungerlo.
  /** @param {number|undefined} uid */
  function select(uid, go = false) {
    if (uid === undefined) return
    tipOut()
    if (!focusMode && filter !== 'all' && !visibleIds.has(uid)) filter = 'all'
    if (selected !== uid && panel) panel.scrollTop = 0
    selected = uid
    searching = false
    batch = ''
    if (go) center(uid)
    if (focusMode && go) tick().then(() => fit())
  }
  // center porta il centro della scheda al centro dell’area visibile. Garantisce almeno l’82% di
  // zoom per rendere leggibile il punto richiesto.
  /** @param {number|undefined} uid */
  function center(uid) {
    if (uid === undefined) return
    const p = pos[uid]
    if (!p || !board) return
    zoom = Math.max(0.82, zoom)
    tx = board.clientWidth / 2 - (p.x + W / 2) * zoom
    ty = board.clientHeight / 2 - (p.y + H / 2) * zoom
  }
  // fit misura il rettangolo che contiene le schede visibili. Sceglie la scala minore tra quella
  // necessaria per la larghezza e quella per l’altezza. Se all’apertura il libro risulterebbe
  // troppo piccolo, privilegia la selezione.
  function fit(initial = false) {
    if (!board || !visible.length) return
    const ps = visible.map((n) => pos[n.uid])
    const x = Math.min(...ps.map((p) => p.x)),
      y = Math.min(...ps.map((p) => p.y))
    const dx = Math.max(...ps.map((p) => p.x)) + W - x,
      dy = Math.max(...ps.map((p) => p.y)) + H - y
    zoom = Math.max(0.015, Math.min(1.05, (board.clientWidth - 95) / dx, (board.clientHeight - 105) / dy))
    tx = (board.clientWidth - dx * zoom) / 2 - x * zoom
    ty = (board.clientHeight - dy * zoom) / 2 - y * zoom - 6
    if (initial && zoom < 0.59) center(selected)
  }
  // scale tiene fermo il punto sotto il mouse. Se x vale 300, tx vale 100 e zoom passa da 1 a 2,
  // il punto del grafo a 200 deve apparire ancora a 300. La nuova traslazione sarà −100.
  /** @param {number} k */
  function scale(k, x = board.clientWidth / 2, y = board.clientHeight / 2) {
    const z = Math.max(0.015, Math.min(2.4, zoom * k))
    tx = x - ((x - tx) * z) / zoom
    ty = y - ((y - ty) * z) / zoom
    zoom = z
  }
  // point sottrae l’origine del riquadro alle coordinate del puntatore nel browser. Il risultato è
  // espresso in pixel dentro la superficie di lavoro.
  /** @param {MouseEvent} e */
  function point(e) {
    const box = board.getBoundingClientRect()
    return { x: e.clientX - box.left, y: e.clientY - box.top }
  }
  // world annulla prima la traslazione e poi lo zoom. Con tx = 100, zoom = 2 e p.x = 300 il clic
  // cade a x = 100 sul piano del grafo.
  /** @param {Point} p */
  function world(p) {
    return { x: (p.x - tx) / zoom, y: (p.y - ty) / zoom }
  }
  // La rotella cambia lo zoom attorno al puntatore. Il limite sullo spostamento attenua gli scatti
  // molto grandi di alcuni dispositivi.
  /** @param {WheelEvent} e */
  function wheel(e) {
    const p = point(e)
    scale(Math.exp(-Math.max(-120, Math.min(120, e.deltaY)) * 0.0018), p.x, p.y)
  }
  // start apre un gesto alla volta. pan sposta la vista, node sposta una scheda e port disegna un
  // collegamento. Il parametro right distingue il trascinamento destro dal pallino +.
  /**
   * @param {PointerEvent} e
   * @param {'port'|'node'|'pan'} kind
   * @param {number|null} uid
   */
  function start(e, kind, uid = null, right = false) {
    tipOut()
    if (kind !== 'pan' && (uid === null || trial)) return
    if ((!right && e.button !== 0) || drag || (kind === 'port' && readonly && !right)) return
    searching = false
    if (uid) select(uid)
    const p = point(e)
    board.focus({ preventScroll: true })
    // La cattura del puntatore fa ricevere alla superficie anche i movimenti e il rilascio fuori
    // dalla scheda. Conserviamo il punto iniziale per calcolare sempre lo spostamento totale.
    board.setPointerCapture(e.pointerId)
    const gesture = {
      right,
      id: e.pointerId,
      x: p.x,
      y: p.y,
      px: tx,
      py: ty,
      to: world(p),
      moved: false,
    }
    if (kind === 'pan') drag = { ...gesture, kind }
    else if (uid !== null) drag = { ...gesture, kind, uid, base: pos[uid] }
  }
  // move ignora eventi di altri puntatori. dx e dy sono distanze in pixel dal punto iniziale. La
  // soglia di quattro pixel separa un clic incerto da un trascinamento.
  /** @param {PointerEvent} e */
  function move(e) {
    if (!drag || drag.id !== e.pointerId) return
    const p = point(e),
      dx = p.x - drag.x,
      dy = p.y - drag.y
    if (!drag.moved && Math.hypot(dx, dy) < 4) return
    drag.moved = true
    // Per spostare la vista usiamo direttamente i pixel. Per spostare un nodo dividiamo per lo
    // zoom. Con zoom al 200%, 20 pixel sullo schermo corrispondono a 10 unità della mappa.
    if (drag.kind === 'pan') {
      tx = drag.px + dx
      ty = drag.py + dy
    } else if (drag.kind === 'node') {
      pos[drag.uid] = { ...drag.base, x: drag.base.x + dx / zoom, y: drag.base.y + dy / zoom }
    } else {
      // Nell’ultimo caso il puntatore è la punta della futura freccia. Cerchiamo una scheda
      // visibile che lo contenga, con una tolleranza di otto unità per lato.
      const w = world(p)
      drag.to = w
      over = visible.find((n) => {
        const a = pos[n.uid]
        return w.x >= a.x - 8 && w.x <= a.x + W + 8 && w.y >= a.y - 8 && w.y <= a.y + H + 8
      })?.uid
    }
  }
  // end chiude il gesto. Conserva destinazione e origine prima di azzerare drag e over, poi
  // restituisce la cattura. Uno spostamento di scheda viene ricordato qui, evitando una scrittura
  // per ogni pixel.
  /** @param {PointerEvent} e */
  function end(e, cancel = false) {
    if (!drag || e.pointerId !== drag.id) return
    const d = drag,
      uid = over
    drag = null
    over = null
    if (board.hasPointerCapture(e.pointerId)) board.releasePointerCapture(e.pointerId)
    if (d.kind === 'node' && d.moved) remember()
    if (cancel || d.kind !== 'port') return
    // Senza trascinamento il destro apre le proprietà. In sola lettura porta comunque alle
    // proprietà. Un trascinamento modificabile prosegue verso la creazione della scelta.
    if (d.right) {
      rightClickTime = Date.now()
      if (!d.moved || readonly) {
        property(d.uid)
        return
      }
    }
    // Un rilascio fuori dal riquadro non crea nulla. Su un nodo proponiamo la sua chiave, su uno
    // spazio vuoto portiamo a link il punto in cui inserire il nuovo nodo.
    const p = point(e)
    if (p.x < 0 || p.y < 0 || p.x > board.clientWidth || p.y > board.clientHeight) return
    const n = nodes.find((n) => n.uid === uid)
    link(null, n?.key ?? '', d.moved && !n ? d.to : null)
  }
  // freeSpot trasforma il punto centrale richiesto nell’angolo superiore sinistro. In presenza di
  // una sovrapposizione prova posizioni sempre più in basso.
  /** @param {Point} p */
  function freeSpot(p) {
    let x = Math.round(p.x - W / 2),
      y = Math.round(p.y - H / 2)
    while (nodes.some((n) => Math.abs(pos[n.uid].x - x) < W + 14 && Math.abs(pos[n.uid].y - y) < H + 16))
      y += H + 45
    return { x, y }
  }
  // create aggiunge un paragrafo indipendente, lo rende visibile e attende il campo del titolo.
  // fresh sceglie la chiave libera. ++counter assegna un nuovo uid interno.
  /** @param {Point|null} p */
  async function create(p = null) {
    if (readonly || trial) return
    filter = 'all'
    focusMode = false
    const n = fresh(nodes, ++counter)
    pos[n.uid] = freeSpot(p || world({ x: board.clientWidth / 2, y: board.clientHeight / 2 }))
    update([...nodes, n], n.uid)
    await tick()
    center(n.uid)
    editTitle?.focus()
  }
  // link apre il modulo senza toccare il testo. token identifica una scelta esistente. key
  // preseleziona l’arrivo. at è il punto proposto se si vuole creare anche una scena nuova.
  /**
   * @param {Token|null} token
   * @param {string} key
   * @param {Point|null} at
   */
  function link(token = null, key = '', at = null) {
    if (readonly || trial || !picked) return
    const original = { token, origin: picked.uid, source: picked.body }
    choice = at ? { ...original, at, add: fresh(nodes, counter + 1) } : { ...original, at: null, add: null }
    dest = token?.key ?? key
    label = token?.label ?? ''
    show('link')
  }
  // saveLink è il punto da seguire per modificare una sola scelta. Esempio del §2 del battello,
  // destinazioni iniziali ["4","4"]. Se la seconda viene spostata al §5 il risultato previsto è
  // ["4","5"].
  function saveLink(remove = false) {
    if (!choice || !picked) return
    const { token } = choice
    try {
      if (!remove && !choice.add && !target) throw Error('Scegli una destinazione esistente.')
      const key = choice.add?.key ?? dest
      // setChoice restituisce una stringa candidata. intended raccoglie tutte le destinazioni
      // nell’ordine originale, ripetizioni comprese. Prima di procedere verifichiamo che nodo e
      // testo di partenza siano gli stessi.
      const body = setChoice(picked.body, choice.token, remove ? null : key, label, base.short)
      const intended = picked.links.map((t) => t.key)
      if (choice.origin !== selected || choice.source !== picked.body)
        throw Error('La sorgente è cambiata. Riapri la scelta.')
      // Il ricalcolo reattivo di Svelte può ricreare gli oggetti dei rinvii. Riconosciamo quindi
      // l’occorrenza tramite inizio, fine e testo originale. La sola destinazione "4" non
      // distinguerebbe le due azioni.
      const idx = token
        ? picked.links.findIndex((t) => t.start === token.start && t.end === token.end && t.raw === token.raw)
        : intended.length
      if (idx < 0) throw Error('Seleziona di nuovo la scelta.')
      // splice aggiorna la sequenza attesa. Il secondo parametro vale 1 se c’è una voce da
      // sostituire, 0 per un’aggiunta. In caso di rimozione non si inserisce nulla. Rileggiamo poi
      // il testo proposto e confrontiamo tutte le destinazioni.
      intended.splice(idx, choice.token ? 1 : 0, ...(remove ? [] : [key]))
      if (JSON.stringify(tokens(body, base.short).map((t) => t.key)) !== JSON.stringify(intended))
        throw Error('Questa sintassi cambia altri rinvii. Modifica direttamente il testo.')
      const next = nodes.map((n) => (n.uid === selected ? { ...n, body } : n))
      // Se il rilascio è avvenuto nel vuoto, creiamo qui anche il nodo proposto. Annullare prima
      // della conferma non lascia una scena orfana.
      if (choice.add) {
        const n = choice.add
        filter = 'all'
        focusMode = false
        counter = n.uid
        pos[n.uid] = freeSpot(choice.at)
        next.push(n)
      }
      // Un unico update salva sia la nuova scelta sia l’eventuale destinazione. Annulla le
      // ripristina insieme.
      update(next, choice.add?.uid ?? selected)
      backdrop()
      if (choice.add) {
        center(selected)
        tick().then(() => editTitle?.focus())
      }
    } catch (e) {
      failure = e instanceof Error ? e.message : String(e)
    }
  }
  // erase protegge i numeri fissi e i nodi con ingressi esterni. Un rinvio a se stessi sparirebbe
  // insieme alla scena e da solo non impedisce l’eliminazione.
  function erase() {
    if (!picked) return
    if (picked.incoming.some((it) => it.from !== selected) || picked.flags.includes('fixed')) return
    const next = nodes.filter((n) => n.uid !== selected)
    update(next, next[0]?.uid)
    backdrop()
    if (selected) center(selected)
  }
  // mix porta in cronologia il risultato di shuffle. L’autore può ancora tornare indietro e
  // controllare il confronto prima di applicare.
  function mix() {
    try {
      update(shuffle(nodes, base.short))
      backdrop()
      flash('Rimescolamento in bozza. Verifica la nuova numerazione.')
    } catch (e) {
      failure = e instanceof Error ? e.message : String(e)
    }
  }
  // apply parte da «Applica a Magebook». busy impedisce una doppia conferma. La parte che
  // controlla il documento e scrive nell’editor si trova in commit, dentro host.js.
  async function apply() {
    busy = true
    failure = ''
    try {
      const status = await bridge.commit(nodes)
      // Se il testo è entrato nell’editor ma manca conferma del salvataggio della sessione,
      // tentiamo un download di emergenza e invitiamo a controllare il file.
      if (!status.persisted) {
        download(encode(base, nodes), 'recupero')
        window.alert(
          'Aggiornamento in memoria. La persistenza della sessione non è confermata. Controlla la copia scaricata e usa subito File → Salva.',
        )
      }
      // A questo punto il libro è già stato aggiornato. Salviamo la mappa con le nuove chiavi. Un
      // errore di spazio relativo alla disposizione deve essere segnalato separatamente.
      try {
        layout.save(nodes, pos)
      } catch {
        window.alert('Testo applicato. Disposizione non salvata per mancanza di spazio.')
      }
      finish(true)
      // In caso di eccezione lasciamo aperta la bozza e mostriamo la diagnosi. Prima di riprovare va
      // verificato se l’errore ha preceduto o seguito la scrittura di CodeMirror.
    } catch (e) {
      failure = e instanceof Error ? e.message : String(e)
      busy = false
    }
  }
</script>

<!-- 08B · La parte visibile della finestra
     Le espressioni tra graffe leggono lo stato dello script. on: collega un evento a una funzione,
     bind: tiene aggiornato un valore e class: applica uno stile quando la condizione è vera. I nomi
     id sono usati anche dai test automatici. -->
<div class="studio" bind:this={studio} role="group" aria-label="Strumenti del grafo">
  <!-- Quando è aperta una finestra interna, inert sospende le interazioni con la barra e con il
       contenuto sottostante. -->
  <header inert={mode ? true : undefined}>
    <div class="mark">
      <svg width="26" height="26" viewBox="0 0 26 26" fill="none" stroke="currentColor" stroke-width="1.8"
        ><path d="M13 8v5H5v5m8-5h8v5" /><rect x="9" y="2" width="8" height="6" rx="1.5" /><rect
          x="1"
          y="18"
          width="8"
          height="6"
          rx="1.5"
        /><rect x="17" y="18" width="8" height="6" rx="1.5" /></svg
      >
    </div>
    <div class="book">
      <small>MAGEBOOK &nbsp; / &nbsp; GRAPH STUDIO</small>
      <h1>{base.title || 'Libro senza titolo'}</h1>
    </div>
    <!-- Lo stato dipende da readonly e dirty. «Sincronizzato» si riferisce al confronto con il libro
         aperto. Il salvataggio su disco è un’operazione distinta. -->
    <div class="status" class:changed={dirty}>
      {readonly ? 'Sola lettura' : dirty ? 'Bozza · ' + changes.length + ' nodi' : 'Sincronizzato'}
    </div>
    <button
      class="ghost"
      id="play"
      disabled={!picked}
      on:click={() => (trial ? leaveTest() : testStart(picked?.uid))}
      >{trial ? 'Esci dalla prova' : '▷ Playtest'}</button
    >
    <button class="ghost" title="Guida e copia di sicurezza" on:click={() => show('help')}>Guida</button>
    <button
      id="review"
      class="primary"
      disabled={!dirty || !!readonly || trial}
      on:click={() => show('review')}>Rivedi e applica</button
    >
    <button class="ghost square" id="close" title="Chiudi grafo" aria-label="Chiudi grafo" on:click={dismiss}
      >×</button
    >
  </header>
  {#if readonly}<div class="banner">{readonly}</div>{/if}
  <main inert={mode ? true : undefined}>
    <section class="map">
      <div class="tools">
        <!-- In prova la cronologia della navigazione sostituisce i comandi di scrittura. Indietro
             toglie l’ultima tappa da route. Il conteggio delle scene già visitate resta cumulativo. -->
        {#if trial}
          <button
            id="back"
            class="deep"
            disabled={route.length < 2}
            on:click={() => {
              route = route.slice(0, -1)
              select(route.at(-1), true)
            }}>← Indietro</button
          >
          <button id="restart" on:click={() => testStart(graph.start)}>Dall’inizio</button>
          <div class="path">
            {route
              .slice(-8)
              .map((uid) => '§' + graph.byId.get(uid)?.key)
              .join(' → ')}
          </div>
          <b>{visited.size} visitati</b>
        {:else}
          <button id="new" class="deep" disabled={!!readonly} on:click={() => create()}>＋ Nodo</button>
          <!-- La casella alimenta query. La ricerca suggerisce fino a 60 risultati. Invio centra il
               primo risultato disponibile. -->
          <div class="find">
            <input
              type="search"
              aria-label="Cerca nel libro"
              placeholder="Cerca numero o testo…"
              bind:value={query}
              on:focus={() => (searching = true)}
              on:input={() => (searching = true)}
              on:keydown={(e) => {
                if (e.key === 'Enter' && hits.length) {
                  select(hits[0].uid, true)
                  e.currentTarget.blur()
                }
              }}
            />
            {#if searching}
              <div class="results">
                {#each hits.slice(0, 60) as n}<button on:click={() => select(n.uid, true)}
                    ><b>§{n.key}</b> {sectionName(n)}</button
                  >{:else}<span>Nessun risultato</span>{/each}
              </div>
            {/if}
          </div>
          <button
            id="undo"
            class="square"
            title="Annulla in bozza"
            aria-label="Annulla in bozza"
            disabled={!history.length}
            on:click={() => rewind()}>↶</button
          >
          <button
            id="redo"
            class="square"
            title="Ripeti in bozza"
            aria-label="Ripeti in bozza"
            disabled={!future.length}
            on:click={() => rewind(true)}>↷</button
          >
          <button id="map-panel" on:click={() => show('map')}>Mappa</button>
          <button id="tools" on:click={() => show('tools')}>Strumenti</button>
          <button
            class:warn={graph.warnings.length > 0}
            class:bad={graph.errors.length > 0}
            id="checks"
            on:click={() => show('checks')}>{message}</button
          >
        {/if}
      </div>
      <!-- Questa superficie raccoglie gli eventi di pressione, spostamento e rilascio, anche quando
           il puntatore catturato lascia una scheda. -->
      <div
        bind:this={board}
        on:contextmenu={background}
        class="board"
        tabindex="-1"
        role="application"
        aria-label="Grafo delle scelte"
        class:grabbing={drag?.kind === 'pan'}
        style:background-size={Math.max(10, 22 * zoom) + 'px ' + Math.max(10, 22 * zoom) + 'px'}
        style:background-position={tx + 'px ' + ty + 'px'}
        on:pointerdown={(e) => {
          if (e.button === 2) rightClickTime = 0
          start(e, 'pan')
        }}
        on:pointermove={move}
        on:pointerup={(e) => end(e)}
        on:pointercancel={(e) => end(e, true)}
        on:wheel|preventDefault={wheel}
        on:dblclick={(e) => {
          if (e.target === board) create(world(point(e)))
        }}
      >
        <!-- Un’unica trasformazione muove insieme i nodi e le curve SVG. Gli estremi restano
             allineati anche mentre l’autore ingrandisce o sposta la mappa. -->
        <div class="world" style:transform={'translate(' + tx + 'px,' + ty + 'px) scale(' + zoom + ')'}>
          <svg width="1" height="1" class="arcs" role="group" aria-label="Collegamenti">
            <defs>
              <!-- Creiamo una punta di freccia riutilizzabile per ciascun colore. L’indice coincide
                   con quello scelto per il tracciato più sotto. -->
              {#each arrowColors as color, i}
                <marker
                  id={'gs-arrow' + i}
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"><path fill={color} d="M0 0L10 5 0 10z" /></marker
                >
              {/each}
            </defs>
            <!-- Una freccia per coppia di nodi visibili. La chiave edge.id permette a Svelte di
                 riconoscere la stessa freccia dopo un ridisegno. ink sceglie la tinta, con
                 precedenza per l’ultimo passo del playtest. -->
            {#each shownEdges as edge (edge.id)}
              {@const a = pos[edge.a]}{@const b = pos[edge.b]}
              {@const type = edge.a === selected ? 1 : edge.b === selected ? 2 : 0}
              {@const decoration = a.arrows?.[edge.b]}
              {@const ink =
                trial && prev === edge.a && selected === edge.b
                  ? 3
                  : !trial && decoration && palette[decoration.paint]
                    ? arrowColors.indexOf(palette[decoration.paint])
                    : type}
              <!-- Primo tracciato, invisibile e più largo della freccia. È la superficie facile da
                   colpire con il mouse. Fermiamo la propagazione per evitare che si apra anche il
                   menu dello sfondo. -->
              <path
                class="target-line"
                role="button"
                aria-label={'Scelte da §' +
                  graph.byId.get(edge.a)?.key +
                  ' a §' +
                  graph.byId.get(edge.b)?.key}
                aria-disabled={trial}
                tabindex={!trial && selected === edge.a ? 0 : -1}
                on:keydown={(e) => activate(e, () => edgeDialog(edge))}
                data-edge={graph.byId.get(edge.a)?.key + '-' + graph.byId.get(edge.b)?.key}
                d={line(a, b)}
                on:pointerdown|stopPropagation={() => {}}
                on:click|stopPropagation={() => edgeDialog(edge)}
                on:contextmenu|preventDefault|stopPropagation={() => edgeDialog(edge)}
              >
                <title>{edge.links.map((t) => t.hint || t.raw).join(' · ')}</title>
              </path>
              <!-- Secondo tracciato, visibile. Ripete la stessa geometria e riceve colore,
                   tratteggio e punta. Il CSS lascia passare i clic verso il primo tracciato. -->
              <path
                class="arc"
                class:traced={trial && prev === edge.a && selected === edge.b}
                class:out={type === 1}
                class:inbound={type === 2}
                d={line(a, b)}
                style:stroke={arrowColors[ink]}
                class:custom={ink > 3}
                stroke-dasharray={decoration?.dash && !trial ? '8 5' : undefined}
                marker-end={'url(#gs-arrow' + ink + ')'}
              >
                <title>{edge.links.map((t) => t.hint || t.raw).join(' · ')}</title>
              </path>
              <!-- Il simbolo ×2 indica due scelte distinte tra gli stessi paragrafi. La quantità
                   deriva dalla lunghezza di edge.links. -->
              {#if edge.links.length > 1}
                <g transform={'translate(' + badge(a, b).x + ',' + badge(a, b).y + ')'}
                  ><rect x="-2" y="-13" width="27" height="20" rx="6" fill="#204b50" /><text
                    x="11"
                    y="1"
                    text-anchor="middle"
                    fill="white"
                    font-size="12">×{edge.links.length}</text
                  ></g
                >
              {/if}
            {/each}
            <!-- Finché il tasto è premuto disegniamo una linea provvisoria dal punto di uscita al
                 cursore. Il manoscritto cambierà soltanto se l’autore conferma la scelta. -->
            {#if drag?.kind === 'port'}
              <path
                d={'M' +
                  (pos[drag.uid].x + W / 2) +
                  ' ' +
                  (pos[drag.uid].y + H) +
                  ' L' +
                  drag.to.x +
                  ' ' +
                  drag.to.y}
                stroke="#017367"
                stroke-dasharray="6 4"
                stroke-width="3"
              />
            {/if}
          </svg>
          <!-- Ogni scheda è riconosciuta dal suo uid. data-key espone il numero attuale. Le classi
               descrivono stato, selezione, raggiungibilità e vicinanza. La variabile CSS di colore
               arriva da paint. -->
          {#each visible as n (n.uid)}
            <div
              class="node"
              role="group"
              aria-label={'Nodo §' + n.key}
              class:far={!n.fromStart && numeric(n.key)}
              class:playing={trial}
              class:both={trial &&
                n.uid !== selected &&
                n.incoming.some((i) => i.from === selected) &&
                n.links.some((t) => t.key === picked?.key)}
              class:dim={trial && n.uid !== selected && n.uid !== prev && !nearby.has(n.uid)}
              style:--paint={paint(n, pos[n.uid], colorMode, picked, prev, trial)}
              on:contextmenu|stopPropagation={(e) => contextNode(e, n)}
              on:pointerenter={(e) => tip(e, n)}
              on:pointerleave={tipOut}
              data-key={n.key}
              class:chosen={selected === n.uid}
              class:hot={over === n.uid}
              class:endnode={n.flags.includes('final')}
              class:death={n.flags.includes('death')}
              class:orphan={!n.links.length &&
                !n.flags.some((f) => ['death', 'final'].includes(f)) &&
                numeric(n.key)}
              style:left={pos[n.uid].x + 'px'}
              style:top={pos[n.uid].y + 'px'}
              style:width={W + 'px'}
              style:height={H + 'px'}
              on:pointerdown|stopPropagation={(e) => nodePress(e, n)}
              on:dblclick|stopPropagation={() => {
                if (trial) return
                select(n.uid)
                panel.querySelector('textarea')?.focus()
              }}
            >
              <button
                class="card"
                aria-label={'§' + n.key + ' · ' + sectionName(n) + ' · ' + n.kind}
                on:click={() => (trial ? walkClick(n.uid) : select(n.uid))}
                on:keydown={(e) => {
                  if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
                    e.preventDefault()
                    property(n.uid)
                  }
                  if (e.key === 'Enter' && !trial) select(n.uid, true)
                }}
              >
                <span class="ct"
                  ><b>§{n.key}</b><span
                    >{pos[n.uid].pin ? '◆ ' : ''}{n.flags.includes('fixed') ? 'Fisso · ' : ''}{trial &&
                    n.uid === selected
                      ? 'Sei qui'
                      : trial && prev === n.uid
                        ? 'Da qui'
                        : n.kind}</span
                  ></span
                >
                <span class="excerpt">{sectionName(n)}</span>
                <span class="meta"
                  >{n.group ? n.group.slice(0, 12) + ' · ' : ''}{n.incoming.length}
                  {n.incoming.length === 1 ? 'ingresso' : 'ingressi'} &nbsp; · &nbsp; {n.links.length}
                  {n.links.length === 1 ? 'uscita' : 'uscite'}</span
                >
              </button>
              <!-- Il bottone con i tre punti apre le proprietà anche senza clic destro. Nella stessa
                   vista si può usare Maiusc + F10 sulla scheda selezionata da tastiera. -->
              {#if !trial}
                <button
                  class="info-node"
                  title="Proprietà del nodo"
                  aria-label={'Proprietà di §' + n.key}
                  on:pointerdown|stopPropagation={() => {}}
                  on:click|stopPropagation={() => property(n.uid)}>•••</button
                >
              {/if}
              <!-- Il pallino + avvia lo stesso collegamento del trascinamento destro. In sola
                   lettura o durante una prova il controllo viene nascosto. -->
              {#if !readonly && !trial}
                <button
                  class="port"
                  aria-label={'Collega da §' + n.key}
                  title="Trascina su un nodo o nel vuoto per creare una scelta"
                  on:pointerdown|stopPropagation={(e) => start(e, 'port', n.uid)}
                  on:click={(e) => {
                    if (e.detail === 0) {
                      select(n.uid)
                      tick().then(() => link())
                    }
                  }}>+</button
                >
              {/if}
            </div>
          {/each}
        </div>
        {#if !nodes.length}<div class="empty">
            Doppio clic sulla mappa per creare il primo paragrafo.
          </div>{/if}
      </div>
      {#if filter !== 'all'}
        <button class="filter-reset" on:click={() => filterBy('all')}
          >{filters[filter]} · {visible.length} / {nodes.length} ×</button
        >
      {/if}
      <!-- La minimappa usa le coordinate del grafo. Il rettangolo sovrapposto inverte la traslazione
           e la scala per indicare la zona attualmente inquadrata. -->
      {#if mini && visible.length}
        <div class="mini">
          <svg width="160" height="107" viewBox={bounds.x + ' ' + bounds.y + ' ' + bounds.w + ' ' + bounds.h}>
            {#each visible as n}
              <rect
                role="button"
                aria-label={'Centra §' + n.key}
                tabindex="0"
                on:keydown={(e) => activate(e, () => (trial ? center(n.uid) : select(n.uid, true)))}
                x={pos[n.uid].x}
                y={pos[n.uid].y}
                width={W}
                height={H}
                rx="14"
                fill={selected === n.uid ? '#e4681f' : roleColors[n.kind]}
                on:click={() => (trial ? center(n.uid) : select(n.uid, true))}
              />
            {/each}
            <rect
              x={-tx / zoom}
              y={-ty / zoom}
              width={(board?.clientWidth || 0) / zoom}
              height={(board?.clientHeight || 0) / zoom}
              stroke="#0a3443"
              vector-effect="non-scaling-stroke"
              fill="none"
              pointer-events="none"
            />
          </svg>
        </div>
      {/if}
      <div class="zoombar">
        <button title="Riduci" aria-label="Riduci" on:click={() => scale(0.8)}>−</button><span
          >{Math.round(zoom * 100)}%</span
        >
        <button title="Ingrandisci" aria-label="Ingrandisci" on:click={() => scale(1.25)}>+</button>
        <button id="fit" on:click={() => fit()}>Inquadra</button>
        <button disabled={!picked} on:click={() => center(selected)}>Centra</button>
        <button
          id="focus"
          disabled={!picked}
          aria-pressed={focusMode}
          class:active={focusMode}
          on:click={localView}>{focusMode ? 'Tutto il libro' : 'Solo vicini'}</button
        >
      </div>
      <!-- I totali del libro restano disponibili anche quando la mappa mostra soltanto una selezione
           di scene. -->
      <footer>
        <button id="counts" title="Dettaglio dei conteggi" on:click={() => show('counts')}
          ><b>{total}</b> paragrafi · <b>{nodes.length - total}</b>
          {nodes.length - total === 1 ? 'altro nodo' : 'altri nodi'} · <b>{graph.edges.length}</b>
          {graph.edges.length === 1 ? 'arco' : 'archi'} ·
          <b>{graph.choices}</b>
          {graph.choices === 1 ? 'scelta' : 'scelte'} ⓘ</button
        >
        <span class="legend">● Uscite &nbsp; <em>● Ingressi</em></span>
      </footer>
    </section>
    <!-- Pannello di destra. Nel playtest mostra la prosa semplificata e un pulsante per ogni scelta.
         In modalità scrittura mostra il sorgente originale modificabile. -->
    <aside bind:this={panel} on:pointerdown={() => (searching = false)}>
      {#if trial && picked}
        <div class="row heading"><small>PLAYTEST</small><strong>§{picked.key}</strong></div>
        <h2 class="middle">{picked.title || picked.kind}</h2>
        <div class="story">{picked.prose || 'Nessun testo narrativo.'}</div>
        {#each picked.links as t}
          <button
            class="issue go-link"
            class:bad={!graph.byKey.has(t.key)}
            disabled={!graph.byKey.has(t.key)}
            on:click={() => walk(graph.byKey.get(t.key)?.uid)}
            >{t.hint || 'Continua'} → §{t.key}{!graph.byKey.has(t.key) ? ' · mancante' : ''}</button
          >
        {:else}<p class="endplay">{picked.kind} · Nessuna uscita.</p>{/each}
        <p class="playkey">
          <b>● Sei qui</b><em>● Provenienza</em><span>● Destinazioni</span><i>● Altri ingressi</i>
        </p>
        <p class="muted">Prova dei rinvii. Le condizioni scritte nella prosa restano a cura del lettore.</p>
      {:else if picked}
        <div class="row heading">
          <strong>§{picked.key}</strong><button id="props" on:click={() => picked && property(picked.uid)}
            >Proprietà…</button
          >
        </div>
        <div class="roleline">
          <span style:color={roleColors[picked.kind]}>{picked.kind}</span> · {picked.words} parole · {picked.characters}
          caratteri
        </div>
        <!-- Il titolo modifica un campo del nodo. I pulsanti Fisso, Finale e Morte, invece, agiscono
             sulle righe dei marcatori nel corpo. -->
        <label
          >Titolo<input
            id="name"
            disabled={!!readonly}
            bind:this={editTitle}
            value={picked.title}
            placeholder="Titolo facoltativo"
            on:input={(e) => change('title', e.currentTarget.value, 'title' + selected)}
          /></label
        >
        <div class="chips">
          {#each Object.entries(kinds) as [f, name]}
            <button
              disabled={!!readonly}
              class:active={picked.flags.includes(f)}
              aria-pressed={picked.flags.includes(f)}
              on:click={() => flag(f)}>{name}</button
            >
          {/each}
        </div>
        <!-- Qui si digita la sintassi originale di Magebook. Ogni input aggiorna la bozza.
             L’identificatore del campo unito all’uid raggruppa le battute consecutive per Annulla. -->
        <label
          >Testo e sintassi Magebook <span class="sub">{picked.body.length} car.</span>
          <textarea
            id="body"
            readonly={!!readonly}
            value={picked.body}
            placeholder="Scrivi il paragrafo…"
            on:input={(e) => change('body', e.currentTarget.value, 'body' + selected)}
          ></textarea>
        </label>
        <div class="row middle">
          <h2>Scelte · {picked.links.length}</h2>
          <button id="link" disabled={!!readonly} on:click={() => link()}>＋ Scelta</button>
        </div>
        <!-- Per ciascun rinvio si offre la modifica di quella specifica occorrenza. Se la chiave
             manca e il formato lo consente appare il pulsante di riparazione. -->
        {#each picked.links as t, i}
          <div class="choice">
            {#if !graph.byKey.has(t.key) && !readonly && repairable(t.key)}<button
                class="recover"
                on:click={() => missing(t)}>Crea §{t.key}</button
              >{/if}
            <button class="choose" title={t.raw} disabled={!!readonly} on:click={() => link(t)}
              >{i + 1}. {t.hint || t.raw}</button
            >
            <button
              class="jump"
              disabled={!graph.byKey.has(t.key)}
              title="Vai alla destinazione"
              on:click={() => select(graph.byKey.get(t.key)?.uid, true)}>→ §{t.key}</button
            >
          </div>
        {:else}
          <p class="muted">
            {readonly
              ? 'Nessuna uscita.'
              : 'Trascina il pallino dal nodo verso una destinazione o in uno spazio vuoto.'}
          </p>
        {/each}
        <h2 class="middle">Ingressi · {picked.incoming.length}</h2>
        <!-- Un ingresso conserva l’uid della sorgente. Il clic permette di tornare al paragrafo che
             contiene la scelta. -->
        <div class="chips">
          {#each picked.incoming as entry}
            <button title={entry.t.hint || entry.t.raw} on:click={() => select(entry.from, true)}
              >§{entry.key} ↗</button
            >
          {:else}<span class="muted">Nessun ingresso.</span>{/each}
        </div>
        <button id="remove" class="danger" disabled={!!readonly} on:click={() => show('delete')}
          >Elimina nodo</button
        >
      {:else}
        <h2>Il tuo primo paragrafo</h2>
        <p>Usa «＋ Nodo» per iniziare. Il frontespizio del libro rimarrà intatto.</p>
      {/if}
    </aside>
  </main>
  <!-- L’anteprima è temporanea. La nascondiamo mentre il puntatore sta trascinando e quando c’è una
       finestra interna aperta. -->
  {#if hover && !mode && !drag}
    <div class="hovertip" role="tooltip" style:left={hover.x + 'px'} style:top={hover.y + 'px'}>
      <small>§{hover.n.key} · {hover.n.kind} {hover.n.group ? ' / ' + hover.n.group : ''}</small>
      <b>{hover.n.title || 'Senza titolo'}</b>
      <p>{hover.n.summary.slice(0, 118) || 'Testo da scrivere'}</p>
      <div>{hover.n.words} parole · {hover.n.characters} caratteri</div>
      <div>Ingressi {hover.n.incoming.length} · Uscite {hover.n.links.length}</div>
      <em
        >{hover.n.fromStart ? 'Dal punto iniziale' : 'Fuori percorso'} · {hover.n.canEnd
          ? 'verso un finale'
          : 'senza finale'}</em
      >
    </div>
  {/if}
  {#if notice}<div class="toast" role="status">{notice}</div>{/if}
  <!-- I pannelli condividono sfondo, titolo accessibile, pulsante di chiusura e messaggio d’errore.
       La variabile mode decide quale contenuto mostrare. -->
  {#if mode}
    <div class="veil">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-heading"
        tabindex="-1"
        bind:this={outline}
        class="box"
        class:large={['review', 'props', 'map'].includes(mode)}
      >
        <div class="row">
          <small>GRAPH STUDIO &nbsp; / &nbsp; MAGEBOOK</small><button
            class="square"
            title="Indietro"
            aria-label="Indietro"
            disabled={busy}
            on:click={backdrop}>×</button
          >
        </div>
        <!-- Proprietà del nodo. Le statistiche descrivono il nodo attuale. I nuovi valori sono
             scritti in fields e diventano effettivi solo con saveProps. -->
        {#if mode === 'props' && picked}
          <h2 id="modal-heading">Proprietà del nodo · §{picked.key}</h2>
          <div class="summarybox" style:--tone={roleColors[picked.kind]}>
            <b>{picked.kind}</b> · {picked.fromStart ? 'Raggiungibile' : 'Fuori percorso'} · {picked.canEnd
              ? 'Può arrivare a un finale'
              : 'Nessun finale raggiungibile'}
            <div class="metrics">
              <span
                ><b>{picked.incoming.length}</b>
                {picked.incoming.length === 1 ? 'ingresso' : 'ingressi'}</span
              ><span><b>{picked.links.length}</b> {picked.links.length === 1 ? 'uscita' : 'uscite'}</span
              ><span><b>{picked.words}</b> parole</span><span><b>{picked.characters}</b> caratteri</span>
            </div>
          </div>
          <!-- A sinistra si modificano i dati destinati al libro. Il gruppo accetta sia un nome già
               presente sia un nome nuovo. -->
          <div class="fields">
            <section>
              <h3>Nel manoscritto</h3>
              <label
                >Titolo<input
                  id="prop-title"
                  bind:value={fields.title}
                  disabled={!!readonly}
                  placeholder="Titolo del paragrafo"
                /></label
              >
              <label
                >Gruppo<input
                  id="prop-group"
                  bind:value={fields.group}
                  disabled={!!readonly}
                  list="groups"
                  placeholder="Es. Capitolo II"
                /></label
              >
              <datalist id="groups"
                >{#each groups as g}<option value={g}></option>{/each}</datalist
              >
              <label
                >Esito<select id="prop-ending" disabled={!!readonly} bind:value={fields.ending}>
                  <option value="">Nessun finale</option><option value="final">Finale</option><option
                    value="death">Morte</option
                  >
                </select></label
              >
              <label class="tick"
                ><input type="checkbox" id="prop-fixed" disabled={!!readonly} bind:checked={fields.fixed} /> Blocca
                il numero nel rimescolamento</label
              >
              <label
                >Altri contrassegni<input
                  id="prop-tags"
                  disabled={!!readonly}
                  bind:value={fields.tags}
                  placeholder="es. indizio, revisione"
                /></label
              >
              <label
                >Nota d’autore<input
                  id="prop-note"
                  disabled={!!readonly || fields.notes > 1}
                  bind:value={fields.note}
                  placeholder="Una riga di annotazione"
                /></label
              >
              <p class="muted">
                La nota rimane nel sorgente. Per i numeri usa §2. Magebook può indicizzare [2] anche nelle
                note.
              </p>
            </section>
            <!-- A destra si impostano le preferenze della mappa. Il colore di Auto mostra la tinta
                 del ruolo. Il rombo visibile sulla scheda indica che la posizione è fissata. -->
            <section>
              <h3>Sulla mappa</h3>
              <div class="swatches">
                {#each Object.entries(palette) as [name, color]}
                  <button
                    class:checked={fields.paint === name}
                    style:--swatch={color || roleColors[picked.kind]}
                    data-paint={name}
                    on:click={() => (fields.paint = name)}
                    aria-pressed={fields.paint === name}>{name}</button
                  >
                {/each}
              </div>
              <label class="tick"
                ><input type="checkbox" id="prop-pin" bind:checked={fields.pin} /> Fissa la posizione sulla mappa</label
              >
              <p class="muted">
                Colori e posizione restano nella sessione. Per trasferirli salva a parte il file della mappa.
              </p>
              <h3>Collegamenti</h3>
              <p>
                <b>Da</b>
                {Array.from(new Set(picked.incoming.map((x) => '§' + x.key))).join(', ') || '—'}
              </p>
              <p><b>Verso</b> {picked.links.map((x) => '§' + x.key).join(', ') || '—'}</p>
              <p class="synopsis">{picked.summary || 'Nessun testo'}</p>
              <p class="muted">Conteggio indicativo del testo, escluse le annotazioni.</p>
            </section>
          </div>
          <div class="actions sticky">
            <button on:click={backdrop}>Annulla</button>
            <button class="deep" id="prop-save" on:click={saveProps}>Conferma proprietà</button>
          </div>
        {:else if mode === 'edge' && activeEdge}
          {@const edge = activeEdge}
          {@const source = graph.byId.get(edge.a)}
          {@const destination = graph.byId.get(edge.b)}
          <!-- La direzione dipende dalla coppia origine e arrivo. Invertire i due estremi
               identificherebbe una freccia diversa. -->
          <h2 id="modal-heading">
            Arco · §{source?.key} → §{destination?.key}
          </h2>
          <p>
            <b>{source && sectionName(source)}</b> →
            <b>{destination && sectionName(destination)}</b>
          </p>
          <p class="muted">
            {edge.a === edge.b
              ? 'Ritorno allo stesso nodo.'
              : graph.edges.some((e) => e.a === edge.b && e.b === edge.a)
                ? 'Esiste anche il collegamento inverso.'
                : 'Collegamento a senso unico.'} Premi una scelta per cambiarne testo o destinazione.
          </p>
          <!-- Le voci multiple corrispondono alle singole occorrenze. Passiamo a link il rinvio
               completo, comprensivo della posizione nel testo. -->
          {#each edge.links as t, i}
            <button class="issue edge-choice" disabled={!!readonly} on:click={() => link(t)}
              >{i + 1}. {t.hint || t.raw} · {t.long ? 'esteso' : 'breve'} ↗</button
            >
          {/each}
          <div class="actions">
            <button
              on:click={() => {
                select(edge.b, true)
                backdrop()
              }}>Vai all’arrivo</button
            >
            <button
              class="deep"
              disabled={!!readonly}
              id="edge-add"
              on:click={() => destination && link(null, destination.key)}>＋ Altra scelta</button
            >
          </div>
          <!-- Le preferenze si applicano all’intera freccia. Il pulsante di salvataggio dello stile
               richiama saveArrow senza alterare il corpo della scena. -->
          <section class="edge-style">
            <h3>Aspetto della freccia</h3>
            <div class="swatches">
              {#each Object.entries(palette) as [name, color]}
                <button
                  class:checked={strokePaint === name}
                  style:--swatch={color || '#879ea6'}
                  data-ink={name}
                  on:click={() => (strokePaint = name)}
                  aria-pressed={strokePaint === name}>{name}</button
                >
              {/each}
            </div>
            <label class="tick"
              ><input id="edge-dash" type="checkbox" bind:checked={strokeDash} /> Linea tratteggiata</label
            >
            <p class="muted">
              Lo stile vale per tutte le scelte tra questi due nodi in questa direzione. Salvalo prima di
              modificare una scelta.
            </p>
            <div class="actions">
              <button id="save-arrow" class="deep" on:click={saveArrow}>Salva stile sulla mappa</button>
            </div>
          </section>
        {:else if mode === 'map'}
          <h2 id="modal-heading">Mappa e legenda</h2>
          <!-- La legenda permette sia di cambiare criterio di colorazione sia di filtrare per ruolo.
               Filtrare nasconde alcune schede e lascia intatto il libro. -->
          <div class="fields">
            <section>
              <h3>Colore dei nodi</h3>
              <div class="chips">
                <button class:active={colorMode === 'role'} on:click={() => (colorMode = 'role')}
                  >Per ruolo</button
                >
                <button
                  id="group-color"
                  class:active={colorMode === 'group'}
                  on:click={() => (colorMode = 'group')}>Per gruppo</button
                >
              </div>
              <p class="muted">
                Seleziona un ruolo per filtrare. Il colore manuale prevale sul ruolo. In modalità gruppo
                prevale il gruppo.
              </p>
              <div class="swatches">
                {#each Object.entries(roleColors) as [name, color]}<button
                    style:--swatch={color}
                    on:click={() => filterBy('type', name)}>{name}</button
                  >{/each}
              </div>
              {#if groups.length}<h3>Gruppi</h3>
                <div class="swatches">
                  {#each groups as g}<button
                      style:--swatch={groupColor(g)}
                      on:click={() => filterBy('group', g)}>{g}</button
                    >{/each}
                </div>
              {/if}
            </section>
            <section>
              <h3>Filtri e percorsi {picked ? '· §' + picked.key : ''}</h3>
              <!-- I primi otto filtri hanno pulsanti autonomi. Tipo e gruppo vengono scelti
                   attraverso la legenda e la lista dei gruppi. -->
              {#each Object.entries(filters).slice(0, 8) as [id, name]}<button
                  class="issue filter-button"
                  data-filter={id}
                  on:click={() => filterBy(id)}>{name}</button
                >{/each}
              <label class="tick"
                ><input type="checkbox" id="show-mini" bind:checked={mini} /> Mostra la minimappa</label
              >
            </section>
          </div>
          <p class="muted">
            Il file della mappa contiene solo riferimenti e stili. Importalo sulla stessa versione del libro,
            specialmente dopo un rimescolamento.
          </p>
          <!-- Il pulsante Importa attiva il selettore nascosto. loadLayout verificherà il file
               scelto prima di cambiare la disposizione. -->
          <div class="actions sticky">
            <button id="export-map" on:click={saveLayout}>Esporta mappa</button>
            <button on:click={() => fileMap.click()}>Importa mappa</button>
            <input
              type="file"
              id="import-map"
              hidden
              accept=".json"
              bind:this={fileMap}
              on:change={loadLayout}
            />
            <button class="deep" on:click={backdrop}>Torna al libro</button>
          </div>
        {:else if mode === 'place'}
          <!-- Il clic sullo sfondo ha già memorizzato la posizione in menuPoint. Il nuovo nodo viene
               collocato vicino a quel punto. -->
          <h2 id="modal-heading">Azioni sulla mappa</h2>
          <button
            class="issue"
            id="place-node"
            disabled={!!readonly}
            on:click={() => {
              backdrop()
              create(menuPoint)
            }}>Nuovo nodo in questo punto</button
          >
          <button class="issue" on:click={() => show('map')}>Filtri, gruppi e colori</button>
          <button
            class="issue"
            on:click={() => {
              fit()
              backdrop()
            }}>Inquadra la mappa</button
          >
        {:else if mode === 'link' && choice && picked}
          <h2 id="modal-heading">{choice.token ? 'Modifica scelta' : 'Nuova scelta'} · §{picked.key}</h2>
          <!-- Il modulo blocca l’invio HTML tradizionale, che ricaricherebbe la pagina. La conferma
               manda i dati a saveLink e mantiene la bozza aperta. -->
          <form on:submit|preventDefault={() => saveLink()}>
            <label
              >Testo della scelta<input
                id="label"
                bind:this={firstInput}
                bind:value={label}
                placeholder={base.short ? 'Lascia vuoto per il rinvio breve' : 'Es. Entra nella grotta'}
              /></label
            >
            <!-- Un rilascio sul vuoto propone una nuova scena. Negli altri casi si seleziona la
                 destinazione fra tutti i nodi del libro, anche quelli nascosti dal filtro. -->
            {#if choice.add}<p>Verrà creato un nuovo paragrafo §{choice.add.key} nel punto indicato.</p>
            {:else}
              <label
                >Destinazione<select id="dest" bind:value={dest}>
                  <option value="">Scegli un paragrafo…</option>
                  {#each graph.list as n}<option value={n.key}
                      >§{n.key} · {sectionName(n).slice(0, 55)}</option
                    >{/each}
                </select></label
              >
            {/if}
            {#if choice.token}
              <p>
                Rinvio selezionato <code>{choice.token.raw}</code>. Il testo esterno al rinvio rimarrà nel
                paragrafo anche se togli il collegamento.
              </p>
            {/if}
            <div class="actions">
              {#if choice.token}<button
                  type="button"
                  class="danger"
                  id="unlink"
                  on:click={() => saveLink(true)}>Togli rinvio</button
                >{/if}
              <button type="submit" class="deep" id="save-link" disabled={!target && !choice.add}
                >Conferma scelta</button
              >
            </div>
          </form>
        {:else if mode === 'review'}
          <!-- La revisione separa gli errori bloccanti dagli avvisi. Le verifiche di sessione e la
               rilettura nativa si ripetono all’applicazione. -->
          <h2 id="modal-heading">Controlla le modifiche</h2>
          <p>
            Rilettura con l’indice di Magebook e copia locale prima della scrittura. Usa <b>File → Salva</b> dopo
            aver applicato la bozza.
          </p>
          {#each graph.errors as err}<p class="bad">{err[1]}</p>{/each}
          {#if graph.warnings.length}<details>
              <summary>{graph.warnings.length} avvisi da esaminare</summary>{#each graph.warnings as w}<p>
                  {w[1]}
                </p>{/each}
            </details>{/if}
          <!-- Una differenza può avere solo il prima, solo il dopo oppure entrambi. I blocchi
               testuali restano confrontabili anche per una semplice variazione del numero. -->
          <div class="deltas">
            {#each changes as d, i}
              <details open={i === 0}>
                <summary
                  >{!d.after ? 'Eliminato' : !d.before ? 'Nuovo' : 'Modificato'} · §{d.before?.key ??
                    d.after?.key}{d.before && d.after && d.before.key !== d.after.key
                    ? ' → §' + d.after.key
                    : ''}</summary
                >
                <div class="compare">
                  <div>
                    <b>Prima</b>
                    <pre>{d.before ? chunk(d.before) : '—'}</pre>
                  </div>
                  <div>
                    <b>Bozza</b>
                    <pre>{d.after ? chunk(d.after) : '—'}</pre>
                  </div>
                </div>
              </details>
            {/each}
          </div>
          <!-- Solo il pulsante di applicazione chiama apply. L’assenza di modifiche o la presenza di
               errori lo disabilita. -->
          <div class="actions sticky">
            <button disabled={busy} on:click={() => download(encode(base, nodes), 'bozza')}
              >Scarica bozza</button
            >
            <button
              id="apply"
              class="deep"
              disabled={busy || !!graph.errors.length || !dirty}
              on:click={apply}>{busy ? 'Verifica…' : 'Applica a Magebook'}</button
            >
          </div>
        {:else if mode === 'counts'}
          <!-- Due voci dirette alla stessa destinazione danno una freccia e due scelte. Il dettaglio
               separa le sezioni introduttive dai paragrafi numerici. -->
          <h2 id="modal-heading">Come si contano le scelte</h2>
          <p>
            Un arco riunisce tutte le scelte che partono dallo stesso nodo e portano alla stessa destinazione.
          </p>
          <p id="numeric-stats">
            <b>Da {total} paragrafi numerici</b> · {numericEdges} archi · {numericChoices} scelte
          </p>
          <p>
            Da altri nodi, incluse le sezioni introduttive · {graph.edges.length - numericEdges} archi · {graph.choices -
              numericChoices} scelte
          </p>
          <p>
            Il totale in basso riguarda il libro intero. I rinvii senza destinazione contano come scelte ma
            non disegnano archi.
          </p>
        {:else if mode === 'checks'}
          <h2 id="modal-heading">Controlli del grafo</h2>
          <p>
            Le destinazioni mancanti e le chiavi duplicate bloccano l’applicazione. Gli avvisi richiedono una
            valutazione editoriale.
          </p>
          <!-- Il primo campo di ogni diagnosi è l’uid da raggiungere. Il secondo è il messaggio
               leggibile dall’autore. -->
          {#each [...graph.errors, ...graph.warnings] as entry}
            <button
              class="issue"
              on:click={() => {
                select(entry[0], true)
                backdrop()
              }}>{entry[1]} ↗</button
            >
          {:else}<p>Nessun problema rilevato dai controlli disponibili.</p>{/each}
        {:else if mode === 'tools'}
          <!-- Ridisporre usa reposition e conserva le posizioni fissate. I comandi per scaricare la
               bozza corrente e la copia precedente leggono due sorgenti differenti. -->
          <h2 id="modal-heading">Strumenti</h2>
          <button
            class="issue"
            id="arrange"
            on:click={() => {
              pos = reposition(graph, pos)
              remember()
              fit()
              backdrop()
            }}>Ridisponi la mappa per livelli</button
          >
          <button class="issue" id="shuffle" disabled={!!readonly} on:click={() => show('mix')}
            >Rimescola la numerazione…</button
          >
          <button class="issue" on:click={() => download(base.text, 'originale')}
            >Scarica il manoscritto all’apertura</button
          >
          <button class="issue" disabled={!dirty} on:click={() => download(encode(base, nodes), 'bozza')}
            >Scarica la bozza senza applicarla</button
          >
          <button
            class="issue"
            id="backup"
            disabled={!backup}
            on:click={() => backup && download(backup.text, 'precedente')}
            >Scarica la copia precedente {backup
              ? ' · ' + new Date(backup.time).toLocaleString('it-IT')
              : ''}</button
          >
        {:else if mode === 'mix'}
          <!-- La conferma qui modifica soltanto la bozza. Per trasferirla serve ancora la revisione
               finale. -->
          <h2 id="modal-heading">Rimescola i numeri</h2>
          <p>
            Restano al loro posto il §1, i paragrafi fissi e le chiavi non numeriche. Le scelte riconosciute
            seguono i nodi.
          </p>
          <p>
            Controlla a mano i numeri citati nella prosa, le formule e le condizioni. Puoi annullare il
            rimescolamento nella bozza.
          </p>
          <div class="actions"><button id="mix" class="deep" on:click={mix}>Rimescola in bozza</button></div>
        {:else if mode === 'delete' && picked}
          <h2 id="modal-heading">Elimina §{picked.key}</h2>
          <!-- Prima di mostrare la conferma di eliminazione spieghiamo all’autore eventuali blocchi
               e ingressi da correggere. -->
          {#if picked.flags.includes('fixed')}<p>
              Togli il contrassegno «Fisso» prima di eliminare questo paragrafo.
            </p>
          {:else if picked.incoming.some((it) => it.from !== selected)}
            <p>Reindirizza o rimuovi prima le scelte che portano qui.</p>
            {#each picked.incoming.filter((it) => it.from !== selected) as input}
              <button
                class="issue"
                on:click={() => {
                  select(input.from, true)
                  backdrop()
                }}>§{input.key} · {input.t.hint || input.t.raw}</button
              >
            {/each}
          {:else}
            <p>Il paragrafo, i suoi marcatori e le scelte in uscita saranno eliminati dalla bozza.</p>
            <button class="danger" id="delete-confirm" on:click={erase}>Elimina dalla bozza</button>
          {/if}
        {:else if mode === 'exit'}
          <!-- Scarta abbandona le modifiche testuali in memoria. Le preferenze visive già salvate
               sono indipendenti dalla bozza. -->
          <h2 id="modal-heading">La bozza ha modifiche in sospeso</h2>
          <p>Se esci adesso, perderai le modifiche al testo e alle scelte fatte nel grafo.</p>
          <div class="actions">
            <button id="discard" class="danger" on:click={() => finish(false)}>Scarta bozza</button><button
              class="deep"
              on:click={() => show('review')}>Rivedi</button
            >
          </div>
        {:else}
          <!-- Ultimo pannello, la guida rapida. Tenere questi suggerimenti allineati ai gesti
               effettivamente riconosciuti da nodePress, move ed end. -->
          <h2 id="modal-heading">Scrivere nel grafo</h2>
          <p>
            <b>Tasto destro.</b> Su un nodo mostra le proprietà, su una freccia le scelte, sullo sfondo le azioni.
            Trascina col destro da un nodo per collegarlo. Il pulsante Proprietà consente le stesse modifiche senza
            mouse.
          </p>
          <p>
            <b>Mappa.</b> Filtra per gruppo, risali agli ingressi e verifica quali finali si raggiungono. Le frecce
            personalizzate mantengono il loro colore in modifica. Durante il playtest prevalgono i colori del percorso.
            La partenza è il §1 se esiste, altrimenti il primo nodo numerico o il primo nodo disponibile. La minimappa
            permette di selezionare un nodo.
          </p>
          <p>
            <b>Playtest.</b> Parti dalla selezione, segui le scelte o torna indietro. Durante la prova la scrittura
            è sospesa.
          </p>
          <p>
            <b>Nodi.</b> Doppio clic sullo sfondo per creare un paragrafo. Seleziona un nodo per scriverne il testo.
            I marcatori e le note fanno parte del testo nativo.
          </p>
          <p>
            <b>Scelte.</b> Trascina il pallino su una destinazione, oppure nel vuoto per crearla. Ogni scelta resta
            distinta anche quando la freccia è condivisa. Seleziona una scelta a destra per modificarla.
          </p>
          <p>
            <b>Mappa.</b> Trascina lo sfondo per scorrere e usa la rotella per lo zoom. Le posizioni sono locali
            al browser. «Solo vicini» isola il nodo selezionato con gli ingressi e le uscite. «Inquadra» adatta
            la vista.
          </p>
          <p>
            <b>Salvataggio.</b> Ctrl+S apre il confronto. Dopo «Applica» usa File → Salva o Ctrl+Z nell’editor
            principale per annullare l’intera operazione.
          </p>
          <p>
            In «Strumenti» trovi la copia precedente della sessione. Viene conservata una copia per ciascuna
            delle ultime 20 sessioni modificate in questo browser.
          </p>
          <button class="deep" on:click={() => show('tools')}>Apri strumenti</button>
        {/if}
        {#if failure}<p class="bad" role="alert">{failure}</p>{/if}
      </section>
    </div>
  {/if}
</div>
