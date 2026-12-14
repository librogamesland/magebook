// 11 · Verificare che il libro conservi ciò che l’autore ha scritto
// Vitest esegue ogni caso it dentro il gruppo describe. expect confronta il risultato con quello
// atteso. toThrow richiede che il programma rifiuti un dato. Un rifiuto previsto fa passare il
// test.
// I nomi già presenti in inglese identificano le prove della 0.2.0 e restano riconoscibili nei
// rapporti precedenti.
import { describe, it, expect } from 'vitest'
import { indexBook } from '../../../javascript/book-utils'
import {
  splitBook,
  encode,
  inspect,
  tokens,
  plan,
  fresh,
  setChoice,
  toggle,
  shuffle,
  isProtected,
} from '../src/model.mjs'
import { arrange, line } from '../src/layout.mjs'

// Il testo viene prima interpretato dal vero indexBook di Magebook. Così il test usa lo stesso
// indice ricevuto dal plugin quando si apre il grafo.
const read = (text) => splitBook(text, indexBook(text))
// roundtrip legge e ricompone una pagina senza modificarla. Devono coincidere il testo originale e
// quello ricostruito. Il piano di scrittura deve essere vuoto.
const roundtrip = (text) => {
  const b = read(text)
  expect(encode(b, b.nodes)).toBe(text)
  expect(plan(b, b.nodes, indexBook).changes).toEqual([])
}
// checkChanges applica manualmente gli interventi di plan dalla fine verso l’inizio. Il risultato
// deve coincidere sia con la previsione del piano sia con la ricostruzione dell’intero libro.
function checkChanges(b, nodes) {
  const r = plan(b, nodes, indexBook)
  let src = b.text
  for (const c of r.changes.slice().reverse()) src = src.slice(0, c.from) + c.insert + src.slice(c.to)
  expect(src).toBe(r.text)
  expect(src).toBe(encode(b, nodes))
  return src
}
// Conservazione del sorgente. Ogni esempio isola una particolarità, dal libro ancora vuoto alle
// righe bianche e agli identificatori con zeri iniziali.
describe('Source preservation with the native index', () => {
  const texts = [
    '',
    '# Senza paragrafi\n\n',
    '### 1',
    '### 1\n',
    '### 1\n\n### 2\n\n',
    '### 1\nx\n### 2\ny',
    '# Titolo\ncustom: αè∑\n\n  ### Parola {#2}  \n![][flag-fixed]\n[group]:<> ("C")\n\n[2]  \n\n',
    '# Titolo\n\n### Regole\n\n### P {#1}\n[Esci](#Regole) [1]\n',
    '### 1\n\n \n \n\n### 2\n\n  scrittura  \n\n\n',
    '### 1\n![flag-final]\n👀 €\n',
    '### 1\n8 = 2³\n\n### 00000000000000000000000001\nRitorna [1]',
  ]
  // Ogni stringa della lista diventa una prova distinta. Il numero della prova parte da uno,
  // mentre l’indice JavaScript parte da zero.
  texts.forEach((s, i) => it('preserves sample ' + (i + 1), () => roundtrip(s)))
  it('creates a first node after the title page', () => {
    const b = read('# Prova')
    expect(checkChanges(b, [fresh([], 1)])).toBe('# Prova\n\n### 1\n\n')
  })
  // Cambiare un paragrafo in mezzo al libro deve produrre una sola modifica e lasciare intatti i
  // due vicini.
  it('edits the middle chapter without reformatting neighbors', () => {
    const b = read('### 1\nabc\n\n### 2\nTè\n\n### 3\nz')
    const nodes = b.nodes.map((n) => (n.key === '2' ? { ...n, title: 'Caffè' } : n))
    expect(checkChanges(b, nodes)).toBe('### 1\nabc\n\n### Caffè {#2}\nTè\n\n### 3\nz')
    expect(plan(b, nodes, indexBook).changes.length).toBe(1)
  })
  it('removes a chapter and preserves all other slices', () => {
    const b = read('### 1\nabc\n\n### 2\nTè\n\n### 3\nz')
    expect(checkChanges(b, [b.nodes[0], b.nodes[2]])).toBe('### 1\nabc\n\n### 3\nz')
  })
})
// Modifiche puntuali. Tre rinvii allo stesso numero devono rimanere selezionabili separatamente
// anche se sul grafo condividono la freccia.
describe('Occurrence-level editing', () => {
  const body = '[Prima](#2) [2] [Di nuovo]( #2 ) [Web](https://example.org)'
  it('keeps three occurrences in source order', () => {
    expect(tokens(body).map((t) => t.key)).toEqual(['2', '2', '2'])
    const b = read('### 1\n' + body + '\n### 2\nFine')
    expect(inspect(b.nodes, true).edges.length).toBe(1)
    expect(inspect(b.nodes, true).choices).toBe(3)
  })
  // L’indice 1 è la seconda scelta. Confrontiamo l’intero corpo per scoprire modifiche
  // involontarie alle altre due.
  it('updates just the second occurrence', () => {
    expect(setChoice(body, tokens(body)[1], '3', '')).toBe(body.replace('[2]', '[3]'))
  })
  it('keeps spacing of extended destinations', () => {
    expect(setChoice(body, tokens(body)[2], '34', 'Di nuovo')).toBe(body.replace(' #2 ', ' #34 '))
  })
  it('removes only the selected occurrence', () => {
    expect(setChoice(body, tokens(body)[0], null, '')).toBe(body.slice('[Prima](#2)'.length))
  })
  // Quando i rinvii brevi sono disattivati, [](#1) permette al lettore di mostrare la destinazione
  // aggiornata senza una vecchia etichetta numerica.
  it('honors disableShortLinks', () => {
    const b = read('disableShortLinks: true\n### 1\n[2] [Sì](#1)')
    expect(inspect(b.nodes, b.short).choices).toBe(1)
    expect(setChoice('', null, '1', '', b.short)).toBe('[](#1)')
  })
  it('ignores group and flag lines', () =>
    expect(tokens('![][flag-fixed]\n[group]:<> ("C")\n[1]')).toHaveLength(1))
  // Se una lettera aggiunta in testa ha spostato gli indici, il rinvio letto prima della modifica
  // deve essere rifiutato.
  it('does not absorb a stale offset', () =>
    expect(() => setChoice('a' + body, tokens(body)[1], '3', '')).toThrow())
  it('protects invalid labels', () => expect(() => setChoice('', null, '2', '[x]')).toThrow())
  it('can toggle the exact native flag without normalizing other content', () => {
    expect(toggle(toggle(body, 'final'), 'final')).toBe(body)
  })
})
// Controlli prima della scrittura. Provare una chiave duplicata, una destinazione assente e le due
// forme di protezione dei progetti provenienti da Studio.
describe('Preflight', () => {
  for (const [name, text] of [
    ['duplicate', '### 1\n### 1'],
    ['missing', '### 1\n[2]'],
    ['bridge', 'studioBridge: x\n### 1'],
    ['sentinel', '### 1\n![][flag-gbs25-abc]'],
  ]) {
    it('blocks ' + name, () => {
      const b = read(text)
      expect(() => plan(b, b.nodes, indexBook)).toThrow()
    })
  }
  it('blocks a heading inside a paragraph body', () => {
    const b = read('### 1\nBody')
    expect(() => plan(b, [{ ...b.nodes[0], body: 'Paragraph\n### 3' }], indexBook)).toThrow()
  })
  // Proteggere anche una bozza in cui il marcatore di rientro è stato introdotto a mano dopo
  // l’apertura.
  it('checks a newly added bridge marker too', () => {
    expect(isProtected('### 1\n![][flag-gbs25-77]')).toBe(true)
    const b = read('### 1\nBody')
    expect(() => plan(b, [{ ...b.nodes[0], body: '![][flag-gbs25-77]' }], indexBook)).toThrow()
  })
  // Simuliamo un parser che restituisce un’interpretazione divergente. La verifica deve fermare il
  // trasferimento anche quando il testo sembra plausibile al grafo.
  it('compares host interpretation before writing', () => {
    const b = read('### 1\n[1]')
    expect(() => plan(b, b.nodes, () => indexBook('### 1\nNo link'))).toThrow()
  })
})
// Prove su strutture grandi. Controlliamo identità delle scene, numero di uscite e comportamento
// con catene lunghe e scelte che rimandano allo stesso nodo.
describe('Editing at scale', () => {
  it('keeps the start, named section, flags and link multiplicities while shuffling', () => {
    const b = read(
      '# Titolo\n### Prefazione\n[2]\n### 1\n[Due](#2) [2]\n### Due {#2}\n[2] [3]\n### 3\n![][flag-fixed]\n[4]\n### Quattro {#4}\n[2]',
    )
    const next = shuffle(b.nodes, b.short, () => 0)
    const v = read(checkChanges(b, next)).nodes
    expect(v.map((n) => n.key)).toEqual(['Prefazione', '1', '2', '3', '4'])
    expect(v.map((n) => n.body)).toEqual(['[4]', '[Due](#4) [4]', '[4]', '![][flag-fixed]\n[2]', '[4] [3]'])
    expect(v[4].title).toBe('Due')
  })
  // Il seme fisso rende ripetibili cento rimescolamenti. Se una prova fallisce possiamo rieseguire
  // la medesima sequenza.
  it('retains the exact target identity over 100 deterministic permutations', () => {
    let seed = 2831
    const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const b = read(
      Array.from(
        { length: 43 },
        (_, i) => '### N' + i + ' {#' + (i + 1) + '}\n[' + (i + 1) + '] [Testo](#' + ((i % 9) + 1) + ') [1]',
      ).join('\n\n'),
    )
    // paths identifica le destinazioni dai titoli distinti di questo campione. Una scelta può
    // cambiare numero, ma deve portare alla stessa scena.
    const paths = (nodes) =>
      nodes
        .map((n) => [n.title, tokens(n.body).map((t) => nodes.find((k) => k.key === t.key).title)])
        .sort((a, b) => a[0].localeCompare(b[0]))
    const original = paths(b.nodes)
    for (let i = 0; i < 100; i++) {
      const n = shuffle(b.nodes, true, rng)
      expect(paths(read(checkChanges(b, n)).nodes)).toEqual(original)
    }
  })
  // La catena di duemila paragrafi verifica che il percorso si possa esplorare senza esaurire la
  // pila delle chiamate ricorsive.
  it('handles a 2000-node chain without recursively walking the graph', () => {
    const b = read(
      Array.from(
        { length: 2000 },
        (_, i) => '### ' + (i + 1) + '\n' + (i === 1999 ? '![][flag-final]' : '[' + (i + 2) + ']'),
      ).join('\n\n'),
    )
    const g = inspect(b.nodes, b.short)
    expect(g.edges).toHaveLength(1999)
    expect(Object.keys(arrange(g))).toHaveLength(2000)
    expect(plan(b, b.nodes, indexBook).changes).toEqual([])
  })
  // Un arco verso se stessi deve generare una curva SVG con coordinate finite.
  it('draws a finite self-loop', () => {
    const a = { x: 0, y: 0 }
    expect(line(a, a)).not.toContain('NaN')
  })
})
