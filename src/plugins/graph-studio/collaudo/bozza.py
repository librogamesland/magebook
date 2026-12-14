"""Verifica che Esc non nasconda il grafo lasciando una bozza inaccessibile."""

import json
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

base = Path(__file__).resolve().parents[1]
prova = (
    Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else base / "Magebook_Graph_Studio_0_2_1_Prova.html"
)


def esegui(browser):
    pagina = browser.new_page(locale="it-IT", viewport={"width": 1366, "height": 820})
    pagina.set_default_timeout(10000)
    errori = []
    pagina.on("pageerror", lambda e: errori.append(str(e)))
    pagina.route(
        "**/*",
        lambda r: r.continue_() if r.request.url.startswith(("file:", "data:", "blob:")) else r.abort(),
    )
    pagina.goto(prova.as_uri())
    pagina.wait_for_selector(".cm-content")
    iniziale = pagina.evaluate("book.text")
    pagina.locator(".plugin-panel button").filter(has_text="Grafo").first.click()
    pagina.locator("#gs-open").click()
    grafo = pagina.locator(".studio")
    testo = grafo.locator("aside textarea")
    originale = testo.input_value()
    testo.fill(originale + " Appunto ancora in bozza.")
    assert grafo.locator("#review").is_enabled()
    dialogo = pagina.locator("dialog#magebook-graph-studio")
    esiti = []

    # Una pressione apre la richiesta di conferma. La successiva deve tornare alla bozza.
    for i in range(1, 9):
        pagina.keyboard.press("Escape")
        pagina.wait_for_timeout(120)
        visibile = dialogo.is_visible()
        conferma = grafo.locator("#discard").is_visible()
        recuperabile = visibile and testo.input_value() == originale + " Appunto ancora in bozza."
        esiti.append(
            {
                "pressione": i,
                "grafoVisibile": visibile,
                "conferma": conferma,
                "bozzaAccessibile": recuperabile,
            }
        )
        if not recuperabile or conferma != (i % 2 == 1):
            break

    # L’autore non ha confermato il trasferimento. Il testo in Magebook deve restare intatto.
    libro_intatto = pagina.evaluate("book.text") == iniziale
    superata = (
        len(esiti) == 8
        and libro_intatto
        and not errori
        and all(v["bozzaAccessibile"] and v["conferma"] == (v["pressione"] % 2 == 1) for v in esiti)
    )
    return {
        "versione": browser.version,
        "esiti": esiti,
        "libroInvariato": libro_intatto,
        "errori": errori,
        "superata": superata,
    }


with sync_playwright() as pw:
    dati = {}
    for nome in ["chromium", "firefox"]:
        opzioni = {}
        if nome == "chromium" and os.environ.get("CHROME"):
            opzioni["executable_path"] = os.environ["CHROME"]
        motore = getattr(pw, nome).launch(**opzioni)
        try:
            dati[nome] = esegui(motore)
        finally:
            motore.close()
    Path("bozza.json").write_text(json.dumps(dati, ensure_ascii=False, indent=2), encoding="utf-8")
    if not all(d["superata"] for d in dati.values()):
        raise SystemExit("Verifica fallita. Consulta bozza.json.")
