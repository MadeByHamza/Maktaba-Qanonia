// Pull the app's own law data at build time so the site and the app can never
// disagree. Source of truth: the app repo, branch texts/batch-1 (public).
// Every run fetches fresh; anything that does not line up stops the build
// instead of letting the site serve an old or partial list.
import fs from 'node:fs';
import path from 'node:path';

const REPO = process.env.APP_REPO || 'MadeByHamza/Maktaba-Qanounia';
const BRANCH = process.env.APP_BRANCH || 'texts/batch-1';
// The app repo is private: reading it needs a token that can see it. In CI that is
// the APP_REPO_TOKEN secret; locally it is the token used to push.
const TOKEN = process.env.APP_REPO_TOKEN || process.env.GH_TOKEN || '';
const ALLOW_SNAPSHOT = process.env.ALLOW_SNAPSHOT === '1';
const OUT = path.join(process.cwd(), 'src', 'data');

const fail = (msg) => {
  console.error(`\n[sync-app-data] BUILD STOPPED: ${msg}\n`);
  process.exit(1);
};

const headers = TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {};

async function getJson(url) {
  const res = await fetch(url, { headers: { ...headers, Accept: 'application/vnd.github+json' } });
  if (!res.ok) fail(`GitHub answered ${res.status} for ${url}`);
  return res.json();
}

async function getText(url) {
  const res = await fetch(url, { headers });
  if (!res.ok) fail(`GitHub answered ${res.status} for ${url}`);
  return res.text();
}

const raw = (p) => `https://raw.githubusercontent.com/${REPO}/${BRANCH}/${p}`;

console.log(`[sync-app-data] ${REPO} @ ${BRANCH}`);

// Without a credential the app repo is unreadable (it is private). Building from the
// committed snapshot is allowed only when ALLOW_SNAPSHOT=1 is set explicitly, and it
// is checked for internal consistency first, so it can never be a partial list.
if (!TOKEN) {
  if (!ALLOW_SNAPSHOT) {
    fail(
      'no APP_REPO_TOKEN, so the app repo cannot be read. Add a token that can read ' +
        `${REPO} as the APP_REPO_TOKEN secret, or set ALLOW_SNAPSHOT=1 to build from the ` +
        'committed snapshot (which cannot detect changes made in the app).',
    );
  }
  const manifestPath = path.join(OUT, '_manifest.json');
  if (!fs.existsSync(manifestPath)) fail('ALLOW_SNAPSHOT=1 but src/data/_manifest.json is missing');
  const snap = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (!Array.isArray(snap.order) || !snap.order.length) fail('the snapshot manifest has no order');
  for (const id of snap.order) {
    const f = path.join(OUT, `${id}.json`);
    if (!fs.existsSync(f)) fail(`the snapshot is missing ${id}.json`);
    const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (doc.document?.id !== id) fail(`${id}.json does not match its id in the manifest`);
    if (!Array.isArray(doc.articles) || !doc.articles.length) fail(`${id}.json carries no articles`);
    if (!snap.labels?.[id]) fail(`the snapshot has no label for ${id}`);
  }
  console.warn(
    `[sync-app-data] building from the committed snapshot of ${snap.commit.slice(0, 7)} ` +
      `(${snap.totals.texts} texts, ${snap.totals.articles} articles). ` +
      'It cannot see newer app commits until APP_REPO_TOKEN is set.',
  );
  process.exit(0);
}

// 1. What the app carries right now: resolve the branch to its commit, then its tree.
const ref = await getJson(`https://api.github.com/repos/${REPO}/git/ref/heads/${BRANCH}`);
const sha = ref?.object?.sha;
if (!sha) fail(`could not resolve ${REPO} ${BRANCH} to a commit`);
const tree = await getJson(`https://api.github.com/repos/${REPO}/git/trees/${sha}?recursive=1`);
if (tree.truncated) fail('the app tree came back truncated; refusing to build a partial library');

const dataPaths = tree.tree
  .map((t) => t.path)
  .filter((p) => /^assets\/data\/[^/]+\.json$/.test(p))
  .filter((p) => path.basename(p) !== 'provenance.json');
if (!dataPaths.length) fail('the app repo has no assets/data/*.json on this branch');

// 2. The app's own order and labels, read from the Dart file the app renders with.
const dart = await getText(raw('lib/library.dart'));
const orderBlock = dart.match(/kDocOrder\s*=\s*<String>\[([\s\S]*?)\];/);
const labelBlock = dart.match(/kDocLabels\s*=\s*<String,\s*String>\{([\s\S]*?)\};/);
if (!orderBlock) fail('kDocOrder not found in lib/library.dart');
if (!labelBlock) fail('kDocLabels not found in lib/library.dart');

const ORDER = [...orderBlock[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
const LABELS = {};
for (const m of labelBlock[1].matchAll(/'([^']+)'\s*:\s*'([^']*)'/g)) LABELS[m[1]] = m[2];

if (ORDER.length < 2) fail(`kDocOrder parsed as ${ORDER.length} ids`);
if (Object.keys(LABELS).length !== ORDER.length) {
  fail(`the app lists ${ORDER.length} texts but ${Object.keys(LABELS).length} labels`);
}

// 3. Fetch each law file and check it against the app's own list.
const files = {};
for (const p of dataPaths) {
  const id = path.basename(p, '.json');
  const text = await getText(raw(p));
  let doc;
  try {
    doc = JSON.parse(text);
  } catch (e) {
    fail(`${p} is not valid JSON (${e.message})`);
  }
  files[id] = text;
  if (!doc.document || !doc.document.id) fail(`${p} has no document.id`);
  if (doc.document.id !== id) fail(`${p} says document.id "${doc.document.id}" but the file is "${id}"`);
  if (!Array.isArray(doc.articles) || doc.articles.length === 0) fail(`${p} carries no articles`);
}

const missing = ORDER.filter((id) => !files[id]);
if (missing.length) fail(`the app lists texts with no data file: ${missing.join(', ')}`);

// The app may ship data files it does not put in the library (the repealed 1974
// code lives in the bundle but is not one of the texts). Those are not a drift
// risk: the site renders kDocOrder, and every id in it is checked above.
const extra = Object.keys(files).filter((id) => !ORDER.includes(id));
if (extra.length) {
  console.warn(
    `[sync-app-data] the app carries data files it does not list in kDocOrder, left out of the site: ${extra.join(', ')}`,
  );
}

// 3b. The app's own provenance per text: where it came from and when it was last
// consolidated. The library row shows this, so a reader knows what they are reading.
const provRaw = await getText(raw('assets/data/provenance.json'));
let prov;
try {
  prov = JSON.parse(provRaw);
} catch (e) {
  fail(`assets/data/provenance.json is not valid JSON (${e.message})`);
}

const MONTHS = ['يناير','فبراير','مارس','أبريل','ماي','يونيو','يوليوز','غشت','شتنبر','أكتوبر','نونبر','دجنبر'];
const arDate = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return '';
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
};
const boShort = (b) => {
  const num = /الجريدة الرسمية عدد\s*([0-9]+)/.exec(b);
  const greg = /\(([^)]*[0-9]{4})\)/.exec(b);
  if (num && greg) return `الجريدة الرسمية عدد ${num[1]}، ${greg[1]}`;
  if (num) return `الجريدة الرسمية عدد ${num[1]}`;
  return b.length > 70 ? `${b.slice(0, 70)}…` : b;
};

const provenance = {};
for (const id of ORDER) {
  const doc = JSON.parse(files[id]).document ?? {};
  const rec = prov[id] ?? {};
  const source = (rec.source_name ?? '').trim();
  // A row has one line to spare, so a long attribution is cut at the app's own
  // separator rather than rewritten: «رئاسة النيابة العامة، وحدة الدراسات…» → «رئاسة النيابة العامة».
  const sourceShort = source.split(/[—،(]/)[0].trim() || source;
  const date = arDate((doc.consolidation_date ?? '').trim());
  const bulletin = (rec.bulletin ?? '').trim();
  let line;
  if (date) line = sourceShort ? `المصدر: ${sourceShort} — تحين ${date}` : `تحين ${date}`;
  else if (bulletin) line = `النص كما نُشر — ${boShort(bulletin)}`;
  else line = 'النص كما نُشر';
  provenance[id] = { source, sourceShort, consolidation: date, bulletin, line };
}

// 4. Write the snapshot the site renders from, plus the manifest it reads.
fs.mkdirSync(OUT, { recursive: true });
for (const f of fs.readdirSync(OUT)) {
  if (f.endsWith('.json')) fs.rmSync(path.join(OUT, f));
}
let articles = 0;
const counts = {};
for (const id of ORDER) {
  fs.writeFileSync(path.join(OUT, `${id}.json`), files[id]);
  counts[id] = JSON.parse(files[id]).articles.length;
  articles += counts[id];
}

const commit = await getJson(`https://api.github.com/repos/${REPO}/commits/${sha}`);

const manifest = {
  repo: REPO,
  branch: BRANCH,
  commit: commit.sha,
  committedAt: commit.commit?.committer?.date ?? null,
  fetchedAt: new Date().toISOString(),
  order: ORDER,
  labels: LABELS,
  provenance,
  counts,
  totals: { texts: ORDER.length, articles },
};
fs.writeFileSync(path.join(OUT, '_manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

console.log(
  `[sync-app-data] ${ORDER.length} texts, ${articles} articles from ${commit.sha.slice(0, 7)}`,
);
