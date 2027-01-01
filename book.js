// The repertoire book. Boards first, a few words to name the idea; reasons and the video open beside it.
// book.json is made by build_book.py from book_map.json. Positions and theme details come from each video's own files.
'use strict';

const $ = id => document.getElementById(id);
const S = 45;
const NARROW = matchMedia('(max-width: 900px)');
let floating = null, popped = null, follow = null;   // the player in the floating window; the window itself; set while the page still carries the sound for it
let book, detail = {}, player = null, ready = false, wanted = null, now = { steps: [], i: 0 }, playing = null;

const clock = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const mid = sq => [(sq.charCodeAt(0) - 97 + .5) * S, (8.5 - sq[1]) * S];

function el(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined) n.setAttribute(k, v);
  for (const k of kids) if (k) n.append(k);
  return n;
}

/* ---------- one board, drawn as a picture ---------- */

function boardPicture(pic) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 360 360'); svg.setAttribute('class', 'board'); svg.setAttribute('aria-hidden', 'true');
  const add = (tag, a) => { const n = document.createElementNS(NS, tag); for (const k in a) n.setAttribute(k, a[k]); svg.append(n); };
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
    const sq = 'abcdefgh'[f] + (8 - r);
    add('rect', { x: f * S, y: r * S, width: S, height: S, fill: (r + f) % 2 ? 'var(--dark)' : 'var(--light)' });
    if ((pic.moved || []).includes(sq)) add('rect', { x: f * S, y: r * S, width: S, height: S, fill: '#b7c933', opacity: .55 });
  }
  const black = new Set();   // squares with a black piece: an arrow from one is Black's idea, drawn in red
  pic.board.split('/').forEach((row, r) => {
    let f = 0;
    for (const c of row) {
      if (/\d/.test(c)) { f += Number(c); continue; }
      add('use', { 'data-sq': 'abcdefgh'[f] + (8 - r), href: `#${c < 'a' ? 'w' : 'b'}${c.toLowerCase()}`, x: f * S, y: r * S, width: S, height: S });
      if (c > 'Z') black.add('abcdefgh'[f] + (8 - r));
      f++;
    }
  });
  // the picture is the board just before the move: an arrow from where the move lands belongs to the piece that lands there, not to the one it takes
  if (pic.play) { const [from, to] = pic.play; if (black.has(from)) black.add(to); else black.delete(to); }
  for (const [list, colour] of [[pic.good, 'var(--good)'], [pic.bad, 'var(--bad)']]) for (const sq of list || []) {
    const [x, y] = mid(sq);
    add('circle', { cx: x, cy: y, r: 20.5, fill: 'none', stroke: colour, 'stroke-width': 3.5 });
  }
  for (const a of pic.arrows || []) {
    const p = mid(a.slice(0, 2)), q = mid(a.slice(2)), L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const u = [(q[0] - p[0]) / L, (q[1] - p[1]) / L], e = [q[0] - u[0] * 19, q[1] - u[1] * 19], n = [-u[1] * 11, u[0] * 11];
    const ink = black.has(a.slice(0, 2)) ? 'var(--bad)' : 'var(--good)';
    add('line', { x1: p[0], y1: p[1], x2: e[0], y2: e[1], stroke: ink, 'stroke-width': 7, opacity: .85 });
    add('polygon', { points: `${q} ${e[0] + n[0]},${e[1] + n[1]} ${e[0] - n[0]},${e[1] - n[1]}`, fill: ink, opacity: .85 });
  }
  return svg;
}

// The picture shows the position the words describe; the time on it, and the click, is where he starts explaining it ("from").
const starts = x => x.from ?? x.t;
function tile(pic, t, name, extra, cap, onClick, attrs) {
  const label = el('span', { class: 'name' }, name, extra);
  const b = el('button', { type: 'button', class: 'tile', 'data-t': t, ...attrs }, boardPicture(pic), el('span', { class: 'time' }, clock(t)), name ? label : null, cap ? el('span', { class: 'cap' }, cap) : null);
  b.addEventListener('click', () => onClick(b));
  return b;
}

/* ---------- the side: video, moves, and the reasons ---------- */

function jump(t, id) {
  if (!ready) { wanted = [t, id]; return; }
  noteSound();
  const change = playing !== id; playing = id;
  if (follow) follow.calm = performance.now() + 3000;
  for (const p of follow ? [player, floating] : [floating || player]) {
    if (change) p.loadVideoById({ videoId: id, startSeconds: t }); else { p.seekTo(t, true); p.playVideo(); }
  }
}

// Sound is on and captions are off when the page opens; YouTube's own buttons change both. An agent testing the page opens it with ?quiet and hears nothing.
const QUIET = new URLSearchParams(location.search).has('quiet');

// Sound stays as he last left it, on every tile and the next time he comes (his rule, 2026-12-31): on or off, and how loud.
// So a click never touches it. The page sets it only when a player is new or the video changes windows, and until the player
// answers with what we set, its state is not his. (The page used to mute each click for a second, and could mistake that for his choice.)
let heard = { muted: false, volume: null }, asked = null;
try { heard = { ...heard, ...JSON.parse(localStorage.getItem('sound') || '{}') }; } catch { /* nothing kept, or storage is off */ }

function noteSound() {
  const p = floating && !follow ? floating : player;
  if (QUIET || !ready || !p || !p.isMuted) return;
  const muted = p.isMuted() || !p.getVolume(), volume = p.getVolume() || heard.volume;      // dragged down to nothing is "off": keep the last loudness for when it comes back
  if (asked && asked.p === p && muted !== asked.muted && performance.now() < asked.until) return;
  asked = null;
  if (muted === heard.muted && volume === heard.volume) return;
  heard = { muted, volume }; keepSound();
}

function keepSound() { try { localStorage.setItem('sound', JSON.stringify(heard)); } catch { /* not kept, that is all */ } }

function applySound(p) {
  const muted = QUIET || heard.muted;
  asked = { p, muted, until: performance.now() + 3000 };
  if (!QUIET) p.setVolume(heard.volume || p.getVolume() || 80);
  if (muted) p.mute(); else p.unMute();
}

function showStep() {
  const s = now.steps[now.i];
  $('sideBoard').replaceChildren(boardPicture({ board: s.board, moved: s.from ? [s.from, s.to] : [], arrows: s.arrows, good: s.good, bad: s.bad }));
  $('moveName').textContent = s.move || '';
  $('back').disabled = now.i === 0; $('next').disabled = now.i >= now.steps.length - 1;
}

function open(from, o) {
  document.querySelectorAll('.tile.on').forEach(x => x.classList.remove('on'));
  from.classList.add('on');
  const top = from.getBoundingClientRect().top;
  $('side').hidden = false;
  window.scrollBy({ top: from.getBoundingClientRect().top - top, behavior: 'instant' });   // the page narrows; keep the board you clicked where it was
  $('sideTitle').textContent = o.title;
  $('sideCap').textContent = o.cap || '';
  stopLoop(); $('loop').hidden = true; $('moves').hidden = false;
  now = { steps: o.steps, i: o.at || 0 }; showStep();
  $('moreBody').replaceChildren(...o.more.filter(Boolean)); $('more').open = false; $('more').hidden = !o.more.filter(Boolean).length;
  if (NARROW.matches) $('side').scrollIntoView({ block: 'start', behavior: 'instant' });   // on a phone the video sits above the boards: go to it
  jump(o.t, o.video);
}

/* ---------- a line, played as a loop beside its still pictures (a trial on French B) ----------
   Left: still pictures with a few words each. Right: the same line moving, round and round.
   A click starts both the loop and the video (his rule, 2027-01-01); after that each has its own play and pause. */

let loop = null;
// a move can be both, or something else; Piece names the piece and its square: Piece (Bf3)
const labels = s => (s.kind || []).map(k => el('b', { class: `kind ${k}` }, k[0].toUpperCase() + k.slice(1) + (k === 'piece' && s.place ? ` (${s.place})` : '')));
// His choice (2026-12-31): a loop starts by itself on a click, and runs at least one and a half times the first version's pace.
const PACE = { Slow: 1, Medium: 1.6, Fast: 2.5 };
let pace = 'Medium';
try { if (PACE[localStorage.getItem('pace')]) pace = localStorage.getItem('pace'); } catch { /* storage is off: use Medium */ }
const after = (ms, f) => setTimeout(f, ms / PACE[pace]);

function setPace(name) {
  pace = name; try { localStorage.setItem('pace', name); } catch { /* not kept, that is all */ }
  for (const b of $('pace').children) b.setAttribute('aria-pressed', String(b.textContent === name));
  if (loop && loop.running) { clearTimeout(loop.timer); tick(); }
}

function stopLoop() { if (loop) clearTimeout(loop.timer); if (loop) loop.running = false; if (loop) $('loopPlay').textContent = '▶ Play'; }

const note = said => {
  $('loopNote').replaceChildren(...labels(said), said.cap);
  $('passing').hidden = !said.passing; $('passing').replaceChildren(...(said.passing ? [el('b', {}, 'Mentioned, not explained: '), said.passing.short] : []));
};

function drawPly(i, slide) {
  const n = loop.line, p = n.plies[i], step = n.steps[p.step], last = i === n.plies.length - 1;
  loop.i = i;
  const marks = last ? { arrows: n.arrows, good: n.good, bad: n.bad } : {};
  const settle = () => $('loopBoard').replaceChildren(boardPicture({ board: p.board, moved: p.from ? [p.from, p.to] : [], ...marks }));
  const piece = slide && p.from && $('loopBoard').querySelector(`use[data-sq="${p.from}"]`);
  if (piece) {
    const a = mid(p.from), b = mid(p.to);
    piece.parentNode.append(piece); piece.style.transition = `transform ${.38 / Math.sqrt(PACE[pace])}s ease-in-out`; piece.getBoundingClientRect();
    piece.style.transform = `translate(${b[0] - a[0]}px, ${b[1] - a[1]}px)`;
    clearTimeout(loop.slide); loop.slide = setTimeout(settle, 400 / Math.sqrt(PACE[pace]));
  } else { clearTimeout(loop.slide); settle(); }
  for (const b of $('loopMoves').children) b.setAttribute('aria-current', String(Number(b.dataset.i) === i));
  const list = $('loopMoves'), cur = list.querySelector('[aria-current="true"]');      // a long line: the list scrolls beside the board, the move being played in view
  if (list.scrollHeight > list.clientHeight) list.scrollTop = cur ? cur.offsetTop - list.offsetTop - list.clientHeight / 2 : 0;
  document.querySelectorAll('.tile.now').forEach(x => x.classList.remove('now'));
  let at = i; while (at > 0 && !n.steps[n.plies[at].step]) at--;                // the last step reached: in the trial its outline stays on while Black replies
  const seen = n.steps[n.plies[at].step], lit = seen && document.querySelector(`.tile[data-step="${seen.id}"]`);
  if (lit && (step || lit.closest('.focus'))) lit.classList.add('now');
  // the words stay up while Black replies, until the next one takes over
  note(wordsAt(i)); if (!step) $('passing').hidden = true;      // it is about this one position, so it goes when the next move comes
}

// worked out from the move itself, so stepping back or jumping shows the same words as playing forward
function wordsAt(i) {
  const n = loop.line; let words = null, taught = false;
  for (let j = 0; j <= i; j++) {
    const step = n.steps[n.plies[j].step];
    words = step || (j === n.plies.length - 1 ? { cap: n.cap } : !j ? { cap: n.lead !== undefined ? n.lead : n.start ? `After ${lastMove(n.start)}` : 'Your setup' } : j < n.choice ? { cap: loop.ask } : taught ? words : { cap: loop.name });
    taught = taught || !!step;
  }
  return words;
}

// The move buttons, his rule (2027-01-01): right goes round, from the last move to the first; left stops at the first move.
function stepOn() {
  stopLoop(); const end = loop.line.plies.length - 1; if (!end) return;
  if (loop.i === end) drawPly(0);                                            // set the board back, then play the first move on it
  drawPly(loop.i + 1, true);
}
function stepBack() { stopLoop(); if (loop.i > 1) drawPly(loop.i - 1); }

function tick() {
  const n = loop.line, i = loop.i, step = n.plies[i].step !== undefined;
  if (i < n.plies.length - 1) loop.timer = after(step ? 2300 : i ? 1250 : 1500, () => { drawPly(i + 1, true); tick(); });
  else loop.timer = after(step ? 2300 : 600, () => {                        // the last move: its own words first, then what the whole line comes to
    note({ cap: n.cap }); loop.timer = after(3000, () => { drawPly(0); tick(); });
  });
}

function playLoop() { stopLoop(); loop.running = true; $('loopPlay').textContent = '❚❚ Pause'; tick(); }

// Lichess's public analysis of where the line ends, in words first
function verdict(e) {
  if (!e || typeof e.white !== 'number') return null;
  const w = e.white, how = Math.abs(w) < .3 ? 'about level' : w < 0 ? 'better for Black' : w < 1 ? 'a little better for you' : w < 2.5 ? 'clearly better for you' : 'close to winning for you';
  return `At the end of this line it is ${how} (${w > 0 ? '+' : ''}${w.toFixed(1)}). Best next: ${e.next}.`;
}

// Any other picture: the last moves that led to it, or a position's own moves, with its caption
function openMoves(btn, o, n) { open(btn, o); startLoop({ steps: [], choice: 0, ...n }, { name: n.cap }); }

function openLine(sec, idea, n, video, btn, at) {
  const step = at === undefined ? null : n.steps[at];
  open(btn, { title: `${sec.title} ${n.id}: ${lineName(idea, n)}`, t: starts(step || n), video: video.id, steps: [{ board: n.plies[0].board }],
    more: [para('In the lesson.', n.why), n.beyond ? para('Beyond the lesson.', `${n.beyond.short}. ${n.beyond.more}`) : null, para('Engine.', verdict(n.engine)), ...n.steps.flatMap(s => [para(`${s.move}`, s.why + (s.basis === 'ours' ? ' (our words)' : '')), s.passing ? para('Mentioned, not explained:', `${s.passing.short}. ${s.passing.more}`) : null]), n.theme ? themeLink(n.theme) : null] });
  startLoop(n, { ask: idea.short, name: lineName(idea, n), at });
}

function startLoop(n, { ask, name, at }) {
  $('moves').hidden = true; $('loop').hidden = false;
  loop = { line: n, i: 0, ask, name };
  $('beyond').replaceChildren(...(n.beyond ? [el('b', {}, 'Beyond the lesson: '), n.beyond.short] : [])); $('beyond').hidden = !n.beyond;
  $('loopMoves').replaceChildren(...n.plies.slice(1).map((p, k) => {
    const b = el('button', { type: 'button', 'data-i': k + 1, class: p.step === undefined ? 'reply' : null }, p.move);
    b.addEventListener('click', () => { stopLoop(); drawPly(k + 1); }); return b;
  }));
  drawPly(at === undefined ? 0 : n.plies.findIndex(p => p.step === at) - 1); playLoop();      // a step starts at its own move and carries on from there
}

function themeLink(name) {
  const b = el('button', { type: 'button', class: 'fold' }, `Same idea elsewhere: ${name}`);
  b.addEventListener('click', () => { $('nav').lastChild.click(); [...document.querySelectorAll('.theme h3')].find(h => h.firstChild.textContent === name)?.scrollIntoView({ block: 'center' }); });
  return el('p', {}, b);
}

// "Queen takes back, then takes g2"
const lineName = (idea, n) => { const c = idea.choices[n.id.replace(/[a-z]$/, '')]; return c ? `${c}, ${n.name[0].toLowerCase()}${n.name.slice(1)}` : n.name; };

// However much a level grows (the USER, 2027-01-01): pictures scroll down with the page; a menu stays one line and slides sideways, with an arrow where there is more.
function slider(box) {
  let goal = null, timer = 0;                                        // a glide can be cut short, so make sure that it arrives
  const go = sign => {
    goal = Math.max(0, Math.min(box.scrollWidth - box.clientWidth, (goal === null ? box.scrollLeft : goal) + sign * box.clientWidth * .7));
    box.scrollTo({ left: goal, behavior: 'smooth' }); clearTimeout(timer);
    timer = setTimeout(() => { if (Math.abs(box.scrollLeft - goal) > 2) box.scrollTo({ left: goal, behavior: 'instant' }); goal = null; see(); }, 450);
  };
  const by = (dir, sign, label) => { const b = el('button', { type: 'button', class: `nudge ${dir}`, 'aria-label': label, hidden: '' }, dir === 'left' ? '◀' : '▶'); b.addEventListener('click', () => go(sign)); return b; };
  const left = by('left', -1, 'Earlier ones'), right = by('right', 1, 'More'); box.classList.add('slider'); box.prepend(left); box.append(right);
  // the arrows sit on the two edges of what is showing, over the part that runs on underneath
  const see = () => { left.style.left = `${box.scrollLeft}px`; right.style.left = `${box.scrollLeft + box.clientWidth - 32}px`; left.hidden = box.scrollLeft < 3; right.hidden = box.scrollLeft + box.clientWidth > box.scrollWidth - 3; };
  box.addEventListener('scroll', see, { passive: true }); new ResizeObserver(see).observe(box);
  box.show = x => {                                                  // bring one into view, clear of the arrows
    if (x && x.offsetParent) { const a = x.getBoundingClientRect(), b = box.getBoundingClientRect(), d = a.left < b.left + 40 ? a.left - b.left - 40 : a.right > b.right - 40 ? a.right - b.right + 40 : 0; if (d) box.scrollBy({ left: d, behavior: 'instant' }); }
    see();
  };
  return box;
}

// B unfolds into Black's choices, B1, B2, B3; a choice after which the game splits again into its endings, B2a, B2b; each of those into its steps, B2a.1
function lineTiles(sec, idea, video) {
  const under = el('div', { class: 'under', hidden: '' }), all = el('div', { class: 'lines' });
  const every = [], peers = idea.focus ? el('div', { class: 'peers', role: 'group', 'aria-label': 'The others at this level', hidden: '' }) : null;
  const names = el('div', { class: 'names' }); if (peers) peers.append(names);
  // Prototype on the French A (his idea, 2027-01-01): either all the boards at this level, to choose from, or the steps of the one he picked, with
  // all of them by name above. Never both stacked, so nothing scrolls away. Clicking the picked name again, or "Show all", brings the boards back.
  // The picked board itself goes too: the board on the right ends on the same picture. It stays only if it has no steps to show.
  const focusOn = b => {
    all.parentNode.classList.toggle('focus', !!b); peers.hidden = !b; under.hidden = !b || !under.querySelector('.tile');
    const keep = b && under.hidden ? b : null;
    for (const x of every) x.hidden = !!b && x !== keep;
    for (const c of all.children) c.hidden = !!b && !c.contains(keep);
    const id = b ? b.dataset.line : '', number = id.replace(/[a-z]$/, '');
    for (const p of peers.querySelectorAll('[data-peer]')) p.setAttribute('aria-pressed', String(p.dataset.peer === id));
    for (const p of peers.querySelectorAll('[data-number]')) p.setAttribute('aria-pressed', String(p.dataset.number === number));
    for (const e of peers.querySelectorAll('[data-endings]')) e.hidden = e.dataset.endings !== number;
    if (b) for (const m of peers.querySelectorAll('.slider')) m.show(m.querySelector('[aria-pressed="true"]'));
  };
  const headInView = () => { const y = all.parentNode.getBoundingClientRect().top - BAR - all.parentNode.previousElementSibling.offsetHeight - 12; if (!NARROW.matches && y < 0) window.scrollBy({ top: y, behavior: 'instant' }); };
  const showAll = () => {                                            // back to the collage, where he left it: the board he came from is in view
    focusOn(null); headInView();
    const b = every.find(x => x.getAttribute('aria-expanded') === 'true'), low = b ? b.getBoundingClientRect().bottom + 16 - innerHeight : 0;
    if (!NARROW.matches) { if (low > 0) window.scrollBy({ top: low, behavior: 'instant' }); hold(all.parentNode); }
  };
  for (const n of idea.lines) {
    const end = n.plies[n.plies.length - 1], key = n.id.replace(/[a-z]$/, ''), one = key === n.id;      // B2a belongs to the choice B2
    let box = all.querySelector(`[data-choice="${key}"]`);
    if (!box) {
      box = el('div', { class: one ? 'choice' : 'choice many', 'data-choice': key }, el('p', { class: 'choicehead' }, `${key}. ${one ? n.name : idea.choices[key]}`, one && n.tag ? el('span', { class: 'trap' }, n.tag) : null,
        idea.often && idea.often[key] ? el('span', { class: 'often', title: 'How often players choose this here, in everyday games on Lichess' }, `${idea.often[key]}% play this`) : null), el('div', { class: 'ends' }));
      all.append(box);
    }
    const t = tile({ board: end.board, moved: [end.from, end.to], arrows: n.arrows, good: n.good, bad: n.bad }, n.from, one ? '' : `${n.id}. ${n.name}`, !one && n.tag ? el('span', { class: 'trap' }, n.tag) : null, n.cap, b => {
      if (peers && !settling && all.parentNode.classList.contains('focus') && b.getAttribute('aria-expanded') === 'true') { showAll(); return; }
      for (const x of every) x.setAttribute('aria-expanded', String(x === b));
      under.hidden = !n.steps.length;
      under.replaceChildren(peers ? el('p', { class: 'striphead gist' }, el('span', {}, n.when, el('i', {}, n.cap)))      // the moves and the takeaway: the lit names above already say which line this is
        : el('p', { class: 'striphead' }, el('span', {}, `${n.id}. ${lineName(idea, n)} `, el('i', {}, n.when))), ...n.steps.map((s, k) => {
        if (s.again) return '';                               // taught in an earlier line: said in the loop, no second picture
        const t = tile({ board: s.board, play: [s.play.slice(0, 2), s.play.slice(2)], arrows: [s.play, ...(s.arrows || [])], good: s.good, bad: s.bad }, starts(s), `${s.id}  ${s.move}`, null, s.cap, x => openLine(sec, idea, n, video, x, k), { 'data-step': s.id });
        t.querySelector('.cap').prepend(...labels(s)); return t;
      }));
      if (peers && !settling) stopGlide();
      const was = all.parentNode && all.parentNode.getBoundingClientRect().top;
      if (peers) focusOn(settling ? null : b);
      openLine(sec, idea, n, video, b);
      if (peers) { if (!settling && !NARROW.matches) { window.scrollBy({ top: all.parentNode.getBoundingClientRect().top - was, behavior: 'instant' }); headInView(); hold(all.parentNode); } } else if (!NARROW.matches && !settling) under.scrollIntoView({ block: 'nearest' });
    }, { 'aria-expanded': 'false', 'data-line': n.id, 'aria-label': `${n.id}. ${lineName(idea, n)}: ${n.cap}` });
    every.push(t); box.lastChild.append(t);
    if (peers) {
      const p = el('button', { type: 'button', 'data-peer': n.id, 'aria-pressed': 'false' }, `${n.id}. ${n.name}`); p.addEventListener('click', () => t.click());
      if (one) names.append(p);
      else {                     // every number is one round button; a number that splits again opens on its first ending, and shows its endings on a line of their own
        let ends = peers.querySelector(`[data-endings="${key}"]`);
        if (!ends) {
          const many = idea.lines.filter(x => x.id !== key && x.id.replace(/[a-z]$/, '') === key).length;
          const g = el('button', { type: 'button', 'data-number': key, 'aria-pressed': 'false' }, `${key}. ${idea.choices[key]}`, el('small', {}, `${many} endings`));
          g.addEventListener('click', () => (g.getAttribute('aria-pressed') === 'true' ? showAll() : t.click()));
          ends = el('div', { class: 'endings', 'data-endings': key, role: 'group', 'aria-label': `Endings of ${key}`, hidden: '' }); names.append(g); peers.append(ends);
        }
        ends.append(p);
      }
    }
  }
  if (peers) { const a = el('button', { type: 'button', class: 'fold' }, 'Show all'); a.addEventListener('click', showAll); names.after(a); peers.querySelectorAll('.names, .endings').forEach(slider); }
  return [el('p', { class: 'ask' }, idea.ask), peers, all, idea.gaps ? el('p', { class: 'gaps' }, idea.gaps) : '', under].filter(Boolean);
}

const para = (label, text) => (text ? el('p', {}, el('b', {}, label + ' '), text) : null);
const marksText = ours => ours.map(m => (m.length === 4 ? `${m.slice(0, 2)} to ${m.slice(2)}` : m)).join(', ');
const vid = pic => book.videos[pic.video || book.default_video];
const lastMove = line => { const m = (line || '').split(' '); const w = m[m.length - 1]; const n = Math.ceil(m.length / 2); return w ? (/^\d/.test(w) ? w : `${n}...${w}`) : ''; };

// "show" says which move of the line the words are about; the picture is the board just before it, with that move as an arrow.
function picture(p) {
  const at = p.show || 1, see = p.board_steps[at - 1], play = p.board_steps[at];
  return { board: see.board, moved: see.from ? [see.from, see.to] : [], good: p.good, bad: p.bad, next: play ? play.move : '', play: play && play.from ? [play.from, play.to] : null,
    arrows: [...(play && play.from ? [play.from + play.to] : []), ...(p.more_arrows || [])] };
}

const leadIn = pic => (pic.plies[0].move ? `After ${pic.plies[0].move}` : 'The start');
const caption = p => p.cap || p.why.replace(' ⚠️', ' (?)');

function openPosition(p, video, btn) {
  const pic = picture(p), at = (p.show || 1) - 1;
  const steps = p.board_steps.map((s, i) => (i === at ? { ...s, arrows: pic.arrows, good: p.good, bad: p.bad } : s));
  openMoves(btn, { title: pic.next, cap: caption(p), t: starts(p), video: video.id, steps, at, more: [p.cap ? para('Why.', p.why) : null, para('Play', p.do), para('Moves', p.do_line)] },
    { cap: caption(p), lead: p.board_steps[0].move ? `After ${p.board_steps[0].move}` : '', plies: p.board_steps.map((s, i) => (i === (p.show || 1) ? { ...s, step: 0 } : s)), steps: [{ cap: caption(p) }], good: p.good, bad: p.bad });
}

function openTheme(row, opening, pic, btn) {
  const video = vid(pic), all = detail[pic.video || book.default_video].themes.themes.filter(t => row.detail.includes(t.number));
  const more = [];
  for (const t of all) {
    more.push(para('Why.', t.why), para('Plan.', t.plan), para('Not when.', t.does_not_hold));
    const times = el('div', { class: 'times' });
    for (const p of t.places) {
      const b = el('button', { type: 'button', title: `${p.where || ''} ${p.note || ''}` }, `${p.opening} ${clock(p.t)}`);
      b.addEventListener('click', () => jump(p.t, video.id)); times.append(b);
    }
    more.push(el('p', {}, el('b', {}, 'Every place he shows it')), times);
    if (row.guess) more.push(para('Our guess.', t.link));
  }
  if (pic.ours) more.push(para('Marks we added:', marksText(pic.ours)));
  openMoves(btn, { title: `${row.name}: ${opening}`, cap: pic.cap, t: starts(pic), video: video.id, more,
    steps: [{ board: pic.board, move: lastMove(pic.line), arrows: pic.arrows, good: pic.good, bad: pic.bad }] }, { ...pic, lead: leadIn(pic) });
}

/* ---------- the book ---------- */

// Five pages: the four chapters and the theme index. The tabs at the top switch between them from anywhere;
// a chapter's name in the contents opens it, and closes it again.
const BAR = 52;        // the height of the bar at the top of the page
// A glide still under way from an earlier click would carry on and undo where we put the page: end it here
function stopGlide() { const h = document.documentElement, y = scrollY; h.style.overflow = 'hidden'; h.getBoundingClientRect(); h.style.overflow = ''; window.scrollTo({ top: y, behavior: 'instant' }); }
// and for a moment hold the page where the click put it, in case one still comes through. Anything he does himself lets go at once.
let held = 0;
for (const e of ['wheel', 'touchmove', 'keydown', 'pointerdown']) addEventListener(e, () => { held++; }, { passive: true, capture: true });
function hold(x) {
  const mine = ++held, y = x.getBoundingClientRect().top;
  for (const ms of [60, 180, 400, 700]) setTimeout(() => { const d = mine === held && x.offsetParent ? x.getBoundingClientRect().top - y : 0; if (Math.abs(d) > 2) window.scrollBy({ top: d, behavior: 'instant' }); }, ms);
}
const folds = [];      // one per opening: closes whatever is unfolded there
let settling = false;  // a parent is opening its first child: the parent decides where the page stands
let chapter = null;
const THEMES = 5;

function tabs() {
  const all = [...book.chapters.map(c => [c.n, c.name, `page-${c.n}`]), [THEMES, 'Theme index', 'themes']];
  return all.map(([n, name, id]) => {
    const b = el('button', { type: 'button', 'data-chapter': n }, name);
    b.addEventListener('click', () => { showChapter(n); scrollTo({ top: 0, behavior: 'instant' }); history.replaceState(null, '', '#' + id); });
    return b;
  });
}

function closeSide() {
  const at = document.querySelector('.tile.on'), hidden = $('side').hidden;
  stopLoop(); $('side').hidden = true; wanted = null;
  if (NARROW.matches && at && at.offsetParent) at.scrollIntoView({ block: 'center', behavior: 'instant' });
  if (popped) popped.close(); else if (ready && !hidden) player.pauseVideo();
  document.querySelectorAll('.tile.on, .tile.now').forEach(x => x.classList.remove('on', 'now'));
}

// The rule at every level (his, 2026-12-31): opening a parent closes its siblings and shows its own children afresh.
function showChapter(n) {
  if (chapter !== null && chapter !== n) { folds.forEach(f => f()); closeSide(); }
  chapter = n;
  for (const b of document.querySelectorAll('.chapter > button')) b.setAttribute('aria-expanded', String(Number(b.dataset.chapter) === n));
  for (const p of document.querySelectorAll('.page')) p.hidden = Number(p.dataset.chapter) !== n;
  for (const b of $('nav').children) b.setAttribute('aria-current', Number(b.dataset.chapter) === n ? 'page' : 'false');
  $('contents').hidden = n === THEMES;
}

function jumpTo(n, id) {
  showChapter(n);
  $(id).scrollIntoView();
  history.replaceState(null, '', '#' + id);
}

function contents() {
  const row = el('div', { class: 'row' });
  for (const c of book.chapters) {
    const list = el('div', { class: 'openings' }, ...c.openings.map(o => {
      const a = el('a', { href: '#' + o.id }, o.name);
      a.addEventListener('click', e => { e.preventDefault(); jumpTo(c.n, o.id); });
      return a;
    }));
    const name = el('button', { type: 'button', 'data-chapter': c.n, 'aria-expanded': 'false', 'aria-controls': `page-${c.n}` },
      boardPicture(c.pic), el('span', { class: 'name' }, `${c.n}. ${c.name}`));
    name.addEventListener('click', () => showChapter(chapter === c.n ? null : c.n));
    row.append(el('div', { class: 'chapter' }, name, list));
  }
  return el('section', { id: 'contents', 'aria-label': 'Contents' }, row);
}

function page(c) {
  const box = el('div', { class: 'page', id: `page-${c.n}`, 'data-chapter': c.n, hidden: '' });
  for (const o of c.openings) {
    const sec = book.sections.find(s => s.id === o.id);
    box.append(sec ? opening(sec) : el('section', { id: o.id, class: 'empty' }, el('h2', {}, o.name)));
  }
  return box;
}

// The setup board and A, B, C are pages of one book: opening one closes whatever was open, in this opening and in the others,
// and shows its own pictures underneath, afresh.

function opening(sec) {
  const v = vid(sec), marks = detail[sec.video || book.default_video].positions.sections.find(s => s.id === sec.id);
  const row = el('div', { class: 'row' }), strip = el('div', { class: 'strip', id: sec.id + '-strip', hidden: '' });
  const fold = () => { row.querySelectorAll('.tile').forEach(x => x.setAttribute('aria-expanded', 'false')); strip.hidden = true; strip.classList.remove('focus'); row.classList.remove('slim'); strip.replaceChildren(); };
  folds.push(fold);
  // Children there? Open on the first one, highlighted, so that what plays is always a tile he can see. None? The board plays its own moves.
  const flip = (btn, title, own, ...inside) => {
    held++;
    const trial = inside.some(x => x.classList && x.classList.contains('peers'));
    if (trial && row.classList.contains('slim') && btn.getAttribute('aria-expanded') === 'true') {       // the open letter again: one level up, then closed
      if (strip.classList.contains('focus')) strip.querySelector('.peers .fold').click(); else fold();
      return;
    }
    if (trial) stopGlide();
    const top = btn.getBoundingClientRect().top, rowTop = row.getBoundingClientRect().top;
    folds.forEach(f => f());
    row.classList.toggle('slim', trial); if (row.show) row.show(btn);
    if (inside.length) {
      strip.hidden = false; btn.setAttribute('aria-expanded', 'true');
      const shut = el('button', { type: 'button', class: 'fold' }, 'Fold away'); shut.addEventListener('click', () => { fold(); btn.focus(); });
      strip.append(el('p', { class: 'striphead' }, el('span', {}, title), trial ? '' : shut), ...inside);
      settling = true; strip.querySelector('.tile').click(); settling = false;
    } else own();
    if (NARROW.matches) return;                                      // on a phone we have just gone to the video
    if (trial) {
      row.show(btn);                                                 // the letters stay where they were, slim; then up towards the bar, only as far as the boards need
      const at = Math.max(rowTop, BAR), go = y => window.scrollBy({ top: y, behavior: 'instant' });
      go(strip.getBoundingClientRect().top - at - row.offsetHeight - 12);
      go(Math.max(0, Math.min(strip.getBoundingClientRect().bottom + 16 - innerHeight, at - BAR)));
      hold(strip); return;
    }
    window.scrollBy({ top: btn.getBoundingClientRect().top - top, behavior: 'instant' });      // something above may have closed: keep this board where it was
    if (inside.length) strip.scrollIntoView({ block: 'nearest' });
  };
  const attrs = { 'aria-expanded': 'false', 'aria-controls': sec.id + '-strip' };

  row.append(tile(sec.pic, starts(sec.pic), sec.setup, null, sec.pic.cap, btn => flip(btn, sec.why ? sec.why.name : '',
    () => openMoves(btn, { title: `${sec.title}: ${sec.setup}`, cap: sec.pic.cap, t: starts(sec.pic), video: v.id,
      steps: [{ board: sec.pic.board, move: lastMove(sec.pic.line), good: sec.pic.good }], more: [para('', marks.intro.text)] }, { ...sec.pic, lead: leadIn(sec.pic) }),
    ...(sec.why ? lineTiles(sec, sec.why, v) : [])), attrs));

  row.append(...sec.ideas.map(idea => tile(idea.pic, starts(idea.pic), `${idea.id}. ${idea.name}`, el('i', {}, idea.when), idea.pic.cap, btn => flip(btn, `${idea.id}. ${idea.name}`,
    () => openMoves(btn, { title: `${sec.title} ${idea.id}: ${idea.name}`, cap: idea.pic.cap, t: starts(idea.pic), video: v.id,
      steps: [{ ...idea.pic, move: lastMove(idea.pic.line) }],
      more: [para('Moves', idea.pic.line), idea.pic.ours ? para('Marks we added:', marksText(idea.pic.ours)) : null] }, { ...idea.pic, lead: leadIn(idea.pic) }),
    ...(idea.lines ? lineTiles(sec, idea, v) : (marks.shapes.find(s => s.id === idea.id)?.positions || []).map(p => {
      const pic = picture(p);
      return tile(pic, starts(p), pic.next, p.tag === 'trap' ? el('span', { class: 'trap' }, 'trap') : null, caption(p), b => openPosition(p, v, b));
    }))), attrs)));
  if (sec.ideas.some(i => i.focus)) { slider(row); row.classList.toggle('many', sec.ideas.length > 4); }
  return el('section', { id: sec.id }, el('h2', {}, sec.title), row, strip);
}

function themes() {
  const grid = el('div', { class: 'themes' });
  for (const r of book.themes) {
    const pair = el('div', { class: 'pair', style: `grid-template-columns: repeat(${book.openings.length}, minmax(0, 1fr))` });
    grid.append(el('div', { class: 'theme' }, el('h3', {}, r.name, r.guess ? el('span', { class: 'guess' }, 'link is our guess') : null), pair));
    for (const o of book.openings) {
      const pic = r.pics[o.id];
      pair.append(el('div', {}, el('span', { class: 'head' }, o.name),
        pic ? tile(pic, starts(pic), '', null, pic.cap, b => openTheme(r, o.name, pic, b), { 'aria-label': `${r.name}, ${o.name}: ${pic.cap}` }) : el('div', { class: 'none' }, 'not seen here')));
    }
  }
  return el('section', { id: 'themes', class: 'page', 'data-chapter': THEMES, hidden: '' }, el('h2', {}, 'Theme index', el('small', {}, 'the same idea, across openings')), grid);
}

/* ---------- start ---------- */

function makePlayer(YT, id, extra, ready, state) {
  let captionsOff = null;
  return new YT.Player('player', {
    videoId: id, playerVars: { mute: QUIET ? 1 : 0, playsinline: 1, rel: 0, cc_load_policy: 0, origin: location.origin, ...extra },
    events: {
      onReady: e => ready(e.target),
      onStateChange: e => { if (state) state(e.data); },
      // YouTube turns captions on by the viewer's own setting. This fires when they load: switch them off once a video; the CC button still works
      onApiChange: e => { if (captionsOff !== playing && (e.target.getOptions() || []).includes('captions')) { captionsOff = playing; e.target.setOption('captions', 'track', {}); } },
      onError: e => { $('problem').textContent = `The video would not play here (YouTube error ${e.data}).`; $('problem').hidden = false; },
    },
  });
}

window.onYouTubeIframeAPIReady = () => {
  playing = book.videos[book.default_video].id;
  player = makePlayer(YT, playing, {}, p => {
    ready = true;
    applySound(p); setTimeout(() => setInterval(noteSound, 500), 1500);
    if (wanted) { const [t, id] = wanted; wanted = null; jump(t, id); }
  });
};

/* ---------- the floating window: always on top, any size; boards on the page still drive it ----------
   Chrome lets a new window play by itself only while it is silent, until he clicks inside it. So the floating video starts muted and
   the page's own player, out of sight, carries the sound in step with it. His first touch of the floating player's controls hands it everything. */

function showPopped(on) {
  document.querySelector('.screen').hidden = on;
  $('pop').textContent = on ? 'Put video back' : 'Pop out video'; $('pop').setAttribute('aria-pressed', String(on));
}

function takeOver() {
  clearInterval(follow.timer); follow = null;
  player.pauseVideo(); floating.setPlaybackRate(player.getPlaybackRate());
  if (floating.isMuted()) applySound(floating);
}

function keepStep() {
  const now = performance.now(), t = floating.getCurrentTime(), page = player.getCurrentTime(), last = follow.last;
  follow.last = { t, now };
  if (!floating.isMuted()) { heard.muted = false; keepSound(); return takeOver(); }              // he pressed its volume button
  const calm = now < follow.calm, moved = last ? t - last.t : 0;
  if (!calm && last && (moved < -.7 || moved > (now - last.now) / 800 + 1.5)) return takeOver();   // he dragged its time bar
  const [p, f] = [player.getPlayerState(), floating.getPlayerState()];
  if (p === 2 && f === 1) { follow.calm = now + 1000; floating.pauseVideo(); }       // paused by a keyboard's media key
  else if (p === 1 && f === 2) floating.playVideo();
  else if (p === 1 && f === 1) {
    const off = page - t, base = player.getPlaybackRate();
    if (Math.abs(off) > 1.5) { if (!calm || !follow.sought) { follow.calm = now + 2000; follow.sought = true; floating.seekTo(page + .3, true); } }
    else { follow.sought = false; const rate = Math.abs(off) < .08 ? base : base + Math.sign(off) * (Math.abs(off) > .4 ? .5 : .25); if (floating.getPlaybackRate() !== rate) floating.setPlaybackRate(rate); }
  }
}

async function popOut() {
  if (!ready) return;
  const w = await documentPictureInPicture.requestWindow({ width: 960, height: 596 });
  popped = w; showPopped(true); player.playVideo();
  w.document.body.style.margin = 0;
  const frame = el('iframe', { src: new URL('floating_player.html', location.href), title: 'Video', allow: 'autoplay; fullscreen; encrypted-media; picture-in-picture', style: 'display: block; width: 100vw; height: 100vh; border: 0' });
  frame.addEventListener('load', () => {
    const f = frame.contentWindow, id = playing;
    f.onYouTubeIframeAPIReady = () => makePlayer(f.YT, id, { mute: 1, autoplay: 1, start: Math.ceil(player.getCurrentTime()) }, p => {
      if (popped !== w) return;
      floating = p; p.mute(); if (!QUIET && heard.volume) p.setVolume(heard.volume); follow = { calm: performance.now() + 3000, last: null, timer: setInterval(keepStep, 250) };
      if (playing !== id) p.loadVideoById({ videoId: playing, startSeconds: player.getCurrentTime() }); else p.playVideo();
    }, s => { if (s === 2 && follow && performance.now() > follow.calm) takeOver(); });     // he paused it
    f.document.head.append(el('script', { src: 'https://www.youtube.com/iframe_api' }));
  }, { once: true });
  w.document.body.append(frame);
  w.addEventListener('pagehide', () => {                      // the button puts it back and carries on; the window's own X stops it at the same place
    let t = null, on = true; const back = w.putBack;
    if (follow) clearInterval(follow.timer);
    else if (floating) try { t = floating.getCurrentTime(); on = [1, 3].includes(floating.getPlayerState()); } catch { /* the window went first */ }
    follow = floating = popped = null; showPopped(false); applySound(player);
    if (player.getVideoData().video_id !== playing) player[back && on ? 'loadVideoById' : 'cueVideoById']({ videoId: playing, startSeconds: t || 0 });
    else { if (t !== null) player.seekTo(t, true); if (back && on) player.playVideo(); else player.pauseVideo(); }
  }, { once: true });
}

// TEMPORARY (asked for by the USER, 2027-01-01): with ?test in the address, and only then, the French A gets three more numbers made from its own
// lines, to see how the page copes when a level grows. Take this function and its one call out when he is done with it.
function placeholders() {
  const A = book.sections.find(s => s.id === 'french').ideas.find(i => i.id === 'A'), from = id => A.lines.find(n => n.id === id);
  const copy = (id, as) => { const n = structuredClone(from(id)); n.steps.forEach((s, k) => Object.assign(s, { id: `${as}.${k + 1}`, cap: 'Placeholder' })); return Object.assign(n, { id: as, name: 'Placeholder', cap: 'Placeholder', tag: 'test' }); };
  A.lines.push(copy('A1', 'A3'), copy('A2a', 'A4a'), copy('A2b', 'A4b'), copy('A2c', 'A4c'), copy('A0', 'A5'));
  A.choices.A4 = 'Placeholder that splits';
  if (new URLSearchParams(location.search).get('test') !== 'big') return;
  // ?test=big: every level far past any size we expect
  for (const e of 'defgh') A.lines.splice(A.lines.findIndex(n => n.id === 'A5'), 0, copy('A2b', 'A4' + e));
  const long = A.lines.find(n => n.id === 'A5'), once = long.plies.slice(1), steps = long.steps;
  for (let r = 1; r < 5; r++) { long.plies = [...long.plies, ...once.map(p => (p.step === undefined ? p : { ...p, step: p.step + r * steps.length }))]; }
  long.steps = Array.from({ length: 5 * steps.length }, (_, k) => ({ ...steps[k % steps.length], id: `A5.${k + 1}` }));
  for (let k = 6; k < 14; k++) A.lines.push(copy('A1', 'A' + k));
  const french = book.sections.find(s => s.id === 'french'), plain = JSON.stringify(A).replaceAll('"A', '"@');
  for (const L of 'DEFGHIJ') french.ideas.push({ ...JSON.parse(plain.replaceAll('"@', '"' + L)), name: 'Placeholder' });
}

async function start() {
  const get = async p => { const r = await fetch(p, { cache: 'no-store' }); if (!r.ok) throw new Error(`${p}: ${r.status}`); return r; };
  book = await (await get('book.json')).json();
  for (const [k, v] of Object.entries(book.videos)) detail[k] = { positions: await (await get(v.positions)).json(), themes: await (await get(v.themes)).json() };
  if (new URLSearchParams(location.search).has('test')) placeholders();
  const pieces = el('div', { hidden: '' }); pieces.innerHTML = await (await get('pieces.svg')).text(); document.body.prepend(pieces);
  $('nav').append(...tabs());
  $('book').append(contents(), ...book.chapters.map(page), themes());
  const asked = location.hash.slice(1), home = book.chapters.find(c => c.openings.some(o => o.id === asked));
  if (home) jumpTo(home.n, asked);
  else if (asked === 'themes') showChapter(THEMES);
  else if (/^page-[1-4]$/.test(asked)) showChapter(Number(asked.slice(5)));
  else showChapter(book.chapters.find(c => c.openings.some(o => book.sections.some(x => x.id === o.id))).n);
  document.head.append(el('script', { src: 'https://www.youtube.com/iframe_api' }));
}

if ('documentPictureInPicture' in window) { $('pop').hidden = false; $('pop').addEventListener('click', () => { if (popped) { popped.putBack = true; popped.close(); } else popOut(); }); }
$('pace').append(...Object.keys(PACE).map(name => { const b = el('button', { type: 'button' }, name); b.addEventListener('click', () => setPace(name)); return b; }));
setPace(pace);
$('loopPlay').addEventListener('click', () => (loop.running ? stopLoop() : playLoop()));
$('loopBack').addEventListener('click', stepBack);
$('loopNext').addEventListener('click', stepOn);
$('home').addEventListener('click', e => { e.preventDefault(); $('nav').firstChild.click(); });
$('back').addEventListener('click', () => { if (now.i > 0) { now.i--; showStep(); } });
$('next').addEventListener('click', () => { if (now.i < now.steps.length - 1) { now.i++; showStep(); } });
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('side').hidden) $('close').click(); });
$('close').addEventListener('click', closeSide);

if (location.protocol === 'file:') { $('problem').textContent = 'Start this page with: python serve.py'; $('problem').hidden = false; }
else start().catch(e => { $('problem').textContent = `Could not load the book: ${e.message}`; $('problem').hidden = false; });
