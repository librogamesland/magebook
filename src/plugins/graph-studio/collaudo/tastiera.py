"""Verifica il comando da tastiera sui nodi, sulle frecce e sulla minimappa della prova locale."""

import json
import os
from pathlib import Path

from playwright.sync_api import sync_playwright

base = Path(__file__).resolve().parents[1]
prova = base / "Magebook_Graph_Studio_0_2_1_Prova.html"


def esegui(browser):
    pagina = browser.new_page(locale="it-IT", viewport={"width": 1366, "height": 820})
    pagina.set_default_timeout(12000)
    errori = []
    esterne = []
    pagina.on("pageerror", lambda e: errori.append(str(e)))

    # Rileviamo le richieste di rete e ne impediamo l’invio durante questa prova.
    def filtra(route):
        if route.request.url.startswith(("file:", "data:", "blob:")):
            route.continue_()
        else:
            esterne.append(route.request.resource_type)
            route.abort()

    pagina.route("**/*", filtra)
    pagina.goto(prova.as_uri())
    pagina.wait_for_selector(".cm-content")
    iniziale = pagina.evaluate("book.text")
    pagina.locator(".plugin-panel button").filter(has_text="Grafo").first.click()
    pagina.locator("#gs-open").click()
    grafo = pagina.locator(".studio")
    scheda = grafo.locator('.node[data-key="2"] .card')
    freccia = grafo.locator('.target-line[data-edge="2-4"]')

    def indietro():
        pagina.keyboard.press("Escape")
        grafo.locator(".box").wait_for(state="detached")

    # Selezioniamo il §2 e apriamo le proprietà usando la scorciatoia di sistema.
    scheda.press("Enter")
    scheda.press("Shift+F10")
    grafo.locator("#prop-save").wait_for()
    indietro()
    assert freccia.get_attribute("tabindex") == "0"
    assert freccia.get_attribute("role") == "button"

    # Entrambe le scelte del §2 portano al §4. La freccia apre una finestra con due voci.
    for tasto in ["Enter", "Space"]:
        freccia.press(tasto)
        grafo.locator("#edge-add").wait_for()
        assert grafo.locator(".edge-choice").count() == 2
        indietro()

    # Dalla minimappa i due comandi devono portare al paragrafo corrispondente.
    grafo.locator("#map-panel").press("Enter")
    grafo.locator("#show-mini").check()
    indietro()
    for numero, tasto in [(3, "Enter"), (4, "Space")]:
        grafo.get_by_role("button", name=f"Centra §{numero}", exact=True).press(tasto)
        grafo.locator(f'.node.chosen[data-key="{numero}"]').wait_for()
    grafo.locator("#close").press("Enter")
    grafo.wait_for(state="detached")
    assert pagina.evaluate("book.text") == iniziale
    assert not errori, errori
    return {
        "versione": browser.version,
        "proprieta": True,
        "freccia": True,
        "minimappa": True,
        "testoInvariato": True,
        "errori": errori,
        "richiesteEsterneBloccate": esterne,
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
    Path("tastiera.json").write_text(json.dumps(dati, ensure_ascii=False, indent=2), encoding="utf-8")
