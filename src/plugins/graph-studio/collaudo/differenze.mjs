// Confronto tra le due cartelle estratte. Avvio con node differenze.mjs cartella020 cartella021.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

async function leggi(cartella) {
  const radice = resolve(cartella, 'src/plugins/graph-studio/src')
  return {
    modello: await import(pathToFileURL(resolve(radice, 'model.mjs'))),
    mappa: await import(pathToFileURL(resolve(radice, 'layout.mjs'))),
    analisi: await import(pathToFileURL(resolve(radice, 'analysis.mjs'))),
  }
}

const prima = await leggi(process.argv[2])
const dopo = await leggi(process.argv[3])
const libro = { title: 'Prova dei percorsi', author: 'Collaudo' }
const prove = { grafi: 0, mappe: 0, permutazioni: 0, filtri: 0, massimoNodi: 0 }

// Un seme per libro consente di ripetere anche la successione dei collegamenti.
function casuale(seme) {
  return () => {
    seme = (seme * 16807) % 2147483647
    return seme / 2147483647
  }
}
function campione(n, seme) {
  const estrai = casuale(seme)
  return Array.from({ length: n }, (_, i) => {
    const key = String(i + 1)
    const arrivo = 1 + Math.floor(estrai() * n)
    const scelte =
      i === n - 1 ? '![][flag-final]' : '[Porta](#' + arrivo + ') [' + (i + 2) + '] [Vicolo](#' + arrivo + ')'
    const body = ['Scena ' + key + ' — Caffè 🌙', '[group]:<> ("Porto")', '\x60Nota [4]\x60', scelte].join(
      '\n',
    )
    return { uid: i + 1, key, title: 'Titolo ' + key, body, tail: '\n\n', group: 'Porto' }
  })
}
for (const n of [0, 1, 2, 3, 5, 8, 19, 50, 100, 500, 2000]) {
  for (let seme = 1; seme <= (n > 100 ? 1 : 6); seme++) {
    for (const brevi of [true, false]) {
      const nodi = campione(n, seme)
      const a = prima.modello.inspect(nodi, brevi)
      const b = dopo.modello.inspect(nodi, brevi)
      assert.deepStrictEqual(b, a)
      prove.grafi++
      prove.massimoNodi = Math.max(prove.massimoNodi, n)
      // Il grafo e la vecchia mappa devono poter essere riletti senza cambiare chiavi e stili.
      const pos = prima.mappa.arrange(a)
      assert.deepStrictEqual(dopo.mappa.arrange(b), pos)
      if (n > 1)
        pos[1] = { ...pos[1], paint: 'Viola', pin: true, arrows: { 2: { paint: 'Giada', dash: true } } }
      const testo = prima.mappa.exportMap(a, pos, libro)
      assert.equal(dopo.mappa.exportMap(b, pos, libro), testo)
      assert.deepStrictEqual(
        dopo.mappa.importMap(b, {}, libro, testo),
        prima.mappa.importMap(a, {}, libro, testo),
      )
      prove.mappe++
      for (const filtro of [
        'all',
        'group',
        'up',
        'down',
        'isolated',
        'endings',
        'fixed',
        'closed',
        'ending',
        'type',
      ]) {
        const chiave = filtro === 'group' ? 'Porto' : 'Inizio'
        assert.deepStrictEqual(
          dopo.analisi.filterGraph(b, filtro, chiave, b.start),
          prima.analisi.filterGraph(a, filtro, chiave, a.start),
        )
        prove.filtri++
      }
      if (n >= 3) {
        assert.deepStrictEqual(
          dopo.modello.shuffle(nodi, brevi, casuale(seme)),
          prima.modello.shuffle(nodi, brevi, casuale(seme)),
        )
        prove.permutazioni++
      }
    }
  }
}
console.log(JSON.stringify(prove, null, 2))
