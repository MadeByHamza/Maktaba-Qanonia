import { useEffect, useRef, useState } from 'react';

type Hit = { url: string; title: string; ref: string; excerpt: string };
type Row = { d: string; t: string; n: string; c: string };

const base = import.meta.env.BASE_URL.replace(/\/$/, '');

export default function SearchBox() {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[]>([]);
  const [numbers, setNumbers] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const pagefind = useRef<any>(null);
  const index = useRef<Row[] | null>(null);

  useEffect(() => {
    (async () => {
      try {
        pagefind.current = await import(/* @vite-ignore */ `${base}/pagefind/pagefind.js`);
        await pagefind.current.init();
        setReady(true);
      } catch { setReady(false); }
    })();
  }, []);

  useEffect(() => {
    const term = q.trim();
    if (!term) { setHits([]); setNumbers([]); return; }
    const t = setTimeout(async () => {
      setBusy(true);
      // article-number lookup, the app's own behaviour: 78-3 and 783 both find it
      const numeric = /^[\d\u0660-\u0669][\d\u0660-\u0669\-\s]*$/.test(term);
      if (numeric) {
        if (!index.current) index.current = await (await fetch(`${base}/article-index.json`)).json();
        const digits = term.replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660)).replace(/\s/g, '');
        const plain = digits.replace(/-/g, '');
        setNumbers((index.current || []).filter((r) => {
          const n = r.n.replace(/\s/g, '');
          return n === digits || n.replace(/-/g, '') === plain;
        }).slice(0, 30));
      } else setNumbers([]);

      if (pagefind.current && ready) {
        const res = await pagefind.current.search(term);
        const top = await Promise.all(res.results.slice(0, 20).map((r: any) => r.data()));
        setHits(top.map((d: any) => ({
          url: d.url,
          title: d.meta?.title || '',
          ref: d.meta?.ref || '',
          excerpt: d.excerpt || '',
        })));
      }
      setBusy(false);
    }, 220);
    return () => clearTimeout(t);
  }, [q, ready]);

  return (
    <div>
      <div className="searchbar">
        <svg className="ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.6-3.6" /></svg>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="بحث"
          aria-label="بحث"
          autoFocus
        />
        <span className="kbd">{busy ? '…' : 'esc'}</span>
      </div>

      {numbers.length > 0 && (
        <div className="res-group">
          <h3>بالمادة</h3>
          {numbers.map((r) => (
            <a className="result" key={`${r.d}-${r.c}-${r.n}`} href={`${base}/${r.d}/${r.c}#m-${r.n}`}>
              <div className="ref">{r.t} · المادة <span dir="ltr">{r.n}</span></div>
            </a>
          ))}
        </div>
      )}

      {hits.length > 0 && (
        <>
          <div className="summary"><span dir="ltr">{hits.length}</span> نتيجة</div>
          {hits.map((h) => (
            <a className="result" key={h.url} href={h.url}>
              <div className="ref">{h.ref}</div>
              <p dangerouslySetInnerHTML={{ __html: h.excerpt }} />
            </a>
          ))}
        </>
      )}

      {!busy && q.trim() && !hits.length && !numbers.length && (
        <div className="summary">لا نتائج.</div>
      )}
    </div>
  );
}
