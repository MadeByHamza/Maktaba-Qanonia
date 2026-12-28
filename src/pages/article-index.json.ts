import type { APIRoute } from 'astro';
import { loadDoc, flattenChapters } from '../lib/library';

export const GET: APIRoute = () => {
  const ids = ['constitution','procedure_civile','criminal','labour','family','obligations',
    'immatriculation','arbitration','cybersecurity','eco_assessment','motivation',
    'droits_reels','judicial_commissioners','consumer','press','commerce','procedure_penale'];
  const out: { d: string; t: string; n: string; c: string }[] = [];
  for (const id of ids) {
    const doc = loadDoc(id);
    const chapters = flattenChapters(doc);
    for (const ch of chapters) {
      for (const a of ch.articles) out.push({ d: id, t: doc.label, n: a.number, c: ch.slug });
    }
  }
  return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json; charset=utf-8' } });
};
