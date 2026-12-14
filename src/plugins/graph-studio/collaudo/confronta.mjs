/*
Da una directory che contiene magebook-main e QA/rev{35,42}-native.magebook
compilare con magebook-main/node_modules/.bin/esbuild confronta.mjs --bundle --platform=node --outfile=confronta.cjs e lanciare node ../confronta.cjs dalla cartella magebook-main.
Il confronto riconosce le occorrenze [n] presenti nei due campioni specifici.
*/
// 17 · Controllo indipendente della destinazione dopo il rimescolamento
// Due paragrafi con numeri diversi possono contenere la stessa scena prima e dopo la permutazione.
// Per riconoscerla usiamo una firma del corpo, adatta ai due campioni descritti sopra.
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { indexBook } from './magebook-main/src/javascript/book-utils.ts'
import { splitBook, shuffle, plan } from './magebook-main/src/plugins/graph-studio/src/model.mjs'
let seed = 24121977
const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647
const hash = (s) => createHash('sha256').update(s).digest('hex')
// fingerprint separa il frontespizio dai capitoli e registra titolo, corpo, destinazioni e numeri
// da tenere fermi.
function fingerprint(doc) {
  const [front, ...parts] = doc.split(/^### /m)
  const ids = new Map(),
    records = [],
    pinned = []
  let count = 0
  for (const p of parts) {
    const i = p.indexOf('\n'),
      h = p.slice(0, i)
    const key = h.match(/\{#(.+)\}$/)?.[1] ?? h
    const body = p.slice(i + 1).replace(/\n+$/, '')
    // Ogni rinvio numerico breve viene ridotto a parentesi vuote prima di calcolare la firma. I
    // numeri reali vengono conservati separatamente per ricostruire i percorsi.
    const fingerprint = hash(body.replace(/\[\d+\]/g, '[]'))
    assert(!ids.has(key))
    ids.set(key, fingerprint)
    const targets = [...body.matchAll(/\[(\d+)\]/g)].map((t) => t[1])
    if (/^\d+$/.test(key)) count += targets.length
    if (!/^\d+$/.test(key) || key === '1' || body.includes('[flag-fixed]')) pinned.push([key, fingerprint])
    records.push({ fingerprint, title: h === key ? '' : h.replace(/ \{#.+\}$/, ''), targets })
  }
  assert.equal(new Set(ids.values()).size, parts.length)
  // Ora sostituiamo le destinazioni numeriche con le firme delle scene. Possiamo confrontare le
  // uscite nello stesso ordine anche se è cambiata la posizione dei capitoli.
  const links = records.map((n) => [
    n.fingerprint,
    n.title,
    n.targets.map((id) => {
      assert(ids.has(id))
      return ids.get(id)
    }),
  ])
  links.sort(([a], [b]) => a.localeCompare(b))
  return { front: hash(front), pinned, links, count, order: [...ids.values()] }
}
// Il numero di capitoli include le sezioni, mentre il numero di scelte atteso riguarda i paragrafi
// numerici.
for (const [v, chapters, choices] of [
  [35, 117, 206],
  [42, 124, 218],
]) {
  const doc = readFileSync('../QA/rev' + v + '-native.magebook', 'utf8')
  const base = splitBook(doc, indexBook(doc))
  const initial = fingerprint(doc)
  assert.equal(initial.count, choices)
  assert.equal(initial.links.length, chapters)
  const runs = 25
  // Per ciascuna delle 25 prove per campione si applicano le modifiche dall’ultima alla prima. La
  // sostituzione più a destra lascia ancora validi gli indici a sinistra.
  for (let r = 0; r < runs; r++) {
    const changed = shuffle(base.nodes, base.short, next)
    const result = plan(base, changed, indexBook)
    let written = doc
    for (const c of result.changes.slice().reverse())
      written = written.slice(0, c.from) + c.insert + written.slice(c.to)
    assert.equal(written, result.text)
    // Una permutazione deve cambiare l’ordine, mantenere i collegamenti verso le stesse scene,
    // conservare le chiavi fisse e lasciare invariato il frontespizio.
    const set = fingerprint(written)
    assert.notDeepEqual(set.order, initial.order)
    assert.deepEqual(set.links, initial.links)
    assert.deepEqual(set.pinned, initial.pinned)
    assert.equal(set.front, initial.front)
  }
  console.log(
    JSON.stringify({
      version: v,
      sha256: hash(doc),
      count: initial.links.length,
      choices: initial.count,
      includingSections: initial.links.reduce((s, n) => s + n[2].length, 0),
      trials: runs,
      allPass: true,
    }),
  )
}
