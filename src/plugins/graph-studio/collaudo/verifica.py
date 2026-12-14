# 13 · Collaudo dei comandi comuni con Playwright
# Esegui questo script dalla cartella con Faro.magebook e indica come argomento la cartella web
# editor oppure il file HTML. Il risultato di ogni browser è scritto nel suo qa-*.json. Usa una
# cartella di lavoro distinta per ogni esecuzione.
import functools
import hashlib
import http.server
import json
import os
import sys
import tempfile
import threading
import traceback
from pathlib import Path

from playwright.sync_api import Error as PlaywrightError
from playwright.sync_api import sync_playwright

root = Path(sys.argv[1]).resolve()
browsers = ["chromium", "firefox"]
if not __debug__:
    raise RuntimeError("Esegui le prove senza disattivare le asserzioni.")


# Il piccolo server serve solo le pagine di prova su questo computer. Una connessione chiusa dal
# browser durante la navigazione non è un difetto del libro.
class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        try:
            super().do_GET()
        except (BrokenPipeError, ConnectionResetError):
            pass


sv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Handler, directory=str(root)))
threading.Thread(target=sv.serve_forever, daemon=True).start()
url = "http://localhost:" + str(sv.server_port) + "/"
if root.is_file():
    url = root.as_uri()


# Ogni controllo superato aggiunge un nome al rapporto. Il primo esito inatteso interrompe la
# sequenza per conservare il punto in cui cercare il problema.
def test(name, cond):
    if not cond:
        raise AssertionError(name)
    results["ok"].append(name)
    print("PASS", name, flush=True)


# load apre una pagina isolata, registra gli errori JavaScript, limita la navigazione alle risorse
# di prova e carica il campione tramite l’input di Magebook. Si attende l’uguaglianza del testo
# prima di procedere.
def load(f, ctx=None, vanilla=False):
    global p
    p = (
        ctx.new_page()
        if ctx
        else br.new_page(
            locale="it-IT", service_workers="block", viewport={"width": 1430, "height": 895}
        )
    )
    p.set_default_timeout(26000)
    p.on("dialog", lambda a: a.accept())
    p.on("pageerror", lambda e: results["errors"].append(str(e)))
    here = url + "vanilla/" if vanilla else url
    p.route(
        "**/*",
        lambda route: (
            route.continue_()
            if route.request.url.startswith((here, "data:", "blob:"))
            else route.abort()
        ),
    )
    p.goto(here)
    p.wait_for_selector(".cm-content")
    p.locator("#open").set_input_files(f)
    p.wait_for_function('t=>typeof book!=="undefined"&&book.text===t', arg=Path(f).read_text())
    p.wait_for_timeout(380)


# Apriamo la scheda Grafo come farebbe un autore. Il piè di pagina con i conteggi conferma che il
# componente è stato montato.
def openmap():
    if not p.locator("#gs-open").is_visible():
        p.locator(".plugin-panel button").filter(has_text="Grafo").first.click()
    p.locator("#gs-open").click()
    p.locator(".studio #counts").wait_for()
    p.wait_for_timeout(120)
    return q("#counts").inner_text()


# q cerca soltanto dentro il grafo. hit preme il controllo, text legge il libro effettivo di
# Magebook e close libera il profilo temporaneo.
def q(sel):
    return p.locator(".studio " + sel)


def hit(sel):
    q(sel).click()


def text():
    return p.evaluate("book.text")


def close():
    p.context.close()


# Se una prova si ferma, raccogliamo messaggio, stato dell’interfaccia e schermata per distinguere
# un errore del test da un problema dell’applicazione.
def fail():
    traceback.print_exc()
    try:
        print("URL", p.url, "errors", results["errors"], flush=True)
        print("panel", p.locator(".plugin-panel").inner_text(timeout=1200)[:450], flush=True)
        print(
            "modal", q(".box").inner_text(timeout=1100)[:850] if q(".box").count() else "-", flush=True
        )
        p.screenshot(path="error-" + b + ".png")
    except (PlaywrightError, OSError) as errore:
        print("Diagnostica incompleta", errore, file=sys.stderr)


# run prepara il campione e controlla subito che il grafo sia modificabile e mostri il giusto
# numero di nodi e scelte. rest esegue le interazioni successive.
def run():
    load("Faro.magebook")
    openmap()
    test("Modifica locale disponibile", q("#new").is_enabled())
    test("Tre paragrafi e una sezione", q(".node").count() == 4)
    test("Due uscite", q(".choice").count() == 2)
    rest()


# drag parte dal centro della scheda o del connettore. La destinazione può essere un altro
# elemento oppure uno spostamento misurato in pixel.
def drag(src, dest=None, delta=None):
    s = q(src).bounding_box()
    x, y = s["x"] + s["width"] / 2, s["y"] + s["height"] / 2
    if dest:
        t = q(dest).bounding_box()
        ex, ey = t["x"] + t["width"] / 2, t["y"] + t["height"] / 2
    else:
        ex, ey = x + delta[0], y + delta[1]
    p.mouse.move(x, y)
    p.mouse.down()
    p.mouse.move(ex, ey, steps=14)
    p.mouse.up()
    p.wait_for_timeout(100)


# Prima di fare clic controlliamo che l’azione sia abilitata. Dopo l’applicazione attendiamo che
# la finestra si chiuda davvero.
def applydraft():
    hit("#review")
    assert q("#apply").is_enabled(), q(".box").inner_text()[:250]
    hit("#apply")
    p.locator(".studio").wait_for(state="detached")
    p.wait_for_timeout(180)


# save intercetta il download prodotto dal comando nativo File → Salva. La prova può così
# confrontare i byte su disco con il testo atteso.
def save():
    with p.expect_download(timeout=20000) as ev:
        p.locator("nav h1.nav-element").nth(0).hover()
        p.locator("nav").get_by_text("Salva", exact=True).first.click()
    f = Path(td) / ("out-" + b + ".magebook")
    ev.value.save_as(f)
    return f


# title costruisce il selettore della scheda per chiave. caption legge il testo di una singola
# scelta, utile quando due scelte hanno la stessa destinazione.
def title(key):
    return '.node[data-key="' + str(key) + '"] .card'


def caption(i):
    return q(".choose").nth(i).inner_text()


# Diamo la tastiera a CodeMirror prima di Ctrl+Z, per verificare la cronologia dell’editor
# principale.
def undo():
    p.evaluate("editor.focus()")
    p.keyboard.press("Control+z")
    p.wait_for_timeout(240)


# Prima parte. Selezione, vista dei vicini, conteggi, trascinamento e riapertura. Il movimento
# deve sopravvivere nella sessione senza modificare il libro.
def rest():
    original = text()
    test(
        "Identità in lettura", q("#review").is_disabled() and q("#checks").inner_text() == "Controlli OK"
    )
    test(
        "Titolo separato dal corpo",
        q("#name").input_value() == "Il molo" and not q("#body").input_value().startswith("###"),
    )
    hit("#focus")
    test("Filtro dei vicini", q(".node").count() == 3)
    hit("#focus")
    test("Torna alla vista completa", q(".node").count() == 4)
    hit("#counts")
    test("Scelte dai paragrafi separate dalle sezioni", "2 archi" in q("#numeric-stats").inner_text())
    p.keyboard.press("Escape")
    x = q(title(1)).bounding_box()["x"]
    drag(title(1), delta=(66, 12))
    test("Trascinamento nodo", q(title(1)).bounding_box()["x"] > x + 52)
    hit("#close")
    test("Layout separato dal testo", text() == original)
    openmap()
    test("Posizione ripristinata", q(title(1)).bounding_box()["x"] > x + 16)
    # Un rinvio al §404 impedisce l’applicazione. Annulla e Ripeti devono cambiare lo stato di questa
    # bozza senza scrivere nell’editor principale.
    q("#body").fill(q("#body").input_value() + "\n[Errore](#404)")
    hit("#review")
    test("Rinvio rotto blocca scrittura", q("#apply").is_disabled() and "404" in q(".box").inner_text())
    p.keyboard.press("Escape")
    hit("#undo")
    test("Annulla in bozza", q("#review").is_disabled())
    hit("#redo")
    test("Ripeti in bozza", q("#review").is_enabled())
    hit("#undo")
    hit(title(2))
    hit("#remove")
    test(
        "Eliminazione con ingressi bloccata",
        q("#delete-confirm").count() == 0 and "Reindirizza" in q(".box").inner_text(),
    )
    p.keyboard.press("Escape")
    hit("#new")
    # Seconda parte. Aggiungiamo una scena e due azioni verso di essa. Modifichiamo una sola voce e
    # verifichiamo l’altra.
    q("#name").fill("La baia")
    q("#body").fill("Una barca. [Rientra](#2)")
    hit("#fit")
    hit(title(1))
    drag('.node[data-key="1"] .port', title(4))
    test("Rilascio su destinazione", q("#dest").input_value() == "4")
    q("#label").fill("Cerca la barca")
    hit("#save-link")
    hit("#link")
    q("#dest").select_option("4")
    q("#label").fill("Segui il fanale")
    hit("#save-link")
    test(
        "Due scelte sullo stesso arco",
        q(".choose").count() == 4
        and "4 archi" in q("#counts").inner_text()
        and "5 scelte" in q("#counts").inner_text(),
    )
    q(".choose").nth(2).click()
    q("#label").fill("Scendi al porto")
    hit("#save-link")
    test(
        "Modifica di una sola occorrenza",
        caption(2).endswith("Scendi al porto") and caption(3).endswith("Segui il fanale"),
    )
    q(".choose").nth(2).click()
    hit("#unlink")
    test("Rimozione selettiva", q(".choose").count() == 3 and caption(2).endswith("Segui il fanale"))
    hit("#undo")
    test("Nessuna scrittura prima di Applica", text() == original)
    expected = (
        original.replace(
            "Scendi le scale → [3]",
            "Scendi le scale → [3]\n[Scendi al porto](#4)\n[Segui il fanale](#4)",
        )
        + "### La baia {#4}\nUna barca. [Rientra](#2)\n\n"
    )
    applydraft()
    test("Testo esatto incluse note, gruppo e marcatori", text() == expected)
    test(
        "Indice aggiornato",
        p.evaluate("book.index.chapters.map(n=>n.key)") == ["Regole", "1", "2", "3", "4"],
    )
    f = save()
    test("File nativo identico alla bozza", f.read_bytes() == expected.encode())
    openmap()
    hit("#tools")
    with p.expect_download() as ev:
        hit("#backup")
    dest = Path(td) / "backup.magebook"
    ev.value.save_as(dest)
    test("Backup precedente esatto", dest.read_bytes() == original.encode())
    p.keyboard.press("Escape")
    hit("#close")
    undo()
    test("Ctrl+Z ripristina tutto in una transazione", text() == original)
    close()
    # Quando trova vanilla, il test riapre il file in una seconda compilazione di Magebook priva del
    # plugin. Se la cartella manca questa prova viene saltata.
    if not root.is_file() and (root / "vanilla").is_dir():
        load(f, vanilla=True)
        test(
            "Riapertura nel Magebook originale senza plugin",
            text() == expected and p.locator("#gs-open").count() == 0 and save().read_text() == expected,
        )
        close()
    load(f)
    openmap()
    test(
        "Salva e riapri con cinque scelte",
        text() == expected and "5 scelte" in q("#counts").inner_text(),
    )
    hit("#tools")
    hit("#shuffle")
    hit("#mix")
    test(
        "Rimescola escludendo §1",
        q("#review").is_enabled() and q(".node.chosen").get_attribute("data-key") == "1",
    )
    hit("#undo")
    hit("#close")
    test("Rimescola reversibile", text() == expected)
    # Simuliamo una modifica nell’editor mentre il grafo è aperto. L’applicazione deve fermarsi e
    # preservare il testo intervenuto nel frattempo.
    openmap()
    q("#name").fill("Titolo bozza")
    p.evaluate("book.set(book.text+'\\nIntervento esterno')")
    hit("#review")
    hit("#apply")
    test(
        "Conflitto blocca sovrascrittura",
        "cambiato" in q('[role="alert"]').inner_text() and text() == expected + "\nIntervento esterno",
    )
    p.keyboard.press("Escape")
    hit("#close")
    hit("#discard")
    close()
    # Nel primo caso un trascinamento nel vuoto prepara un nodo già collegato. Nel secondo il doppio
    # clic crea una scena indipendente che si può poi eliminare.
    load("Faro.magebook")
    openmap()
    drag('.node[data-key="1"] .port', delta=(282, 78))
    test("Rilascio nel vuoto genera proposta collegata", "creato" in q(".box").inner_text())
    q("#label").fill("Nuova rotta")
    hit("#save-link")
    test(
        "Nodo collegato e selezionato",
        q(".node.chosen").get_attribute("data-key") == "4" and "3 scelte" in q("#counts").inner_text(),
    )
    hit("#undo")
    hit("#close")
    close()
    load("Faro.magebook")
    openmap()
    field = q(".board").bounding_box()
    p.mouse.dblclick(field["x"] + 74, field["y"] + 132)
    test("Doppio clic sullo sfondo", q(".node").count() == 5)
    q("#name").fill("Radura")
    q("#body").fill("Ultima pagina.")
    q(".chips").first.get_by_text("Finale", exact=True).click()
    test("Assegna finale", q("#body").input_value().startswith("![][flag-final]"))
    hit("#remove")
    hit("#delete-confirm")
    test("Elimina nodo libero", q(".node").count() == 4 and q("#review").is_disabled())
    hit("#close")
    close()
    # In questo solo profilo temporaneo simuliamo un errore di scrittura della copia su IndexedDB. Se
    # la copia fallisce, il testo di partenza deve rimanere invariato.
    load("Faro.magebook")
    openmap()
    q("#name").fill("Non applicare")
    p.evaluate("""() => {
 const write=IDBObjectStore.prototype.put
 IDBObjectStore.prototype.put=function(...args){
 if(this.name==="copies")throw new DOMException("Test","QuotaExceededError")
 return write.apply(this,args)}
 }""")
    hit("#review")
    hit("#apply")
    test(
        "Backup indisponibile impedisce la scrittura",
        "Backup locale non riuscito" in q('[role="alert"]').inner_text() and text() == original,
    )
    p.keyboard.press("Escape")
    hit("#close")
    hit("#discard")
    close()
    # I casi RevChat sono facoltativi e usano copie di collaudo private. Un file assente viene
    # saltato. Per confrontare due rapporti controlla i nomi delle prove oltre ai totali.
    for n in [35, 42]:
        for kind in ["bridge", "native"]:
            f = Path(f"rev{n}-{kind}.magebook")
            if not f.exists():
                continue
            load(f)
            before = text()
            numbers = openmap()
            print(n, kind, numbers, flush=True)
            stats = p.evaluate(
                """()=>{const c=book.index.chapters.filter(n=>/^\\d+$/.test(n.key));return [c.length,c.reduce((k,x)=>k+x.links.length,0),c.filter(n=>n.flags.includes('final')||n.flags.includes('death')).length]}"""
            )
            results[f.stem] = [numbers, stats, hashlib.sha256(before.encode()).hexdigest()]
            test(f.stem + " · indice host", stats == ([111, 195, 3] if n == 35 else [118, 207, 8]))
            hit("#counts")
            test(
                f.stem + " · scelte distinte",
                ("195 archi · 206 scelte" if n == 35 else "207 archi · 218 scelte")
                in q("#numeric-stats").inner_text(),
            )
            p.keyboard.press("Escape")
            if kind == "bridge":
                test(
                    f.stem + " · sola lettura protetta",
                    q("#new").is_disabled() and q("#body").get_attribute("readonly") is not None,
                )
                hit("#close")
                test(f.stem + " · originale intatto", text() == before)
            else:
                test(
                    f.stem + " · copie semplici modificabili",
                    q("#new").is_enabled() and "errori" not in q("#checks").inner_text(),
                )
                old = q("#body").input_value()
                q("#body").fill(old + "\nControllo editoriale.")
                applydraft()
                expected = before.replace(old, old + "\nControllo editoriale.", 1)
                test(
                    f.stem + " · variazione puntuale",
                    text() == expected and save().read_text() == expected,
                )
                undo()
                test(f.stem + " · annullamento al carattere", text() == before)
                openmap()
                hit("#tools")
                hit("#shuffle")
                hit("#mix")
                applydraft()
                test(
                    f.stem + " · rimescolamento applicato",
                    text() != before
                    and p.evaluate("book.index.chapters.reduce((c,n)=>c+n.links.length,0)")
                    == stats[1] + 1,
                )
                undo()
                test(f.stem + " · rimescolamento reversibile", text() == before)
            close()


# Ogni browser ha il proprio rapporto. finally chiude il processo e registra l’esito anche dopo un
# errore. Un fallimento rende diverso da zero il codice di uscita dello script.
with sync_playwright() as pw, tempfile.TemporaryDirectory() as td:
    for b in browsers:
        br = None
        p = None
        results = {"browser": b, "ok": [], "errors": []}
        try:
            br = (
                pw.chromium.launch(
                    executable_path=os.environ.get("CHROME") or None, args=["--disable-gpu"]
                )
                if b == "chromium"
                else pw.firefox.launch()
            )
            results["version"] = br.version
            run()
            test("Nessuna eccezione browser", not results["errors"])
            results["status"] = "PASS"
        except (
            AssertionError,
            PlaywrightError,
            OSError,
            ValueError,
            KeyError,
            TypeError,
            IndexError,
            RuntimeError,
        ):
            results["status"] = "FAIL"
            if p is None:
                traceback.print_exc()
            else:
                fail()
        finally:
            if br is not None:
                br.close()
            Path("qa-" + b + ".json").write_text(json.dumps(results, indent=2, ensure_ascii=False))
sv.shutdown()
if any(json.loads(Path("qa-" + b + ".json").read_text())["status"] != "PASS" for b in browsers):
    sys.exit(1)
