// 📖 Livre : le roman, chapitre par chapitre.
// Les textes sont dans livre/01.md, livre/02.md… et la liste dans livre/sommaire.json.
import { load, save } from '../store.js';
import { esc, pageHead } from '../utils.js';

const DEFAULTS = { last: 0, pos: 0, read: [], size: 19, updated: 0 };
const loadLivre = () => load('livre', DEFAULTS);
const two = (n) => String(n).padStart(2, '0');

let book = null;            // sommaire
const texts = new Map();    // chapitres déjà chargés
let stopScroll = null;
let shown = 0;              // chapitre déjà à l'écran (pour ne pas bouger la page)

const askedChapter = () => Number(new URLSearchParams(location.hash.split('?')[1] || '').get('ch')) || 0;

// Mise en forme très simple : ## partie, ![légende](image), *italique*, --- séparation
function toHTML(md) {
  const inline = (t) => esc(t).replace(/\*([^*]+)\*/g, '<em>$1</em>');
  return md.trim().split(/\n\s*\n/).map((b) => {
    const t = b.trim();
    const img = t.match(/^!\[(.*?)\]\((.+?)\)$/);
    if (img) return `<figure><img src="livre/img/${esc(img[2])}" alt="${esc(img[1])}" width="1200" height="760" loading="lazy" decoding="async" onerror="this.parentNode.remove()"></figure>`;
    if (t.startsWith('## ')) return `<h2>${inline(t.slice(3))}</h2>`;
    if (/^(---|\*\*\*)$/.test(t)) return '<div class="book-sep" aria-hidden="true">✦</div>';
    return `<p>${inline(t.replace(/\n/g, ' '))}</p>`;
  }).join('');
}

async function getText(url, json) {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(url);
  return json ? r.json() : r.text();
}

export default {
  id: 'livre',
  title: 'Livre',
  icon: '📖',
  render(root) {
    if (stopScroll) stopScroll();
    const alive = () => root.isConnected;

    const list = () => {
      shown = 0;
      const s = loadLivre();
      const done = new Set(s.read);
      const all = book.parties.flatMap((p) => p.chapitres);
      const last = all.find((c) => c.n === s.last);
      root.innerHTML = `
        ${pageHead('📖', book.titre, esc(book.sousTitre))}
        <a class="btn primary book-go" href="#livre?ch=${last ? last.n : 1}">${last ? `Reprendre : chapitre ${last.n}` : 'Commencer la lecture'}</a>
        ${book.parties.map((p) => `
          <section class="card book-part">
            <h2>${esc(p.titre)}</h2>
            ${p.chapitres.map((c) => `<a class="book-ch" href="#livre?ch=${c.n}">
              <span class="book-n">${c.n}</span><span class="grow">${esc(c.titre)}</span>
              ${done.has(c.n) ? '<span class="book-ok" aria-label="Lu">✓</span>' : ''}</a>`).join('')}
          </section>`).join('')}
        ${book.note ? `<p class="muted small">${esc(book.note)}</p>` : ''}`;
    };

    const chapter = (n) => {
      const all = book.parties.flatMap((p) => p.chapitres);
      const c = all.find((x) => x.n === n);
      if (!c) { list(); return; }
      const s = loadLivre();
      const resume = s.last === n && shown !== n ? s.pos : 0;
      shown = n;
      const prev = all.find((x) => x.n === n - 1);
      const next = all.find((x) => x.n === n + 1);
      root.innerHTML = `
        <div class="book-bar">
          <a class="btn ghost" href="#livre">‹ Sommaire</a>
          <div class="row"><button class="btn" data-size="-1" aria-label="Texte plus petit">A−</button><button class="btn" data-size="1" aria-label="Texte plus grand">A+</button></div>
        </div>
        <article class="book" style="font-size:${s.size}px">
          <p class="book-kicker">Chapitre ${n}</p>
          <h1>${esc(c.titre)}</h1>
          ${toHTML(texts.get(n))}
        </article>
        <nav class="book-nav" aria-label="Chapitres">
          ${prev ? `<a class="btn" href="#livre?ch=${prev.n}">‹ Précédent</a>` : '<span></span>'}
          ${next ? `<a class="btn primary" href="#livre?ch=${next.n}">Chapitre ${next.n} ›</a>` : '<a class="btn" href="#livre">Sommaire</a>'}
        </nav>`;
      const art = root.querySelector('.book');
      const ratio = () => {
        const h = art.offsetHeight - window.innerHeight;
        return h > 0 ? Math.max(0, Math.min(1, (window.scrollY - art.offsetTop) / h)) : 1;
      };
      const keep = (pos) => {
        const v = loadLivre();
        v.last = n; v.pos = pos;
        if (pos > 0.95 && !v.read.includes(n)) v.read.push(n);
        save('livre', v);
      };
      root.querySelectorAll('[data-size]').forEach((b) => b.addEventListener('click', () => {
        const v = loadLivre();
        v.size = Math.max(15, Math.min(28, v.size + Number(b.dataset.size) * 2));
        const r = ratio();
        save('livre', v);
        art.style.fontSize = `${v.size}px`;
        window.scrollTo(0, art.offsetTop + r * (art.offsetHeight - window.innerHeight));
      }));
      if (resume > 0.01 && resume < 0.95) {
        requestAnimationFrame(() => { if (alive()) window.scrollTo(0, art.offsetTop + resume * (art.offsetHeight - window.innerHeight)); });
      }
      let timer;
      const onScroll = () => { clearTimeout(timer); timer = setTimeout(() => { if (alive()) keep(ratio()); }, 1200); };
      window.addEventListener('scroll', onScroll, { passive: true });
      stopScroll = () => { clearTimeout(timer); window.removeEventListener('scroll', onScroll); stopScroll = null; };
      if (s.last !== n) keep(0);
    };

    const show = async () => {
      const n = askedChapter();
      try {
        if (!book) book = await getText('livre/sommaire.json', true);
        if (n && !texts.has(n)) texts.set(n, await getText(`livre/${two(n)}.md`));
      } catch (e) {
        if (alive()) root.innerHTML = `${pageHead('📖', 'Livre')}<p class="empty">Impossible d’ouvrir le livre. Vérifie ta connexion, puis réessaie.</p>`;
        return;
      }
      if (!alive()) return;
      if (n) chapter(n); else list();
    };

    if (book && (!askedChapter() || texts.has(askedChapter()))) {
      if (askedChapter()) chapter(askedChapter()); else list();
    } else {
      root.innerHTML = '<p class="empty">Ouverture du livre…</p>';
      show();
    }
  },
};
