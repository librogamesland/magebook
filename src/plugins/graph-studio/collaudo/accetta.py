# 15 · Dai dati di controlli.py all’esito
# Qui non si apre un browser. Si rilegge un rapporto completo. L’argomento web o html seleziona
# l’aspettativa corretta per il libro iniziale.
"""Verifica programmatica dei risultati estesi della 0.2.1 su profili temporanei italiani.
python accetta.py web controlli.json | python accetta.py html controlli.json
"""

import json
import sys
from pathlib import Path

# Con l’opzione -O Python salterebbe le asserzioni. In tale configurazione il test deve fermarsi
# per evitare di dichiarare un successo senza controlli.
if not __debug__ or len(sys.argv) != 3 or sys.argv[1] not in ("web", "html"):
    raise SystemExit("Uso senza -O: python accetta.py web|html controlli.json")
data = json.loads(Path(sys.argv[2]).read_text())
for browser in ["chromium", "firefox"]:
    d = data[browser]

    # La regola comune esclude casi incompleti ed errori del browser. Ogni scenario deve inoltre
    # soddisfare la sua condizione specifica.
    def check(k, success, d=d, browser=browser):
        c = d[k]
        assert "unresolved" not in c and c["errors"] == [] and success, (browser, k, c)

    # I primi otto scenari eseguono già asserzioni dentro il browser di prova e riportano passed solo
    # al termine.
    for k in ("arrow", "bridge", "properties", "mapping", "edge", "play", "rightdrag", "recovery"):
        check(k, d[k]["passed"])
    # Verifichiamo il corpo esatto dopo ogni intervento, compreso lo spazio rimasto dopo la
    # rimozione. Il testo originale deve essere recuperabile.
    c = d["matrix"]
    check(
        "matrix",
        c["unchanged"]
        and all(not row["error"] for row in c["changes"])
        and [r["body"] for r in c["changes"]]
        == [
            "[A](#2) [B](#3) [C](#3)",
            "[A](#2) [B](#2) [C](#2)",
            "[A](#2) [B](#3) [C](#3)",
            "[A](#2) [Nuovo](#2) [C](#3)",
            "[A](#2)  [C](#3)",
            "[A](#2) [B](#3) [C](#3)",
        ],
    )
    # Due interventi separati devono restare annullabili e ripetibili separatamente. Seguono i
    # controlli su citazione, etichetta esportata e numero riservato.
    c = d["doubleundo"]
    check("doubleundo", c["applied"] == ["applied"] * 2 and c["twoUndoAndTwoRedo"] == [True] * 4)
    c = d["notes"]
    check(
        "notes",
        c["commit"] == "applied"
        and c["commentHiddenInHtml"]
        and not c["noteChanged"]
        and c["editorChoices"] == ["1. Esci"]
        and c["after"] == c["before"].replace("#3", "#2"),
    )
    c = d["visible"]
    check(
        "visible",
        c["commit"] == "applied" and "[](#3)" in c["saved"] and ["#3", "Bosco"] in c["exportedLinks"],
    )
    c = d["ghost"]
    check("ghost", c["key"] == "5" and not c["canApply"] and c["before"] == c["after"] == "1 errore")
    # Il primo avvio web contiene una destinazione segnaposto. La versione HTML parte da un racconto
    # completo. Entrambi gli esiti sono verificabili, ognuno nel suo profilo.
    c = d["initial"]
    check(
        "initial",
        (c["indicator"] == "Controlli OK" and c["canApply"])
        if sys.argv[1] == "html"
        else (not c["canApply"] and "paragrafo" in str(c["issues"])),
    )
    # Per la seconda scheda, la quota e la copia di sicurezza controlliamo insieme la segnalazione e
    # il testo rimasto disponibile.
    c = d["tabs"]
    check("tabs", c["changed"] and c["hostBlock"] and c["sameSecond"])
    c = d["early"]
    check(
        "early",
        "Sessione non attiva" in c["commit"] and not c["firstHasNewTitle"] and c["hostStillHasSecond"],
    )
    c = d["quota"]
    check(
        "quota",
        "Spazio insufficiente" in c["commit"]
        and not c["editInMemory"]
        and c["originalAfterReload"]
        and not c["successMessage"],
    )
    c = d["basic"]
    check("basic", c["commit"] == "applied" and c["exact"] and c["correctBackup"] and c["afterReload"])
    # La prova del ciclo richiede due avvisi. Quella di isolamento richiede che le coordinate cambino
    # nel primo libro senza trasferirsi al secondo.
    check("cycle", d["cycle"]["state"] == "2 avvisi")
    c = d["collide"]
    check(
        "collide",
        c["exactText"] and c["distinctSession"] and c["differentBook"] == c["initial"] != c["moved"],
    )
    print(sys.argv[1], browser, d["version"], "20/20")
