# Magebook Graph Studio · 0.2.1

Estensione nativa per l’editor web di Magebook 1.2.19. Interfaccia italiana, scheda «Grafo» o «Graph» secondo la lingua dell’editor.

## Integrazione

Metti questa directory in src/plugins/graph-studio nel progetto Magebook. La posizione finale del punto di ingresso deve essere src/plugins/graph-studio/src/main.js. Il caricatore Vite rileva la cartella all’avvio. Ferma e riavvia Vite dopo averla aggiunta. Per escluderla rinomina la directory in disabled-graph-studio e ricompila.

Dalla radice del progetto con il lockfile della versione di riferimento esegui questi comandi in una copia di sviluppo.

~~~sh
npm ci --ignore-scripts --no-audit --no-fund
npx --no-install vitest run --threads=false plugins/graph-studio tests/book-utils.test.mjs
npx --no-install vite build
npm run preview
~~~

Il primo comando imposta nuovamente node_modules. In una copia già predisposta con le dipendenze corrette puoi partire dai test. La build web viene scritta in editor/. Il plugin usa Svelte, CodeMirror, gli store locali e Dexie già presenti nel progetto. Nessun aggiornamento del lockfile. L’API Node e l’estensione VS Code sono fuori dal perimetro di questa build.

## Mappa del codice

| File | Responsabilità |
| --- | --- |
| src/main.js | Registra la scheda mediante pluginPanel.extend e le due etichette con svelte-i18n. |
| src/Widget.svelte | Mostra il pulsante nel pannello e importa il grafo su richiesta. |
| src/mount.js | Crea una finestra modale nativa con Shadow DOM. Ripristina il focus alla chiusura. |
| src/host.js | Legge il libro corrente, controlla sessione e blocco, salva la copia precedente, esegue una transazione CodeMirror isolata dalla cronologia adiacente. |
| src/model.mjs | Gestisce il testo nativo, le singole occorrenze dei rinvii, la validazione, la rinumerazione e le porzioni da sostituire. |
| src/analysis.mjs | Classifica i nodi, calcola percorsi, gestisce campi, filtri e colori. |
| src/layout.mjs | Calcola livelli e curve. Salva e rilegge coordinate, posizioni fisse e stili per sessione e per file. |
| src/Workspace.svelte | Gestisce interazioni, bozza, annullamento, ricerca, controlli e confronto. |
| src/screen.css | Contiene lo stile della finestra. |
| tests/model.test.mjs | Confronta il modello con indexBook della versione ospitante. |
| tests/properties.test.mjs | Esercita proprietà, persistenza della mappa e analisi dei collegamenti. |

## Contratto con Magebook

1. Il widget riceve store dal componente PluginPanel. Quando l’autore apre il grafo, conserva il testo di partenza e l’indice del documento. Il campo lines.textStart indica la riga dell’intestazione. Il campo lines.start può includere spaziature precedenti.
2. Ogni nodo ha un’identità temporanea distinta dalla chiave. Il modello mantiene le porzioni originali di frontespizio, intestazioni e corpi. Le posizioni delle occorrenze sono indici UTF-16. Si separano i rinvii brevi ed estesi usando le regole del parser di Magebook 1.2.19, compresa disableShortLinks. Due scelte con uguale destinazione restano due occorrenze anche se l’indice le aggrega.
3. Il comando di applicazione controlla chiavi, numero dei capitoli, titoli e insieme delle destinazioni contro indexBook. Il testo completo viene confrontato con la futura transazione e con la rilettura dallo store. I blocchi testuali invariati fungono da punti di riferimento.
4. Subito prima della scrittura vengono ricontrollati testo, sessione locale e blocco. La transazione usa isolateHistory del modulo history di Magebook. Dopo un’applicazione riuscita, Ctrl+Z nell’editor principale annulla in blocco. Ogni riapertura legge di nuovo il manoscritto corrente.
5. La chiave locale magebook.graph.v2 usa la sessione. I colori sono facoltativi. Il formato magebook.graph.2 memorizza titolo, autore e chiavi dei nodi insieme a coordinate, pin e linee. Le frecce sono identificate dalla coppia ordinata di chiavi. In una bozza gli stili seguono l’identità interna durante il rimescolamento. Al salvataggio si usano le chiavi aggiornate. Le vecchie mappe v1 non vengono importate automaticamente.
6. Il database IndexedDB magebook-graph-studio conserva una versione precedente per sessione e fino a 20 sessioni. La copia si scarica da Strumenti prima di perdere la sessione. Se la copia fallisce, l’applicazione si ferma. La bozza resta in memoria fino all’applicazione o allo scarto. Il comando «Scarica bozza» produce una copia anche in presenza di errori. Controllala prima di usarla.

## Confini di compatibilità

- Scrittura prevista nel browser con sessione locale, documento completo e formato Magebook. Vista consultabile per i progetti con studioBridge o flag-gbs25, per le sessioni Firebase e per gli ambienti contrassegnati come VS Code. Per questi ultimi due ambienti è presente la protezione nel codice, senza collaudo di integrazione dedicato.
- I paragrafi si scrivono in sintassi nativa. Il corpo comprende note e marcatori. L’autore può modificarli liberamente nel campo di testo. Eliminare un rinvio breve rimuove il token selezionato e lascia inalterata la frase circostante. I numeri scritti nella prosa o in formule richiedono revisione dopo il rimescolamento.
- La ricerca in avanti parte da §1, altrimenti dal primo numero canonico o dal primo nodo. Quella inversa parte dai marcatori final e death. I cicli isolati vengono segnalati. Una condizione dentro la prosa richiede una verifica umana.
- L’identità verificata riguarda la stringa dell’editor. Le trasformazioni esterne di codifica o di fine riga all’apertura di un file avvengono prima della lettura del plugin.
- Per un’integrazione stabile conviene esporre dall’host una funzione per le occorrenze dei collegamenti, l’identità persistente del libro e il controllo del possesso della sessione. La versione 0.2.1 dipende dalle convenzioni interne del commit esaminato.

## Indicazioni per la manutenzione

Le note delimitate da accenti gravi vengono mascherate mantenendo gli indici UTF-16. Il grafo considera solo le scelte leggibili. La verifica della transazione tiene conto anche dell’indice nativo, che può riconoscere rinvii nelle annotazioni. L’autore vede un avviso quando i conteggi divergono. Esaminare a mano il Markdown inconsueto, in particolare blocchi di codice con delimitatori annidati o escape.

Il controllo preventivo dello spazio è una stima. Dopo la transazione viene controllata la sessione salvata. Se la rilettura manca, viene tentato lo scaricamento di una copia di recupero con avviso. Il salvataggio esplicito del file resta importante.

Gli stili vengono memorizzati separatamente. La cronologia della bozza riguarda il contenuto. Scartare la bozza può lasciare preferenze visive già salvate. Cambiare l’identità del file, rinumerare dall’esterno o aprire una copia omonima può richiedere una nuova esportazione. L’importazione verifica titolo, autore, numero e chiavi dei nodi, senza certificare l’identità del testo.

La patch aggiunge l’intera cartella su Magebook pulito. Per sostituire la 0.1.0 conservare una copia di quella cartella fuori da src/plugins, quindi sostituirla integralmente. Non lasciare attive due copie dello stesso plugin.
