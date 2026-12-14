# Revisione del plugin · 0.2.0 commentata e 0.2.1

14 dicembre 2026 · Magebook web 1.2.19 · Verifiche locali su Linux

## Esito della ricerca di residui

Nel codice di Graph Studio esaminato non sono emersi prompt di sviluppo, attribuzioni automatiche a generatori, riferimenti a provider di IA, percorsi privati del banco di lavoro o chiamate dirette a servizi di generazione. I commenti didattici in italiano sono stati mantenuti su richiesta dell’autore. La loro frequenza è una scelta editoriale. L’origine umana o automatica di una porzione di codice non si può dedurre con certezza da questi controlli.

Il controllo ha riguardato i file indicati negli inventari perimetro-020.json e perimetro-021.json. Sono stati cercati nomi di strumenti, marcatori di conversazione, percorsi temporanei, caratteri di controllo, istruzioni di debug, richieste dirette in rete, esclusioni dei controlli e note di lavoro. I nomi brevi nella prova compilata sono stati esaminati nel loro contesto. Le dipendenze dell’editor conservano le proprie funzioni, comprese quelle di rete. Durante il percorso locale di tastiera.py il banco non ha registrato tentativi di richieste esterne. Questo risultato copre il percorso eseguito. Non costituisce una certificazione di sicurezza dell’intera applicazione.

| Riscontro nella 0.2.0 | Interpretazione e intervento |
| --- | --- |
| AI e IA nell’HTML portatile | Fra le corrispondenze ci sono identificatori abbreviati, fra cui la proprietà readOnly di CodeMirror, e una tabella di dati incorporata. Nessun collegamento osservato con modelli generativi. |
| window.prompt nella libreria Viz | Comando di input del browser già presente in src/public/viz/viz-standalone.js. |
| TODO nell’HTML compilato | Costanti di elenco di Firepad ed esempio editoriale in src/localizations/en.toml della versione ospitante. |
| todo in analysis.mjs | Lista di nodi da visitare. Rinominata pending. |
| Import e parametri superflui | Rimossi arrange dalla finestra del grafo, rmSync dallo strumento portatile, time e hashlib dai due script in cui risultavano inutilizzati. Eliminato il parametro base da coordinates e aggiornato il suo chiamante. Il formato della chiave di sessione è invariato. |
| Calcolo del riepilogo del paragrafo | Il modello calcolava una prima sintesi subito sostituita da classify. Rimane il calcolo usato dall’interfaccia. |
| lastBackup nel pannello iniziale | Indicava se era stata applicata la bozza. Ora si chiama applied. La copia del testo continua a essere gestita da IndexedDB. |
| Modalità di prova fissa | In verifica.py la modalità ridotta era irraggiungibile. Rimossi i relativi rami e una stampa di diagnostica della pagina. |

## Riscontro funzionale con Esc

Nel file di prova della 0.2.0, modificando il testo e premendo Esc tre volte, la finestra scompariva in entrambi i browser. La bozza diventava inaccessibile nell’interfaccia. Il manoscritto in Magebook restava invariato. Il test non dimostra una cancellazione fisica dei dati. Vedi esc-020.json.

In mount.js la 0.2.1 gestisce Esc alla pressione del tasto, impedisce la chiusura predefinita e affida la scelta a dismiss. Le ripetizioni automatiche del tasto sono ignorate. Per le altre richieste di chiusura rimane il gestore nativo cancel. Dopo otto pressioni alternate la conferma si apre e si chiude mentre il testo in bozza resta accessibile. Vedi esc-021.json.

## Controllo statico

Stesso commit, stesso lockfile e stessa configurazione TypeScript. Comando eseguito dalla radice del progetto con le dipendenze installate.

~~~sh
npx --no-install svelte-check --tsconfig ./tsconfig.json --output machine
~~~

| Progetto | Errori complessivi | Avvisi complessivi | Errori nel plugin | Avvisi nel plugin |
| --- | ---: | ---: | ---: | ---: |
| Magebook di riferimento | 1.111 | 8 | — | — |
| Con Graph Studio 0.2.0 | 1.566 | 15 | 455 | 7 |
| Con Graph Studio 0.2.1 | 1.111 | 8 | 0 | 0 |

Il comando sull’intero progetto restituisce ancora esito negativo. Le segnalazioni sono state confrontate per gravità, percorso, posizione e testo, comprese le ripetizioni. Quelle della 0.2.1 coincidono con il riferimento senza plugin. I 455 errori erano in gran parte legati alla mancanza di tipi espliciti. Questo conteggio non equivale a 455 malfunzionamenti durante l’uso.

La revisione aggiunge graph.d.ts, annotazioni JSDoc, controlli per i valori mancanti e le operazioni da tastiera sugli elementi SVG. Nessuna esclusione locale del controllo è stata aggiunta. Anche con noUnusedLocals e noUnusedParameters attivi in una configurazione di prova separata non risultano segnalazioni nella cartella del plugin. I controlli Python eseguiti con Ruff sono passati. Le prove da tastiera non coprono tutte le tecnologie assistive. Dettagli in analisi-statica.json.

## Prove ripetute sulla 0.2.1

| Controllo | Chromium 158.0.8127.0 | Firefox 153.0 |
| --- | ---: | ---: |
| Interfaccia web, Faro e riapertura con Magebook privo del plugin | 37/37 | 37/37 |
| HTML portatile, Faro | 36/36 | 36/36 |
| Scenari aggiuntivi sulla build web | 20/20 | 20/20 |
| Scenari aggiuntivi sull’HTML portatile | 20/20 | 20/20 |
| Guida, mappa, proprietà e applicazione | Superata | Superata |
| Proprietà con Maiusc+F10, attivazione di frecce e minimappa con Invio e Spazio | Superata | Superata |
| Bozza accessibile dopo otto pressioni di Esc | Superata | Superata |
| Lettore del codice, 11 percorsi | 81/81 | 81/81 |

Vitest ha superato 82 prove, di cui 34 sul modello, 27 sulle proprietà e 21 su book-utils di Magebook. Gli scenari eseguiti su più ambienti si sovrappongono e sono riportati separatamente. I rapporti dei browser e gli esiti sono in questa cartella.

Il confronto sintetico tra le due versioni ha riprodotto 112 grafi e 112 esportazioni e importazioni di mappa, 1.120 confronti dei filtri e 76 confronti del rimescolamento, con un massimo di 2.000 nodi. I risultati coincidono. La prova è ripetibile con collaudo/differenze.mjs. I 2.000 nodi riguardano il modello in memoria, senza una misura di prestazioni dell’interfaccia.

## Build e limiti

Le due patch applicate alle rispettive basi ricostruiscono la stessa cartella del plugin. Una seconda compilazione dalla patch completa, nello stesso ambiente Node 24.24.0 con le stesse dipendenze installate, ha prodotto gli stessi 29 file web e lo stesso HTML portatile della 0.2.1. SHA-256 dell’HTML di prova 0.2.1 — `1327a19856b44f9a998350faafb8926c132fc9c4440962c8695d69fac487cf5d`. I file web si verificano tramite SHA256-web.txt dalla radice del progetto compilato.

Non sono state ripetute le prove sui manoscritti privati RevChat. Le impronte in campioni-storici.json servono solo a riconoscere i campioni originali. Restano da verificare Windows, il ramo di integrazione del manutentore e le versioni di Magebook diverse dal commit di riferimento.
