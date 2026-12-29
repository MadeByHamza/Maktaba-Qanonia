import fs from 'node:fs';
import path from 'node:path';

export type Article = {
  number: string;
  chapter_path: string[];
  text: string;
  amendment_note?: string;
};

export type Chapter = {
  level: number;
  keyword: string;
  label: string;
  name: string;
  title: string;
  has_title: boolean;
  children: Chapter[];
};

export type Doc = {
  id: string;
  label: string;
  title: string;
  term: string;
  articles: Article[];
  chapters: Chapter[];
  preamble?: { title: string; paragraphs: string[] };
};

// Order and short labels are the app's own (lib/library.dart: kDocOrder, kDocLabels).
// The build fetches them from the app repo before rendering (scripts/sync-app-data.mjs),
// so they are read here, never copied by hand.
const DATA = path.join(process.cwd(), 'src/data');

type Manifest = {
  repo: string;
  branch: string;
  commit: string;
  committedAt: string | null;
  fetchedAt: string;
  order: string[];
  labels: Record<string, string>;
  provenance: Record<
    string,
    { source: string; sourceShort: string; consolidation: string; bulletin: string; line: string }
  >;
  counts: Record<string, number>;
  totals: { texts: number; articles: number };
};

export const MANIFEST: Manifest = JSON.parse(
  fs.readFileSync(path.join(DATA, '_manifest.json'), 'utf8'),
);

export const ORDER = MANIFEST.order;
const LABELS = MANIFEST.labels;

/** Where each text comes from and when it was last consolidated, from the app's own data. */
export const PROVENANCE = MANIFEST.provenance;

// Book-spine tiles: the app's colours and letters (lib/screens/home_screen.dart, lib/theme.dart).
// Six texts have no tile in the app yet; these reuse the same family so a tile is never invented
// outside it.
export const SPINE: Record<string, { color: string; letter: string }> = {
  constitution: { color: '#0F4A38', letter: 'د' },
  family: { color: '#6E2B2B', letter: 'أ' },
  labour: { color: '#1F3D5C', letter: 'ش' },
  criminal: { color: '#2C2A27', letter: 'ج' },
  obligations: { color: '#3E2E4F', letter: 'و' },
  procedure_civile: { color: '#4A3B2A', letter: 'م' },
  immatriculation: { color: '#2F4A46', letter: 'ح' },
  arbitration: { color: '#3E2E4F', letter: 'أ' },
  cybersecurity: { color: '#1F3D5C', letter: 'أ' },
  eco_assessment: { color: '#0F4A38', letter: 'ت' },
  motivation: { color: '#2C2A27', letter: 'ت' },
  judicial_commissioners: { color: '#6E2B2B', letter: 'م' },
  consumer: { color: '#4A3B2A', letter: 'ح' },
  press: { color: '#2F4A46', letter: 'ص' },
  commerce: { color: '#3E2E4F', letter: 'ت' },
  procedure_penale: { color: '#2C2A27', letter: 'م' },
  droits_reels: { color: '#2F4A46', letter: 'ع' },
  data_protection: { color: '#1F3D5C', letter: 'م' },
  societes: { color: '#3E2E4F', letter: 'ش' },
  organisation_judiciaire: { color: '#4A3B2A', letter: 'ت' },
};

const withoutProvenance = ORDER.filter((id) => !MANIFEST.provenance?.[id]?.line);
if (withoutProvenance.length) {
  throw new Error(
    `The app carries texts with no provenance line: ${withoutProvenance.join(', ')}. ` +
      'The sync reads assets/data/provenance.json and each consolidation date; ' +
      'the build stops rather than show a row with no source.',
  );
}

const withoutTile = ORDER.filter((id) => !SPINE[id]);
if (withoutTile.length) {
  throw new Error(
    `The app carries texts this site has no spine tile for: ${withoutTile.join(', ')}. ` +
      'Add them to SPINE in src/lib/library.ts; the build stops rather than invent one.',
  );
}

export function loadDoc(id: string): Doc {
  const raw = JSON.parse(fs.readFileSync(path.join(DATA, `${id}.json`), 'utf8'));
  return {
    id,
    label: LABELS[id],
    title: raw.document.title,
    term: raw.document.article_term || raw.document.word || 'المادة',
    articles: raw.articles,
    chapters: raw.chapters ?? [],
    preamble: raw.preamble,
  };
}

export function loadDocs(): Doc[] {
  return ORDER.map(loadDoc);
}

export type FlatChapter = {
  slug: string;
  title: string;
  path: string[];
  depth: number;
  articles: Article[];
};

/** Chapters flattened in reading order; articles are matched by their full chapter path. */
export function flattenChapters(doc: Doc): FlatChapter[] {
  const out: FlatChapter[] = [];
  const walk = (list: Chapter[], parents: string[]) => {
    for (const c of list) {
      const full = [...parents, c.title];
      out.push({
        slug: `c${out.length + 1}`,
        title: c.title,
        path: full,
        depth: c.level,
        articles: doc.articles.filter((a) => a.chapter_path.join('|') === full.join('|')),
      });
      if (c.children?.length) walk(c.children, full);
    }
  };
  walk(doc.chapters, []);

  // Articles whose chapter path is not in the tree (or a text with no tree at all)
  // must still be reachable: give them a chapter of their own rather than drop them.
  const placed = new Set(out.flatMap((c) => c.articles));
  const leftovers = doc.articles.filter((a) => !placed.has(a));
  const groups = new Map<string, Article[]>();
  for (const a of leftovers) {
    const key = a.chapter_path.join('|') || doc.label;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(a);
  }
  for (const [key, list] of groups) {
    const path = key === doc.label ? [doc.label] : key.split('|');
    out.push({ slug: `c${out.length + 1}`, title: path[path.length - 1], path, depth: path.length, articles: list });
  }

  return out;
}

export function stats() {
  const docs = loadDocs();
  const articles = docs.reduce((n, d) => n + d.articles.length, 0);
  return { docs, articles, texts: docs.length };
}

export const NUM = (n: number) => n.toLocaleString('en-US');
