<script>
  // 02 · Il piccolo pannello che avvia il grafo
  // In un file Svelte la parte script gestisce dati e azioni. Sotto trovi il modello HTML e infine
  // le regole grafiche locali. Il grafo a tutto schermo vive in Workspace.svelte.
  import { onDestroy } from 'svelte'
  import { nullUntilLoaded } from '../../../javascript/store'
  // Magebook passa quattro valori al componente. tab identifica la scheda attiva, w è la larghezza
  // del pannello, store fornisce l’editor e il libro, isResizing indica che il divisore si sta
  // muovendo.
  /** @type {string} */
  export let tab
  /** @type {number} */
  export let w
  /** @type {typeof import('../../../javascript/store').store} */
  export let store
  /** @type {boolean} */
  export let isResizing
  // active conserva la finestra aperta, loading segnala il caricamento ed error contiene un
  // eventuale messaggio. applied indica se la bozza è stata applicata. La copia del testo risiede in
  // IndexedDB.
  /** @type {ReturnType<typeof import('./mount.js').openGraph> | null} */
  let active = null
  let loading = false
  let error = ''
  let applied = false
  let alive = true
  // Il pannello può sparire mentre si attende il caricamento. alive impedisce a una risposta
  // tardiva di riaprire la finestra. Il punto interrogativo in active?.destroy() evita di chiamare
  // il metodo quando manca la finestra.
  onDestroy(() => {
    alive = false
    active?.destroy()
  })
  // launch parte dal pulsante. Due clic ravvicinati devono aprire una sola finestra.
  async function launch() {
    if (active || loading) return
    error = ''
    loading = true
    try {
      // import() carica la parte più pesante solo su richiesta. A ogni await il browser può
      // gestire altri eventi. Per questo controlliamo alive dopo entrambe le attese.
      const { openGraph } = await import('./mount.js')
      const host = await store
      if (alive)
        // openGraph restituisce un oggetto con il metodo destroy. Alla chiusura esegue la funzione
        // passata come secondo argomento e libera active per il prossimo clic.
        active = openGraph(host, (changed) => {
          active = null
          applied = changed
        })
    } catch (e) {
      // Se il caricamento fallisce, mostra l’errore. finally spegne l’indicatore anche dopo un
      // errore e permette di riprovare.
      error = e instanceof Error ? e.message : String(e)
    } finally {
      loading = false
    }
  }
</script>

<!-- La condizione Svelte mostra il contenuto solo nella scheda scelta e con spazio sufficiente. -->
{#if tab === 'graphStudio' && w > 28}
  <section class="start" data-gs="launch">
    <div class="brand">MAGEBOOK / GRAPH STUDIO · 0.2.1</div>
    <h2>Grafo delle scelte</h2>
    <p>Scrivi i paragrafi e collega i percorsi. Con il tasto destro apri le proprietà di nodi e frecce.</p>
    <!-- Il prefisso $ legge il valore aggiornato dello store. Il pulsante rimane disattivato finché
         manca il libro, mentre si ridimensiona il pannello o durante l’apertura. -->
    <button id="gs-open" disabled={loading || isResizing || !$nullUntilLoaded.book} on:click={launch}>
      {loading ? 'Caricamento…' : 'Apri il grafo'} <span aria-hidden="true">↗</span>
    </button>
    <!-- L’avviso ricorda il secondo passaggio. Per ottenere il file su disco serve File → Salva. -->
    {#if applied}
      <p role="status">
        Modifiche applicate. Usa <b>File → Salva</b> per scaricare il libro. Per tornare indietro premi Ctrl+Z
        nell’editor.
      </p>
    {/if}
    {#if error}<p role="alert">{error}</p>{/if}
    <details>
      <summary>Come funziona</summary>
      <p>Trascina un nodo per spostarlo. Trascina il pallino sul bordo inferiore per creare una scelta.</p>
      <p>
        Per trasferire la disposizione e i colori usa Mappa → Esporta mappa. L’ultima copia del manoscritto
        prima dell’applicazione è disponibile nel grafo della stessa sessione.
      </p>
    </details>
  </section>
{/if}

<!-- Questi stili riguardano il pannello di avvio. Per schede, frecce e finestre del grafo vedi
     screen.css. -->
<style>
  .start {
    margin: 12px 12px 12px 18px;
    background: #fcfcf8;
    color: #182f39;
    padding: 22px;
    border-radius: 12px;
    font: 15px/1.5 system-ui;
    min-width: 170px;
    overflow-wrap: anywhere;
  }
  .brand {
    font-size: 11px;
    letter-spacing: 1px;
    color: #0c7467;
    font-weight: 700;
  }
  .start h2 {
    font:
      600 26px/1.2 Georgia,
      serif;
    margin: 13px 0;
  }
  .start button {
    display: flex;
    justify-content: space-between;
    margin: 20px 0;
    background: #09695e;
    padding: 12px 16px;
    color: white;
    font-weight: 650;
    border-radius: 7px;
    cursor: pointer;
    width: 100%;
    height: auto;
  }
  .start button:disabled {
    opacity: 0.55;
  }
  .start summary {
    cursor: pointer;
    color: #09695e;
    font-weight: 600;
  }
  .start p {
    margin: 12px 0;
  }
</style>
