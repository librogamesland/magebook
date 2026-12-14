# Ripetere le verifiche di interfaccia

Eseguire da questa cartella con Python 3.12 e Playwright. Ogni avvio produce due file qa-*.json nella cartella corrente. Usare directory diverse o conservare i risultati prima dell’esecuzione successiva.

~~~sh
python -m pip install playwright==1.62.0
python -m playwright install chromium firefox
python verifica.py ../Magebook_Graph_Studio_0_2_1_Prova.html
~~~

Per il sito compilato, passare come argomento la cartella che contiene index.html. Lo script serve in locale i file di quella directory su una porta libera. Le richieste ai servizi esterni sono bloccate. Se necessario, la variabile CHROME identifica l’eseguibile Chromium disponibile sul sistema.

~~~sh
python verifica.py /percorso/alla/copia/editor
~~~

Il campione Faro.magebook è sufficiente per i controlli comuni. Per verificare l’interoperabilità, collocare in vanilla/ sotto la copia di editor/ una seconda build del medesimo commit compilato prima di aggiungere Graph Studio. Lo script la rileva ed effettua la riapertura di controllo del file appena salvato. Usare una directory di prova e preservare la build originale.

Le prove opzionali sui manoscritti richiedono nella directory di esecuzione i file rev35-bridge.magebook, rev35-native.magebook, rev42-bridge.magebook e rev42-native.magebook. Questi file non sono distribuiti. Per riprodurre le stesse condizioni servono le stesse copie identificate nei JSON. Le varianti bridge sono esportazioni da Gamebook Studio RC25.0. Le varianti native sono copie sintetiche di lavoro prive delle righe riservate studioStart, studioNumeric, studioBridge e flag-gbs25. Questa trasformazione è stata eseguita solo sui campioni temporanei di collaudo. Non usarla sui progetti da reimportare in Gamebook Studio.

Il banco esegue le interazioni tramite l’interfaccia e legge lo stato nativo per i confronti. In due prove simula rispettivamente una modifica esterna e un errore nello spazio di archiviazione del backup. Opera su profili temporanei. Gli scenari facoltativi vengono saltati quando mancano i campioni. Controllare i nomi degli esiti nel JSON prima di confrontare i totali.

## Prove aggiuntive per la 0.2.1

Il comando controlli.py produce un JSON di osservazioni su due browser. Il comando accetta.py controlla gli esiti e verifica l’assenza di eccezioni nei venti scenari. Una sessione web pulita usa l’esempio predefinito di Magebook 1.2.19 con il rinvio segnaposto. Il profilo HTML usa il libro dimostrativo completo. In accetta.py il parametro web oppure html seleziona il criterio corretto.

~~~sh
python controlli.py ../Magebook_Graph_Studio_0_2_1_Prova.html esiti-html.json
python accetta.py html esiti-html.json
python controlli.py /percorso/alla/copia/editor esiti-web.json
python accetta.py web esiti-web.json
~~~

Per isolare un solo caso aggiungi il nome dopo il nome del JSON, per esempio arrow, properties, edge, play o notes. In questo caso controlla manualmente gli esiti del sottoinsieme. Usa i profili temporanei generati dallo script. La prova quota riempie intenzionalmente quasi tutto lo spazio locale di un profilo temporaneo.

## Confronto opzionale sui due campioni RevChat

Usa i file nativi con la stessa impronta riportata in rapporti/campioni-storici.json. In una cartella di lavoro colloca confronta.mjs accanto a magebook-main/ e QA/. In magebook-main/ servono i sorgenti di riferimento con il plugin e le dipendenze. In QA/ servono rev35-native.magebook e rev42-native.magebook. Dalla cartella di lavoro esegui quanto segue.

~~~sh
magebook-main/node_modules/.bin/esbuild confronta.mjs --bundle --platform=node --outfile=confronta.cjs
cd magebook-main
node ../confronta.cjs
~~~

Il confronto è specifico per i collegamenti numerici brevi di questi due manoscritti. La firma usa i corpi privati dei numeri dei rinvii e degli a capo finali. Le destinazioni vengono confrontate attraverso la firma dei rispettivi corpi, in ordine e con le ripetizioni. I titoli, il frontespizio e le posizioni fisse hanno controlli dedicati. I risultati riguardano il modello e le transazioni pianificate. Le prove nell’editor vengono eseguite separatamente da verifica.py.

## Controlli della revisione

Dalla cartella collaudo eseguire i comandi seguenti senza l’opzione -O di Python. Usare una directory distinta per gli esiti se si prevede di confrontare più esecuzioni.

~~~sh
python bozza.py
python tastiera.py
python prova_guida.py
~~~

Con un primo argomento facoltativo, bozza.py apre un altro HTML di prova. Per riprodurre il problema sulla 0.2.0 si può passare il relativo file con il percorso completo. Lo script restituisce un errore se il grafo scompare prima della conferma. La prova in tastiera.py richiede la 0.2.1. Usa la storia inclusa nel file.

Per il confronto sintetico indicare le due radici estratte che contengono src/plugins/graph-studio. Serve Node. Il comando produce un riepilogo JSON oppure termina al primo scostamento.

~~~sh
node differenze.mjs /percorso/alla/020 /percorso/alla/021
~~~
