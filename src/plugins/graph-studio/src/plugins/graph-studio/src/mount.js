// 03 · Dalla barra di Magebook alla finestra del grafo
// Workspace è il componente da istanziare. Il suffisso ?inline chiede a Vite il CSS come stringa
// per inserirlo dentro la finestra.
import Workspace from './Workspace.svelte'
import style from './screen.css?inline'
import { connect } from './host.js'

// host viene dal pannello e contiene il libro e l’editor. done è la funzione da richiamare alla
// fine. connect prepara i controlli sulla sessione prima di mostrare la bozza.
/**
 * @param {import('./graph').Host} host
 * @param {(applied: boolean) => void} done
 */
export function openGraph(host, done) {
  const bridge = connect(host)
  // Il dialog nativo copre la finestra. showModal, chiamato più sotto, rende temporaneamente
  // inattivo il resto dell’editor.
  const dialog = document.createElement('dialog')
  dialog.setAttribute('aria-label', 'Graph Studio · Grafo delle scelte')
  dialog.id = 'magebook-graph-studio'
  dialog.style.cssText =
    'padding:0;margin:0;border:0;max-width:none;max-height:none;width:100vw;height:100dvh;overflow:hidden;background:#eff3f2;color:#163039;'
  const mount = document.createElement('div')
  dialog.append(mount)
  // Lo Shadow DOM mantiene gli stili del grafo circoscritti a questo contenitore. Il modo open
  // consente di ispezionare la finestra con gli strumenti del browser e con i test.
  const target = mount.attachShadow({ mode: 'open' })
  const css = document.createElement('style')
  css.textContent = style
  target.append(css)
  /** @type {Workspace} */
  let app
  // Per chiudere liberiamo prima il componente Svelte con i suoi eventi, poi il dialog e il suo
  // elemento HTML. La stessa pulizia serve se l’apertura fallisce a metà.
  function destroy() {
    app?.$destroy()
    dialog.close()
    dialog.remove()
  }
  // finish riceve true dopo l’applicazione al libro, false all’uscita senza applicare. Restituisce
  // la tastiera a CodeMirror, così Ctrl+Z agisce sul testo dell’editor principale.
  /** @param {boolean} applied */
  function finish(applied) {
    destroy()
    done(applied)
    host.editor.focus()
  }
  // Inseriamo il dialog nella pagina prima di creare Workspace. All’avvio il grafo misura l’area
  // visibile per centrare i nodi.
  try {
    document.body.append(dialog)
    dialog.showModal()
    app = new Workspace({ target, props: { bridge, finish } })
    // Gestiamo Esc durante la pressione del tasto. Dopo più pressioni il browser può chiudere
    // il dialogo anche se si annulla l’evento cancel, lasciando la bozza fuori portata.
    // Una pressione chiude il pannello corrente oppure chiede cosa fare delle modifiche.
    dialog.addEventListener('keydown', (event) => {
      event.stopPropagation()
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
      event.preventDefault()
      if (!event.repeat) app.dismiss()
    })
    // Manteniamo il percorso nativo per le richieste di chiusura inviate senza tastiera.
    dialog.addEventListener('cancel', (e) => {
      e.preventDefault()
      app.dismiss()
    })
  } catch (e) {
    destroy()
    throw e
  }
  // Il chiamante può rimuovere la finestra se Magebook smonta il pannello dall’esterno.
  return { destroy }
}
