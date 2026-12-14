# 16 · Verifica della guida illustrata all’uso
# Lo script parte da Guida.html nel pacchetto estratto. I file relativi vengono trovati risalendo
# dalla cartella di questo script. Il rapporto finale viene scritto nella cartella da cui lo si
# avvia.
import json
import os
from pathlib import Path

from playwright.sync_api import sync_playwright

d = Path(__file__).resolve().parents[1]
ok = {}
# Un profilo per ciascun browser, interfaccia italiana e rete esterna esclusa. Le immagini della
# guida devono essere leggibili dalla copia estratta.
with sync_playwright() as pw:
    for b in ["chromium", "firefox"]:
        browser = (
            pw.chromium.launch(executable_path=os.environ.get("CHROME") or None, args=["--disable-gpu"])
            if b == "chromium"
            else pw.firefox.launch()
        )
        p = browser.new_page(locale="it-IT", viewport={"width": 1366, "height": 768})
        p.set_default_timeout(14500)
        errors = []
        p.on("pageerror", lambda e, errors=errors: errors.append(str(e)))
        p.route(
            "**/*",
            lambda r: (
                r.continue_() if r.request.url.startswith(("file:", "blob:", "data:")) else r.abort()
            ),
        )
        # Si controllano immagini e riferimenti interni prima di seguire il primo collegamento della
        # guida verso Magebook.
        p.goto((d / "Guida.html").as_uri())
        assert p.evaluate(
            "document.images.length===6 && Array.from(document.images).every(i=>i.naturalWidth>1000)"
        )
        assert p.evaluate(
            "Array.from(document.links).filter(x=>x.getAttribute('href').startsWith('#')).every(e=>document.getElementById(e.hash.slice(1)))"
        )
        p.locator("nav a").first.click()
        p.wait_for_selector(".cm-content")
        # Verifichiamo di stare lavorando proprio sul testo di demo.magebook, poi apriamo la scheda del
        # grafo.
        assert p.evaluate("book.text") == (d / "strumenti/demo.magebook").read_text()
        p.locator(".plugin-panel button").filter(has_text="Grafo").first.click()
        p.locator("#gs-open").click()

        def q(sel, p=p):
            return p.locator(".studio " + sel)

        # Le quattro frecce devono avere uno stile esplicito, due devono essere tratteggiate e la
        # seconda scheda deve avere il blocco di posizione attivo.
        q("#map-panel").click()
        q("#import-map").set_input_files(d / "esempio.mappa.json")
        q(".box").wait_for(state="detached")
        assert q(".arc.custom").count() == 4 and q(".arc[stroke-dasharray]").count() == 2
        q('.node[data-key="2"] .card').click(button="right")
        assert q("#prop-pin").is_checked()
        # Completiamo l’esercizio della guida. Gruppo, nota e contrassegno vengono poi controllati
        # nell’indice o nel testo effettivo di Magebook.
        q("#prop-group").fill("Porto")
        q("#prop-note").fill("Rivedere la scena al §4")
        q("#prop-tags").fill("indizio")
        q("#prop-save").click()
        q("#map-panel").click()
        q("#group-color").click()
        q(".swatches button").get_by_text("Porto", exact=True).click()
        assert q(".node").count() == 1
        q(".filter-reset").click()
        assert q(".node").count() == 5
        q("#review").click()
        q("#apply").click()
        q("#review").wait_for(state="detached")
        assert p.evaluate("book.index.chapters[1].group") == "Porto"
        assert p.evaluate('book.index.chapters[1].flags.includes("indizio")')
        assert p.evaluate('book.text.includes("Rivedere la scena al §4")')
        assert not errors, errors
        ok[b] = {
            "guide": True,
            "images": 6,
            "demo": True,
            "styles": 4,
            "dashed": 2,
            "groupFilter": True,
            "afterApply": True,
            "errors": errors,
        }
        print(b, ok[b], flush=True)
        browser.close()
Path("percorso-guida.json").write_text(json.dumps(ok, indent=2))
