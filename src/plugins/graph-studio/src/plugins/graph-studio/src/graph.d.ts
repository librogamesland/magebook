// Tipi condivisi dal grafo. Questo file descrive i dati letti e scritti dai moduli JavaScript.
// Non viene eseguito nel browser e non introduce un formato di salvataggio.
export type Host = Awaited<typeof import('../../../javascript/store').store>
export type Index = import('../../../javascript/book-utils').BookIndex
export type Backup = { id: string; time: number; text: string }

// uid resta stabile in memoria anche dopo il rimescolamento. key è la chiave visibile nel libro.
export interface Draft {
  uid: number
  key: string
  title: string
  body: string
  group: string
  tail: string
  header?: string
  originalKey?: string
  originalTitle?: string
  raw?: string
  start?: number
}

// Il testo e le posizioni iniziali esistono soltanto per i capitoli già presenti all’apertura.
export interface Original extends Draft {
  header: string
  originalKey: string
  originalTitle: string
  raw: string
  start: number
}
export interface Book {
  nodes: Original[]
  text: string
  prefix: string
  title: string
  author: string
  short: boolean
  protected: boolean
}

// Ogni scelta conserva i confini nel testo. Più scelte distinte possono formare una sola freccia.
export interface Token {
  start: number
  end: number
  targetAt: number
  key: string
  long: boolean
  raw: string
  label: string
  hint: string
}
export type Edge = { id: string; a: number; b: number; links: Token[] }
export type Issue = [uid: number, message: string]
export type Change = { from: number; to: number; insert: string }

// Dati di lettura calcolati dalla bozza. La posizione sullo schermo resta separata.
export interface Scene extends Draft {
  flags: string[]
  links: Token[]
  incoming: { from: number; key: string; t: Token }[]
  fromStart: boolean
  canEnd: boolean
  parents: number
  children: number
  kind: keyof typeof import('./analysis.mjs').roleColors
  prose: string
  summary: string
  words: number
  characters: number
}
export interface Graph {
  list: Scene[]
  byKey: Map<string, Scene>
  byId: Map<number, Scene>
  start?: number
  errors: Issue[]
  warnings: Issue[]
  edges: Edge[]
  choices: number
}

// Stile in memoria e rappresentazione nel file della mappa. Il file usa le chiavi del libro.
export type Point = { x: number; y: number }
export type Stroke = { paint: string; dash: boolean }
export interface Position extends Point {
  paint?: string
  pin?: boolean
  arrows?: Record<number, Stroke>
}
export type Positions = Record<number, Position>
export interface SavedPoint extends Point {
  paint?: string
  pin?: boolean
  lines?: [string, Stroke][]
}

// Il trascinamento dello sfondo non ha un nodo di partenza. Gli altri due gesti ne hanno uno.
export type Drag = Point & {
  right: boolean
  id: number
  px: number
  py: number
  to: Point
  moved: boolean
} & ({ kind: 'pan' } | { kind: 'node' | 'port'; uid: number; base: Position })
export type Snapshot = { nodes: Draft[]; selected: number | undefined }
export type Choice = {
  token: Token | null
  origin: number
  source: string
} & ({ add: Draft; at: Point } | { add: null; at: null })
