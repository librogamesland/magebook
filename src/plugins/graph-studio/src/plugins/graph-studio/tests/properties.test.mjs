// 12 · Proprietà, raggiungibilità e salvataggio della mappa
// Il campione contiene due scelte da §1 a §2, un percorso fino al finale §3 e un ciclo isolato §4
// ↔ §5. Permette di vedere come si comportano più funzioni sugli stessi dati.
import { describe, it, expect } from 'vitest'
import { indexBook } from '../../../javascript/book-utils'
import { splitBook, plan, inspect, setChoice, tokens, fresh, shuffle, toggle } from '../src/model.mjs'
import { groupColor, readFields, writeFields, filterGraph, withoutNotes } from '../src/analysis.mjs'
import { arrange, importMap, exportMap, reposition } from '../src/layout.mjs'

// Il campione viene interpretato sia dall’indice nativo sia dalle funzioni del plugin. Le prove
// successive ne ricavano variazioni indipendenti.
const read = (text) => splitBook(text, indexBook(text))
const doc =
  '# Prova\nauthor: Test\n### Inizio {#1}\n[Corri](#2) [Resta](#2)\n### Lago {#2}\n[3]\n### Casa {#3}\n![][flag-final]\nIl viaggio finisce.\n### 4\n[5]\n### 5\n[4]'
const b = read(doc),
  g = inspect(b.nodes, true)
const one = g.byKey.get('1'),
  init = readFields(one, {})
// put parte dai valori reali della scheda e sovrascrive soltanto i campi indicati dal test. Simula
// la conferma in saveProps.
function put(fields) {
  return writeFields(one, init, { ...init, ...fields }, toggle)
}
// data ricostruisce il libro dopo aver cambiato il corpo del primo nodo. plan chiede un secondo
// parere al parser nativo.
function data(body) {
  return plan(b, [{ ...b.nodes[0], body }, ...b.nodes.slice(1)], indexBook).text
}

describe('Proprietà native', () => {
  it('Conferma senza modifiche', () => expect(data(put({}))).toBe(doc))
  // La prova controlla ciò che Magebook legge effettivamente dalla pagina prodotta, compresa
  // l’unicità di una destinazione ripetuta nel suo indice.
  it('Gruppo, contrassegni e blocco visibili al parser Magebook', () => {
    const text = data(put({ group: 'La valle', tags: 'luogo, indizio', fixed: true }))
    const c = indexBook(text).chapters[0]
    expect(c.group).toBe('La valle')
    expect(c.flags.sort()).toEqual(['fixed', 'indizio', 'luogo'])
    expect(c.links).toEqual(['2'])
  })
  it('Cambia solo il finale esplicito richiesto', () => {
    const n = g.byKey.get('3'),
      i = readFields(n, {})
    expect(writeFields(n, i, { ...i, ending: 'death' }, toggle)).toBe('![][flag-death]\nIl viaggio finisce.')
  })
  // Le tre prove di rifiuto tutelano i nomi riservati, i dati di rientro e la distinzione tra una
  // nota libera e un contrassegno.
  it('Rifiuta un nome di proprietà riservata', () => expect(() => put({ group: 'constructor' })).toThrow())
  it('Nessuna sovrascrittura dei contrassegni di sistema', () =>
    expect(() => put({ tags: 'gbs25-final' })).toThrow())
  it('Rifiuta marcatori inglobati nella nota', () => expect(() => put({ note: '![][flag-final]' })).toThrow())
  // Nella citazione bibliografica [2] deve rimanere scritto 2. Gli altri rinvii appartengono alla
  // storia e devono seguire lo spostamento della scena.
  it('Preserva il rinvio in una nota anche se il numero cambia', () => {
    const tmp = read(data(put({ note: 'Fonte [2]' })))
    const shuffled = shuffle(tmp.nodes, true, () => 0)
    const result = plan(tmp, shuffled, indexBook).text
    expect(result).toContain('Fonte [2]')
    expect(result).toContain('[Corri](#5) [Resta](#5)')
    expect(inspect(shuffled, true).choices).toBe(5)
  })
  // L’emoji occupa due unità UTF-16. Se la mascheratura alterasse la lunghezza, la sostituzione
  // del rinvio comincerebbe dalla posizione sbagliata.
  it('Rinvio dopo annotazione con emoji e più righe', () => {
    const tick = String.fromCharCode(96)
    const x = tick + '😀\n[1]' + tick + ' [Via](#2)'
    expect(withoutNotes(x)).toHaveLength(x.length)
    expect(tokens(x)).toHaveLength(1)
    expect(setChoice(x, tokens(x)[0], '3', 'Via')).toBe(x.replace('#2', '#3'))
  })
  it('Blocca annotazioni incomplete prima del rimescolamento', () =>
    expect(() => shuffle([{ ...one, body: '\x60Nota [2]' }, ...b.nodes.slice(1)], true)).toThrow(
      /annotazioni/,
    ))
  it('Mantiene un rinvio numerico personalizzato con avviso', () => {
    const gr = inspect([{ ...one, body: '[3](#2)' }, ...b.nodes.slice(1)], true)
    expect(gr.warnings.some((x) => x[1].includes('Testo numerico'))).toBe(true)
  })
  it('Non assegna la chiave di una destinazione mancante', () =>
    expect(fresh([{ ...one, body: '[2]' }], 7).key).toBe('3'))
  it('Impedisce di produrre un file vuoto eliminando il solo capitolo', () =>
    expect(() => plan(read('### 1\nCiao'), [], indexBook)).toThrow(/vuoto/))
})
// La funzione locale keys restituisce le chiavi leggibili dei risultati. styled è una mappa con un
// nodo fissato e una freccia personalizzata.
describe('Analisi e mappa', () => {
  const keys = (kind, k = '', uid = 1) => filterGraph(g, kind, k, uid).map((x) => x.key)
  const pos = arrange(g)
  const styled = {
    ...pos,
    1: { x: 195, y: 257, pin: true, paint: 'Viola', arrows: { 2: { paint: 'Giada', dash: true } } },
  }
  const json = exportMap(g, styled, b)
  // Due azioni dallo stesso punto valgono due scelte ma un solo predecessore distinto. Il ciclo
  // isolato verifica che avere un ingresso non basti per essere raggiungibili.
  it('Distingue archi, scelte e predecessori', () => {
    expect(g.choices).toBe(5)
    expect(g.edges.length).toBe(4)
    expect(g.byKey.get('2').parents).toBe(1)
    expect(g.byKey.get('2').incoming.length).toBe(2)
  })
  it('Trova un ciclo isolato pur in presenza di ingressi', () => expect(keys('isolated')).toEqual(['4', '5']))
  it('Identifica i percorsi senza finale accessibile', () => expect(keys('closed')).toEqual(['4', '5']))
  it('Risalita verso la partenza', () => expect(keys('up', '', 2)).toEqual(['1', '2']))
  it('Ramo dalla selezione', () => expect(keys('down', '', 2)).toEqual(['2', '3']))
  it('Percorsi dalla partenza alla destinazione', () =>
    expect(keys('ending', '', 3)).toEqual(['1', '2', '3']))
  it('Esclude un obiettivo irraggiungibile dai percorsi validi', () =>
    expect(keys('ending', '', 5)).toEqual([]))
  it('Filtro finale e conteggi indicativi', () => {
    expect(keys('type', 'Finale')).toEqual(['3'])
    expect(g.byKey.get('3').words).toEqual(3)
    expect(g.byKey.get('3').characters).toEqual('Il viaggio finisce.'.length)
  })
  it('Colori deterministici per gruppo', () => expect(groupColor('Foresta')).toBe(groupColor('Foresta')))
  it('Conserva i nodi fissati al riordino per livelli', () =>
    expect(reposition(g, styled)[1]).toEqual(styled[1]))
  // Verifichiamo la presenza degli stili nel JSON e l’assenza di una frase del manoscritto, poi
  // ricarichiamo la mappa.
  it('Esporta e importa solo la mappa, inclusi gli archi', () => {
    expect(json).not.toContain('Il viaggio')
    expect(importMap(g, pos, b, json)[1]).toEqual(styled[1])
  })
  // I casi successivi alterano una sola proprietà alla volta. Un file da rifiutare non deve
  // lasciare una disposizione aggiornata solo in parte.
  it('Rifiuta una mappa con chiavi duplicate', () => {
    const d = JSON.parse(json)
    d.points[0][0] = '2'
    expect(() => importMap(g, pos, b, JSON.stringify(d))).toThrow()
  })
  it('Rifiuta coordinate non valide senza spostare nodi', () => {
    const d = JSON.parse(json)
    d.points[0][1].x = null
    expect(() => importMap(g, pos, b, JSON.stringify(d))).toThrow()
    expect(pos).toEqual(arrange(g))
  })
  it('Rifiuta uno stile non riconosciuto', () =>
    expect(() => importMap(g, pos, b, json.replace('Giada', 'Blu sconosciuto'))).toThrow())
  it('Rifiuta un libro diverso', () =>
    expect(() => importMap(g, pos, { ...b, title: 'Altro' }, json)).toThrow())
})
