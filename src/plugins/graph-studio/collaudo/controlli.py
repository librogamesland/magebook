# 14 · Venti scenari aggiuntivi per entrambi i browser
# Passa il percorso della build o dell’HTML e il nome di un JSON da creare. Puoi aggiungere i nomi
# dei casi da isolare. Per verificare l’esecuzione completa usa poi accetta.py.
# Gli scenari usano profili temporanei, compresi quelli che simulano conflitti e spazio esaurito.
# Non eseguirli su un profilo di lavoro.
import functools
import http.server
import json
import os
import re
import sys
import tempfile
import threading
import traceback
from pathlib import Path

from playwright.sync_api import Error as PlaywrightError
from playwright.sync_api import sync_playwright

site = Path(sys.argv[1]).resolve()
out = Path(sys.argv[2]).resolve()


# Il gestore risponde alle richieste locali del browser. Evitiamo di confondere una connessione
# chiusa al cambio di pagina con un difetto del grafo.
class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        try:
            super().do_GET()
        except (BrokenPipeError, ConnectionResetError):
            pass


# Una cartella viene offerta via HTTP sulla macchina locale. Un HTML portatile viene aperto
# direttamente come file.
if site.is_dir():
    sv = http.server.ThreadingHTTPServer(
        ("127.0.0.1", 0), functools.partial(Handler, directory=str(site))
    )
    threading.Thread(target=sv.serve_forever, daemon=True).start()
    url = "http://localhost:" + str(sv.server_port) + "/"
else:
    url = site.as_uri()
simple = "# Due strade\nauthor: Test\n\n### Partenza {#1}\n[Sinistra](#2) [Destra](#3)\n\n### Bosco {#2}\n![][flag-final]\nIl sole.\n\n### Lago {#3}\n![][flag-death]\nLa pioggia.\n"


# page apre una pagina nel profilo del caso corrente. Legge il sorgente soltanto dopo l’avvio di
# libro ed editor. Le eccezioni vengono accumulate per la verifica finale.
def page(address=None):
    p = ctx.new_page()
    p.on("dialog", lambda a: a.accept())
    p.on("pageerror", lambda e: errors.append(str(e)[:105]))
    p.goto(address or url)
    p.wait_for_function("window.book?.text && window.editor?.state?.doc")
    p.wait_for_timeout(300)
    return p


# Tre letture distinte. read interroga il libro in memoria, disk la sessione salvata nel browser e
# save più avanti scarica il file vero e proprio.
def read(p):
    return p.evaluate("book.text")


def disk(p):
    return p.evaluate("JSON.parse(localStorage['mage-session-last-data']).data.book")


# setup prepara la storia e attende che il testo sia identico nel libro e nella sessione. Ogni
# prova parte quindi da uno stato conosciuto.
def setup(p, content=simple):
    p.evaluate("s=>book.set(s)", content)
    p.wait_for_function(
        's=>book.text===s&&JSON.parse(localStorage["mage-session-last-data"]).data.book===s', arg=content
    )
    p.wait_for_timeout(180)


# q e hit sono abbreviazioni del banco di prova per cercare un elemento dentro la finestra e fare
# clic su di esso.
def q(p, sel):
    return p.locator(".studio " + sel)


def hit(p, sel):
    q(p, sel).click()


# graph apre la scheda italiana del plugin quando serve e aspetta la comparsa del contatore.
def graph(p):
    if not p.locator("#gs-open").is_visible():
        p.locator(".plugin-panel button").filter(has_text="Grafo").first.click()
    p.locator("#gs-open").click()
    q(p, "#counts").wait_for()
    p.wait_for_timeout(110)


# commit distingue il pulsante disabilitato, la chiusura dopo l’applicazione e un messaggio di
# errore nella finestra.
def commit(p):
    hit(p, "#review")
    if not q(p, "#apply").is_enabled():
        return "blocked"
    hit(p, "#apply")
    p.wait_for_function(
        """()=>{let root=document.querySelector('#magebook-graph-studio>div')?.shadowRoot;return !root || root.querySelector('[role=alert]')}"""
    )
    p.wait_for_timeout(370)
    return "applied" if not q(p, "#apply").count() else q(p, "[role=alert]").inner_text()


# save usa il menu dell’editor. Il contenuto scaricato viene riletto in UTF-8 per confrontare
# anche accenti e altri caratteri Unicode.
def save(p):
    with p.expect_download(timeout=6200) as ev:
        p.locator("nav h1.nav-element").nth(0).hover()
        p.locator("nav").get_by_text("Salva", exact=True).first.click()
    f = Path(temp) / "libro.magebook"
    ev.value.save_as(f)
    return f.read_bytes().decode("utf-8")


# reload ricarica l’intera applicazione. Serve a distinguere una modifica visibile ora da una
# effettivamente recuperabile nella sessione.
def reload(p):
    p.reload()
    p.wait_for_function("window.book?.text && window.editor?.state?.doc")
    p.wait_for_timeout(270)
    return read(p)


# initial rileva le condizioni del libro aperto da un profilo nuovo. Il segnaposto della build web
# e la storia completa della prova HTML hanno esiti attesi diversi.
def initial(p):
    graph(p)
    stats = q(p, "#checks").inner_text()
    hit(p, "#checks")
    issues = q(p, ".issue").all_inner_texts()
    p.keyboard.press("Escape")
    q(p, "#name").fill("Solo titolo")
    hit(p, "#review")
    return {"indicator": stats, "issues": issues, "canApply": q(p, "#apply").is_enabled()}


# export scarica il sito per il lettore. Possiamo verificare che una nota resti privata
# nell’esempio e che il testo dei collegamenti conduca alla destinazione corretta.
def export(p):
    p.mouse.move(240, 450)
    with p.expect_download(timeout=10000) as ev:
        p.locator("nav h1.nav-element").nth(2).hover()
        p.locator("nav").get_by_text("Sito web (.html)", exact=True).first.click()
    f = Path(temp) / "esportato.html"
    ev.value.save_as(f)
    return f.read_bytes().decode("utf8")


# notes confronta il numero di una fonte bibliografica con un rinvio narrativo. Dopo lo scambio
# dei numeri solo il rinvio della storia deve essersi spostato.
def notes(p):
    tick = chr(96)
    t = simple.replace(
        "[Sinistra](#2) [Destra](#3)", tick + "Fonte bibliografica [2]" + tick + "\n[Esci](#3)"
    )
    setup(p, t)
    before = export(p)
    graph(p)
    original = q(p, "#body").input_value()
    choices = q(p, ".choose").all_inner_texts()
    counts = q(p, "#counts").inner_text()
    hit(p, "#tools")
    hit(p, "#shuffle")
    hit(p, "#mix")
    after = q(p, "#body").input_value()
    applied = commit(p)
    downloaded = save(p)
    afterHtml = export(p)
    return {
        "before": original,
        "counts": counts,
        "editorChoices": choices,
        "commentHiddenInHtml": "bibliografica" not in before and "bibliografica" not in afterHtml,
        "after": after,
        "commit": applied,
        "noteChanged": "bibliografica [3]" in downloaded,
    }


# visible disattiva la forma breve e lascia vuota l’etichetta. Cerchiamo nel sito esportato sia la
# destinazione aggiornata sia il titolo che il lettore vedrà.
def visible(p):
    setup(
        p,
        simple.replace("author: Test", "disableShortLinks: true").replace(
            "[Sinistra](#2) [Destra](#3)", "Decidi."
        ),
    )
    graph(p)
    hit(p, "#link")
    q(p, "#dest").select_option("2")
    hit(p, "#save-link")
    before = q(p, "#body").input_value()
    hit(p, "#tools")
    hit(p, "#shuffle")
    hit(p, "#mix")
    after = q(p, "#body").input_value()
    applied = commit(p)
    downloaded = save(p) if applied == "applied" else ""
    exported = export(p)
    return {
        "original": before,
        "afterShuffle": after,
        "commit": applied,
        "saved": downloaded,
        "exportedLinks": re.findall(r'<a href="(#\d+)">([^<>]+)</a>', exported),
        "index": p.evaluate("book.index.chapters.map(n=>[n.key,n.title,n.links])"),
    }


# ghost parte da un rinvio al §4 assente. Una scena indipendente deve ottenere il §5 e lasciare
# visibile l’errore originario.
def ghost(p):
    t = simple.replace("(#2)", "(#4)")
    setup(p, t)
    graph(p)
    initial = q(p, "#checks").inner_text()
    hit(p, "#new")
    q(p, "#name").fill("Scena indipendente")
    q(p, "#body").fill("Contenuto nuovo.")
    after = q(p, "#checks").inner_text()
    picked = q(p, ".node.chosen").get_attribute("data-key")
    hit(p, "#review")
    preview = q(p, ".deltas").inner_text()
    return {
        "before": initial,
        "key": picked,
        "after": after,
        "preview": preview,
        "canApply": q(p, "#apply").is_enabled(),
    }


# tabs apre la stessa sessione in una seconda scheda e modifica lì il libro. La prima deve
# riconoscere di avere perso il controllo prima di sovrascrivere il testo nuovo.
def tabs(p, first=False):
    setup(p)
    if first:
        graph(p)
    token = "localStorage['mage-lock-'+new URLSearchParams(location.hash.slice(1)).get('msession')]"
    old = p.evaluate(token)
    other = page(p.url)
    changed = p.evaluate(token) != old
    assert other.url == p.url and changed
    otherText = simple.replace("La pioggia.", "Testo della seconda scheda.")
    setup(other, otherText)
    p.bring_to_front()
    p.wait_for_timeout(200)
    if not first:
        if p.locator(".dialog.lock").is_visible():
            return {
                "changed": changed,
                "hostBlock": p.locator(".dialog.lock h3").inner_text(),
                "sameSecond": disk(p) == otherText,
            }
        p.locator(".plugin-panel button").filter(has_text="Grafo").first.click()
        p.wait_for_timeout(500)
        if p.locator(".dialog.lock").is_visible():
            return {
                "changed": changed,
                "hostBlock": p.locator(".dialog.lock h3").inner_text(),
                "sameSecond": disk(p) == otherText,
            }
        graph(p)
    if q(p, "#name").is_disabled():
        return {"changed": changed, "readOnly": q(p, ".banner").inner_text()}
    q(p, "#name").fill("Dalla prima scheda")
    outcome = commit(p)
    return {
        "changed": changed,
        "commit": outcome,
        "firstHasNewTitle": "Dalla prima scheda" in read(p),
        "hostStillHasSecond": disk(p) == otherText,
        "firstShowsApplied": "Modifiche applicate" in p.locator(".plugin-panel").inner_text(),
        "hostAlert": p.locator("body").inner_text()[:145] if outcome == "applied" else "",
    }


# early ripete il caso con il grafo già aperto nella prima scheda. Serve a verificare il secondo
# controllo di sessione fatto da commit.
def early(p):
    return tabs(p, True)


# quota esaurisce quasi tutto lo spazio del profilo temporaneo e propone una grande aggiunta. La
# variante vanilla consente un confronto diretto con il solo editor.
def quota(p, vanilla=False):
    setup(p)
    if not vanilla:
        graph(p)
    # Nel codice JavaScript qui sotto una ricerca per dimezzamenti trova la capacità approssimativa.
    # Lasciamo circa 4.096 caratteri liberi. Il testo nuovo è molto più lungo.
    size = p.evaluate("""()=>{let lo=0,hi=12*1024*1024
 while(hi-lo>256){const n=(lo+hi)>>1;try{localStorage.setItem('test-spazio','v'.repeat(n));lo=n}catch{hi=n}}
 localStorage.setItem('test-spazio','v'.repeat(lo-4096));return lo}""")
    extra = "\nAppendice di prova. " + ("testo descrittivo " * 1100)
    if vanilla:
        p.evaluate("extra=>book.set(book.text+extra)", extra)
        p.wait_for_timeout(360)
        outcome = "direct"
    else:
        q(p, "#body").fill(q(p, "#body").input_value() + extra)
        outcome = commit(p)
    memory = read(p)
    stored = disk(p)
    status = p.locator(".plugin-panel").inner_text()
    saved = save(p) if outcome in ("direct", "applied") else None
    restored = reload(p)
    return {
        "quotaChars": size,
        "commit": outcome,
        "successMessage": "Modifiche applicate" in status,
        "editInMemory": extra in memory,
        "editInSession": extra in stored,
        "manualFileEqualsMemory": saved == memory,
        "editAfterReload": extra in restored,
        "originalAfterReload": restored == simple,
    }


# direct è un controllo facoltativo del comportamento dell’editor senza passare dal plugin. Non fa
# parte dei venti scenari standard.
def direct(p):
    return quota(p, True)


# basic verifica la catena scrittura, salvataggio, riapertura e recupero della copia precedente,
# con caratteri accentati ed emoji.
def basic(p):
    t = simple.replace("Il sole.", "Bambù 🌦 e àccenti.").replace(
        "[Destra](#3)", "[Destra](#3) [Ancora a sinistra](#2)"
    )
    setup(p, t)
    graph(p)
    a = q(p, "#body")
    a.focus()
    p.keyboard.press("End")
    p.keyboard.type(" Fine.")
    result = commit(p)
    expected = t.replace("(#2)\n\n### Bosco", "(#2) Fine.\n\n### Bosco")
    saved = save(p)
    again = reload(p)
    graph(p)
    hit(p, "#tools")
    with p.expect_download() as ev:
        hit(p, "#backup")
    f = Path(temp) / "copia.magebook"
    ev.value.save_as(f)
    return {
        "commit": result,
        "exact": saved == expected,
        "afterReload": again == expected,
        "correctBackup": f.read_text() == t,
    }


# cycle costruisce un finale al §1 e un ciclo §2 ↔ §3 senza alcun ingresso dal §1. Gli avvisi
# attesi sono due.
def cycle(p):
    setup(p, "# Ciclo\n### 1\n![][flag-final]\nFine\n### 2\n[3]\n### 3\n[2]\n")
    graph(p)
    return {"counts": q(p, "#counts").inner_text(), "state": q(p, "#checks").inner_text()}


# collide confronta le coordinate prima e dopo l’apertura di un altro libro omonimo. Il nuovo id
# di sessione deve mantenere separate le posizioni.
def collide(p):
    setup(p)
    graph(p)

    def x():
        return q(p, '.node[data-key="1"]').evaluate("e=>e.style.left")

    x1 = x()
    a = q(p, '.node[data-key="1"] .card').bounding_box()
    p.mouse.move(a["x"] + 16, a["y"] + 12)
    p.mouse.down()
    p.mouse.move(a["x"] + 106, a["y"] + 12, steps=9)
    p.mouse.up()
    x2 = x()
    hit(p, "#close")
    oldurl = p.url
    content = (
        simple.replace("Il sole.", "Libro diverso.")
        .replace("Bosco", "Stazione")
        .replace("Partenza", "Capitolo nuovo")
    )
    p.set_input_files(
        "#open", {"name": "Altro.magebook", "mimeType": "text/plain", "buffer": content.encode()}
    )
    p.wait_for_function("s=>window.book?.text===s", arg=content)
    graph(p)
    return {
        "distinctSession": p.url != oldurl,
        "initial": x1,
        "moved": x2,
        "differentBook": x(),
        "exactText": read(p) == content,
    }


# matrix modifica a turno una scelta dello stesso elenco. A ogni passo si annulla e si richiede il
# ripristino esatto del corpo, così le prove restano indipendenti.
def matrix(p):
    setup(p, simple.replace("[Sinistra](#2) [Destra](#3)", "[A](#2) [B](#2) [C](#3)"))
    graph(p)
    original = q(p, "#body").input_value()
    rows = []
    for kind, index, target in [
        ("redirect", 1, "3"),
        ("redirect", 2, "2"),
        ("repeat_redirect", 1, "3"),
        ("label-only", 1, None),
        ("remove", 1, None),
        ("text-field", 1, "3"),
    ]:
        if kind == "text-field":
            q(p, "#body").fill(original.replace("[B](#2)", "[B](#3)"))
        else:
            q(p, ".choose").nth(index).click()
            if kind == "keyboard":
                q(p, "#dest").focus()
                p.keyboard.press("ArrowDown")
                p.keyboard.press("Enter")
            elif target:
                q(p, "#dest").select_option(target)
            if kind == "label-only":
                q(p, "#label").fill("Nuovo")
            if kind == "remove":
                hit(p, "#unlink")
            else:
                hit(p, "#save-link")
        p.wait_for_timeout(120)
        err = q(p, "[role=alert]").all_inner_texts()
        body = q(p, "#body").input_value()
        rows.append({"operation": kind, "index": index, "target": target, "body": body, "error": err})
        if q(p, ".box").count():
            hit(p, '.box [aria-label="Indietro"]')
        if body != original:
            hit(p, "#undo")
        if q(p, "#body").input_value() != original:
            raise RuntimeError("Unexpected state after undo")
    hit(p, "#close")
    return {"changes": rows, "unchanged": read(p).find(original) >= 0}


# doubleundo applica due titoli. Due annullamenti e due ripetizioni nell’editor devono visitare le
# quattro versioni attese in ordine.
def doubleundo(p):
    setup(p)
    snapshots = [simple]
    states = []
    for title in ["Primo cambiamento", "Secondo cambiamento"]:
        graph(p)
        q(p, "#name").fill(title)
        states.append(commit(p))
        snapshots.append(simple.replace("Partenza", title))
    matches = []
    for cmd, i in [("Control+z", 1), ("Control+z", 0), ("Control+y", 1), ("Control+y", 2)]:
        p.evaluate("editor.focus()")
        p.keyboard.press(cmd)
        p.wait_for_timeout(180)
        matches.append(read(p) == snapshots[i])
    return {"applied": states, "twoUndoAndTwoRedo": matches}


# empty è una prova facoltativa sulla cancellazione dell’ultimo capitolo. Rileva se l’editor
# permette di produrre un file vuoto.
def empty(p):
    setup(p, "### 1\nUno")
    graph(p)
    hit(p, "#remove")
    hit(p, "#delete-confirm")
    state = q(p, "#checks").inner_text()
    outcome = commit(p)
    downloads = []
    p.on("download", lambda d: downloads.append(d.suggested_filename))
    if outcome == "applied":
        p.locator("nav h1.nav-element").first.hover()
        p.locator("nav").get_by_text("Salva", exact=True).first.click(timeout=1300)
    p.wait_for_timeout(1500)
    return {"state": state, "outcome": outcome, "text": read(p), "downloads": downloads}


# Queste due funzioni individuano la scheda di un paragrafo e il comando per tornare indietro da
# una finestra.
def card(i):
    return '.node[data-key="' + str(i) + '"] .card'


def closebox(p):
    hit(p, '.box [aria-label="Indietro"]')


# properties combina anteprima, clic destro, proprietà del libro e della mappa. Rilegge il
# risultato nell’indice nativo, nel file scaricato e dopo la riapertura.
def properties(p):
    setup(p)
    graph(p)
    q(p, card(2)).hover()
    tip = q(p, ".hovertip").inner_text(timeout=3200)
    assert "Bosco" in tip and "Ingressi 1" in tip
    q(p, card(2)).click(button="right")
    assert "Proprietà del nodo · §2" in q(p, "#modal-heading").inner_text(timeout=2300)
    assert q(p, "#prop-ending").input_value() == "final"
    q(p, "#prop-title").fill("La radura")
    q(p, "#prop-group").fill("Foresta")
    q(p, "#prop-note").fill("Verificare [3] per la seconda stesura.")
    q(p, "#prop-tags").fill("indizio, prova")
    q(p, "#prop-fixed").check()
    q(p, "#prop-ending").select_option("death")
    q(p, "#prop-pin").check()
    hit(p, '[data-paint="Viola"]')
    hit(p, "#prop-save")
    body = q(p, "#body").input_value()
    assert read(p) == simple and q(p, ".choose").count() == 0 and "flag-final" not in body
    assert all(
        s in body
        for s in [
            '[group]:<> ("Foresta")',
            "flag-death",
            "flag-fixed",
            "flag-indizio",
            "flag-prova",
            "Il sole.",
            "Verificare [3]",
        ]
    )
    assert commit(p) == "applied"
    new = read(p)
    assert save(p) == new and disk(p) == new and reload(p) == new and "### La radura {#2}" in new
    native = p.evaluate("book.index.chapters[1].group")
    assert native == "Foresta", native
    graph(p)
    hit(p, card(2))
    hit(p, "#props")
    assert q(p, "#prop-group").input_value() == "Foresta" and q(
        p, "#prop-note"
    ).input_value().startswith("Verificare")
    assert (
        q(p, "#prop-pin").is_checked()
        and q(p, '[data-paint="Viola"]').get_attribute("aria-pressed") == "true"
    )
    q(p, "#prop-tags").fill("indizio")
    hit(p, "#prop-save")
    assert (
        "flag-prova" not in q(p, "#body").input_value() and "flag-indizio" in q(p, "#body").input_value()
    )
    hit(p, "#undo")
    assert q(p, "#body").input_value() == body
    return {
        "passed": True,
        "hover": tip,
        "nativeGroup": native,
        "body": body,
        "reopened": True,
        "undo": True,
    }


# mapping usa Maiusc+F10, attiva la minimappa, prova i filtri e ricarica un JSON con un colore
# cambiato. Un titolo incompatibile deve essere rifiutato.
def mapping(p):
    setup(p)
    graph(p)
    q(p, card(1)).focus()
    p.keyboard.press("Shift+F10")
    hit(p, '[data-paint="Oceano"]')
    q(p, "#prop-pin").check()
    hit(p, "#prop-save")
    assert q(p, "#review").is_disabled()
    hit(p, "#map-panel")
    q(p, "#show-mini").check()
    hit(p, '[data-filter="endings"]')
    assert q(p, ".node").count() == 2 and q(p, ".mini rect").count() == 3
    hit(p, ".filter-reset")
    hit(p, "#map-panel")
    with p.expect_download() as ev:
        hit(p, "#export-map")
    fn = Path(temp) / "mappa.json"
    ev.value.save_as(fn)
    m = json.loads(fn.read_text())
    a = m["points"][0][1]
    assert a["pin"] and a["paint"] == "Oceano"
    a["paint"] = "Giada"
    fn.write_text(json.dumps(m))
    q(p, "#import-map").set_input_files(fn)
    q(p, ".box").wait_for(state="detached")
    hit(p, card(1))
    hit(p, "#props")
    assert q(p, '[data-paint="Giada"]').get_attribute("aria-pressed") == "true"
    closebox(p)
    hit(p, "#map-panel")
    m["title"] = "Libro diverso"
    fn.write_text(json.dumps(m))
    q(p, "#import-map").set_input_files(fn)
    assert "incompatibile" in q(p, '[role="alert"]').inner_text()
    assert read(p) == simple and q(p, "#review").is_disabled()
    return {
        "passed": True,
        "keyboard": True,
        "mini": True,
        "filter": True,
        "pins": True,
        "map": True,
        "rejectOtherBook": True,
        "manuscriptUnchanged": True,
    }


# play raggiunge due esiti diversi, prova il ritorno e il riavvio e controlla che il testo sia
# rimasto identico.
def play(p):
    setup(p)
    graph(p)
    hit(p, "#play")
    assert q(p, ".go-link").count() == 2 and not q(p, "#body").count()
    q(p, ".go-link").nth(1).click()
    assert "Morte" in q(p, ".endplay").inner_text() and q(p, ".arc.traced").count() == 1
    hit(p, "#back")
    hit(p, card(2))
    assert "Finale" in q(p, ".endplay").inner_text() and "§1 → §2" in q(p, ".path").inner_text()
    hit(p, "#restart")
    assert q(p, ".path").inner_text() == "§1"
    hit(p, "#play")
    assert q(p, "#review").is_disabled() and read(p) == simple
    return {
        "passed": True,
        "twoEndings": True,
        "back": True,
        "restart": True,
        "manuscriptUnchanged": True,
    }


# edge cerca un punto reale della curva SVG e lo converte in coordinate dello schermo. Il clic
# destro deve consentire di reindirizzare la seconda scelta senza toccare la prima.
def edge(p):
    t = simple.replace("[Sinistra](#2)", "[Sinistra](#2) [Ripeti](#2)")
    setup(p, t)
    graph(p)
    path = q(p, '.target-line[data-edge="1-2"]')
    x, y = path.evaluate(
        "(a)=>{const p=a.getPointAtLength(a.getTotalLength()*.59).matrixTransform(a.getScreenCTM());return [p.x,p.y]}"
    )
    p.mouse.click(x, y, button="right")
    q(p, ".edge-choice").first.wait_for(timeout=2200)
    assert q(p, ".edge-choice").count() == 2
    q(p, ".edge-choice").nth(1).click()
    q(p, "#dest").select_option("3")
    hit(p, "#save-link")
    assert q(p, "#body").input_value() == "[Sinistra](#2) [Ripeti](#3) [Destra](#3)"
    assert commit(p) == "applied" and save(p) == t.replace("Ripeti](#2)", "Ripeti](#3)")
    return {
        "passed": True,
        "mouse": True,
        "twoChoices": True,
        "redirectedOnlySecond": True,
        "exactFile": True,
    }


# rightdrag simula un trascinamento con il pulsante destro e poi un clic sullo sfondo. Il nuovo
# paragrafo rimane in bozza.
def rightdrag(p):
    setup(p)
    graph(p)

    def xy(key):
        b = q(p, card(key)).bounding_box()
        return b["x"] + b["width"] / 2, b["y"] + b["height"] / 2

    p.mouse.move(*xy(1))
    p.mouse.down(button="right")
    p.mouse.move(*xy(3), steps=12)
    p.mouse.up(button="right")
    assert q(p, "#dest").input_value(timeout=2500) == "3"
    q(p, "#label").fill("Nuova uscita")
    hit(p, "#save-link")
    assert "[Nuova uscita](#3)" in q(p, "#body").input_value()
    p.wait_for_timeout(500)
    q(p, ".board").click(position={"x": 40, "y": 55}, button="right")
    hit(p, "#place-node")
    assert q(p, ".node").count() == 4 and read(p) == simple
    return {"passed": True, "drag": True, "blankRightClick": True, "onlyDraft": True}


# recovery chiede di creare proprio la destinazione mancante. Il confronto con ghost distingue la
# riparazione intenzionale da una nuova scena indipendente.
def recovery(p):
    setup(p, simple.replace("(#2)", "(#4)"))
    graph(p)
    hit(p, ".recover")
    assert (
        q(p, ".node.chosen").get_attribute("data-key") == "4"
        and "errore" not in q(p, "#checks").inner_text()
    )
    q(p, "#body").fill("Un altro ramo. [2]")
    assert commit(p) == "applied"
    assert read(p).endswith("### 4\nUn altro ramo. [2]\n\n")
    return {"passed": True, "explicitRepair": True}


# arrow personalizza una freccia, la ritrova dopo la riapertura e la ricarica da file. Con il
# rimescolamento verifichiamo che il colore e il tratteggio seguano la destinazione.
def arrow(p):
    setup(p)
    graph(p)

    def edit():
        x, y = q(p, '.target-line[data-edge="1-2"]').evaluate(
            "(a)=>{const p=a.getPointAtLength(a.getTotalLength()*.59).matrixTransform(a.getScreenCTM());return [p.x,p.y]}"
        )
        p.mouse.click(x, y, button="right")
        q(p, "#edge-dash").wait_for(timeout=2300)

    edit()
    hit(p, '[data-ink="Rubino"]')
    q(p, "#edge-dash").check()
    hit(p, "#save-arrow")

    def style():
        return q(p, '.target-line[data-edge="1-2"] + .arc').evaluate(
            'e=>[getComputedStyle(e).stroke,e.getAttribute("stroke-dasharray")]'
        )

    first = style()
    assert first == ["rgb(176, 45, 82)", "8 5"], first
    assert q(p, "#review").is_disabled() and read(p) == simple
    hit(p, "#close")
    graph(p)
    assert style() == first
    hit(p, "#map-panel")
    with p.expect_download() as ev:
        hit(p, "#export-map")
    fn = Path(temp) / "archi.mappa.json"
    ev.value.save_as(fn)
    closebox(p)
    edit()
    hit(p, '[data-ink="Auto"]')
    q(p, "#edge-dash").uncheck()
    hit(p, "#save-arrow")
    assert style() != first
    hit(p, "#map-panel")
    q(p, "#import-map").set_input_files(fn)
    q(p, ".box").wait_for(state="detached")
    assert style() == first
    hit(p, "#tools")
    hit(p, "#shuffle")
    hit(p, "#mix")
    assert q(p, '.target-line[data-edge="1-3"] + .arc').get_attribute("stroke-dasharray") == "8 5"
    assert commit(p) == "applied"
    graph(p)
    assert q(p, '.target-line[data-edge="1-3"] + .arc').get_attribute("stroke-dasharray") == "8 5"
    return {
        "passed": True,
        "arrowStyle": first,
        "session": True,
        "file": True,
        "tracksDestinationAfterShuffle": True,
    }


# bridge usa un campione protetto. L’interfaccia deve lasciare disponibili aspetto e prova
# bloccando le modifiche testuali.
def bridge(p):
    t = simple.replace("author: Test", "author: Test\nstudioBridge: test")
    setup(p, t)
    graph(p)
    q(p, card(2)).click(button="right")
    assert q(p, "#prop-title").is_disabled() and q(p, "#prop-tags").is_disabled()
    hit(p, '[data-paint="Viola"]')
    hit(p, "#prop-save")
    assert q(p, "#review").is_disabled() and q(p, "#new").is_disabled()
    hit(p, "#play")
    hit(p, "#restart")
    q(p, ".go-link").first.click()
    hit(p, "#play")
    hit(p, "#close")
    assert read(p) == t and disk(p) == t
    return {"passed": True, "readOnly": True, "playAndStyleOnly": True}


# main crea un contesto pulito per ogni scenario. Un caso che non si può completare riceve
# unresolved. accetta.py esige il risultato previsto e l’assenza di errori per ciascuna prova.
def main():
    for b in ["chromium", "firefox"]:
        browser = (
            pw.chromium.launch(executable_path=os.environ.get("CHROME") or None, args=["--disable-gpu"])
            if b == "chromium"
            else pw.firefox.launch()
        )
        rec = {"version": browser.version}
        data[b] = rec
        for case in sys.argv[3:] or [
            "arrow",
            "bridge",
            "properties",
            "mapping",
            "edge",
            "play",
            "rightdrag",
            "recovery",
            "matrix",
            "doubleundo",
            "notes",
            "visible",
            "ghost",
            "initial",
            "tabs",
            "early",
            "quota",
            "basic",
            "cycle",
            "collide",
        ]:
            global ctx, errors
            ctx = browser.new_context(
                locale="it-IT", service_workers="block", viewport={"width": 1366, "height": 845}
            )
            ctx.set_default_timeout(12000)
            ctx.route(
                "**/*",
                lambda r: (
                    r.continue_() if r.request.url.startswith((url, "blob:", "data:")) else r.abort()
                ),
            )
            errors = []
            try:
                rec[case] = globals()[case](page())
            except (
                AssertionError,
                PlaywrightError,
                OSError,
                ValueError,
                KeyError,
                TypeError,
                IndexError,
                RuntimeError,
            ) as e:
                traceback.print_exc()
                rec[case] = {"unresolved": str(e)[:200]}
            rec[case]["errors"] = errors[:6]
            print(b, case, rec[case], flush=True)
            ctx.close()
            out.write_text(json.dumps(data, ensure_ascii=False, indent=2))
        browser.close()


# La cartella temporanea contiene i download di confronto. All’uscita rimane il rapporto JSON
# indicato sulla riga di comando.
with tempfile.TemporaryDirectory() as temp, sync_playwright() as pw:
    data = {}
    main()
if site.is_dir():
    sv.shutdown()
