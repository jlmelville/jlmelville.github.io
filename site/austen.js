export function init(data, { pointMap, limits, dot }) {
  const el = (id) => document.getElementById(id);
  const passages = data.books.map(() => new Map());
  data.book.forEach((book, i) => passages[book].set(data.passage[i], i));
  const passage = (book, number) => passages[data.books.indexOf(book)].get(number);
  const first = passage('Pride & Prejudice', 1);
  const second = passage('Pride & Prejudice', 2);
  const openings = el('opening-choice');
  const selectedOpening = () =>
    passage('Pride & Prejudice', Number(openings.querySelector(':checked').value));
  const endNote = passage('Northanger Abbey', 786);
  const compare = el('compare-passage');
  const starts = new Map([
    [
      first,
      [
        'A famous opening',
        'It is a truth universally acknowledged, that a single man in possession…'
      ]
    ],
    [second, ['The rest of the sentence', '…of a good fortune, must be in want of a wife.']],
    [
      passage('Persuasion', 782),
      ['Wentworth’s letter', 'You pierce my soul. I am half agony, half hope.']
    ],
    [
      passage('Northanger Abbey', 92),
      [
        'A taste for horrid novels',
        'Yes, pretty well; but are they all horrid, are you sure they are all horrid?'
      ]
    ],
    [
      passage('Emma', 1257),
      [
        'Knightley has had enough',
        'Her situation should secure your compassion. It was badly done, indeed!'
      ]
    ],
    [
      passage('Sense & Sensibility', 286),
      ['Elinor describes Norland', 'The woods and walks thickly covered with dead leaves.']
    ],
    [
      passage('Mansfield Park', 219),
      [
        'Miss Crawford excuses herself',
        'Selfishness must always be forgiven, you know, because there is no hope of a cure.'
      ]
    ]
  ]);
  const select = el('start-passage'),
    back = el('previous-passage');
  starts.forEach(([label], i) =>
    select.add(new Option(label + ' · ' + data.books[data.book[i]], i))
  );
  const bookPicker = el('passage-book'),
    numberPicker = el('passage-number');
  data.books.forEach((book, i) => bookPicker.add(new Option(book, i)));
  function setBook(book, number) {
    bookPicker.value = book;
    numberPicker.max = Math.max(...passages[book].keys());
    numberPicker.value = number;
  }
  bookPicker.onchange = () => setBook(Number(bookPicker.value), 1);
  el('passage-picker').onsubmit = (event) => {
    event.preventDefault();
    const index = passages[bookPicker.value].get(numberPicker.valueAsNumber);
    if (index !== undefined) {
      focusPassage(index);
    }
  };
  let current = selectedOpening();
  const previous = [];
  const all = limits(data.xy);
  const clean = (t) => t.replace(/_/g, '').replace(/--/g, '—');
  const snippet = (t, n) => (t.length <= n ? t : t.slice(0, n).replace(/\s+\S*$/, '') + '…');
  function selectPassage(i, remember = true) {
    if (remember && i !== current) previous.push(current);
    current = i;
    update();
  }
  function focusPassage(index) {
    selectPassage(index);
    el('bookline').focus({ preventScroll: true });
    el('bookline').closest('.austen-reader').scrollIntoView({ block: 'nearest' });
  }
  compare.onclick = () => focusPassage(current === first ? second : first);
  openings.addEventListener('change', () => selectPassage(selectedOpening()));
  const draw = pointMap(
    el('austen-canvas'),
    data.xy,
    (ctx, pts) => {
      const w = data.words[current],
        m = data.map[current],
        [x, y] = pts[current];
      const neighbors = [...new Set([...w, ...m])];
      neighbors.forEach((i) => {
        const [a, b] = pts[i];
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(a, b);
        ctx.lineWidth = 1;
        ctx.strokeStyle = w.includes(i) ? '#367b7c' : '#ae704f';
        ctx.setLineDash(w.includes(i) ? [] : [3, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
      });
      for (const i of neighbors) {
        const [a, b] = pts[i],
          inWords = w.includes(i),
          inMap = m.includes(i);
        if (inWords) {
          dot(ctx, a, b, 5.5, '#fffefa', '#146c70', 2);
          if (inMap) dot(ctx, a, b, 3, '#a74a27');
        } else {
          ctx.save();
          ctx.translate(a, b);
          ctx.rotate(Math.PI / 4);
          ctx.fillStyle = '#a74a27';
          ctx.fillRect(-4, -4, 8, 8);
          ctx.strokeStyle = '#fffefa';
          ctx.strokeRect(-4, -4, 8, 8);
          ctx.restore();
        }
      }
      dot(ctx, x, y, 6.5, '#192f35', '#fffefa', 2);
      if (current === first && el('map-view').value === 'near') {
        const width = ctx.canvas.clientWidth,
          height = ctx.canvas.clientHeight;
        const compact = width < 415;
        const caption = (i) => {
          if (i === endNote) return 'End note';
          const book = data.books[data.book[i]];
          return compact ? book.replace(/ (\w)\w+$/, ' $1.') : book;
        };
        ctx.font = '12px system-ui, sans-serif';
        ctx.lineWidth = 0.8;
        const left = [
            passage('Mansfield Park', 1),
            passage('Persuasion', 1),
            passage('Emma', 1),
            passage('Northanger Abbey', 1)
          ],
          right = [passage('Sense & Sensibility', 1), current, endNote];
        for (const [ids, align] of [
          [left, 'left'],
          [right, 'right']
        ]) {
          const sorted = ids.slice().sort((a, b) => pts[a][1] - pts[b][1]);
          const rows = sorted.map((i) => Math.max(9, Math.min(height - 9, pts[i][1])));
          for (let k = 1; k < rows.length; k++) rows[k] = Math.max(rows[k], rows[k - 1] + 22);
          for (let k = rows.length - 1; k >= 0; k--)
            rows[k] = Math.min(rows[k], k === rows.length - 1 ? height - 9 : rows[k + 1] - 22);
          sorted.forEach((i, k) => {
            const [px, py] = pts[i],
              label = caption(i),
              isLeft = align === 'left';
            const margin = compact ? 2 : 8,
              tx = isLeft ? margin : width - margin;
            const edge = tx + (isLeft ? 1 : -1) * (ctx.measureText(label).width + 5);
            const near = px + (isLeft ? -1 : 1) * 8;
            ctx.beginPath();
            ctx.moveTo(near, py);
            ctx.lineTo((edge + near) / 2, rows[k]);
            ctx.lineTo(edge, rows[k]);
            ctx.strokeStyle = '#899c8d';
            ctx.stroke();
            ctx.textAlign = align;
            ctx.textBaseline = 'middle';
            ctx.fillStyle = '#314d4c';
            ctx.fillText(label, tx, rows[k]);
          });
        }
      }
    },
    selectPassage
  );
  function redraw() {
    let bounds = all;
    if (el('map-view').value === 'near') {
      const near = [current, ...data.words[current], ...data.map[current]].map((i) => data.xy[i]);
      const [x0, x1, y0, y1] = limits(near),
        pad = Math.max(x1 - x0, y1 - y0, 0.001) * 0.15;
      bounds = [x0 - pad, x1 + pad, y0 - pad, y1 + pad];
    }
    draw(bounds);
  }
  function update() {
    const i = current,
      w = data.words[i],
      m = data.map[i],
      book = data.books[data.book[i]],
      full = clean(data.text[i]);
    select.querySelector('[data-dynamic]')?.remove();
    if (!starts.has(i)) {
      const opt = new Option(book + ' · passage ' + data.passage[i], i);
      opt.dataset.dynamic = '';
      select.add(opt);
    }
    setBook(data.book[i], data.passage[i]);
    select.value = i;
    back.disabled = !previous.length;
    el('bookline').textContent = book + ' · Passage ' + data.passage[i];
    el('active-quote').textContent =
      '“' + (starts.get(i)?.[1] || snippet(full.replace(/^"/, ''), 170).replace(/"$/, '')) + '”';
    el('full-passage').textContent = full;
    el('passage-details').open = false;
    compare.hidden = i !== first && i !== second;
    if (!compare.hidden) openings.querySelector(`[value="${data.passage[i]}"]`).checked = true;
    compare.textContent = i === first ? 'Read passage 2 →' : '← Read passage 1';
    const count = w.filter((j) => m.includes(j)).length;
    el('overlap').textContent = count + ' of 5 neighbors appear in both lists.';
    el('passage-note').textContent =
      i === first
        ? 'All five matches by word use are the first passages of the other novels.'
        : i === second
          ? 'This is much more typical. For 4,601 of the 7,344 passages the two lists have nothing in common.'
          : 'Select a neighbor to read it and see where its own neighbors fall.';
    for (const [key, ids] of [
      ['word-list', w],
      ['map-list', m]
    ]) {
      const list = el(key);
      list.replaceChildren();
      ids.forEach((j, k) => {
        const li = document.createElement('li'),
          b = document.createElement('button');
        const rank = document.createElement('span');
        rank.className = 'rank';
        rank.textContent = k + 1;
        const s = document.createElement('span');
        s.className = 'excerpt';
        s.textContent = snippet(clean(data.text[j]), 78);
        b.append(rank, ' ', s);
        const matched = w.includes(j) && m.includes(j);
        if (matched) {
          const a = document.createElement('span');
          a.className = 'match';
          a.textContent = 'In both';
          b.append(' ', a);
        }
        const identity = data.books[data.book[j]] + ' · passage ' + data.passage[j];
        b.title = identity + ' — ' + s.textContent;
        b.setAttribute('aria-description', identity);
        b.onclick = () => focusPassage(j);
        li.append(b);
        list.append(li);
      });
    }
    redraw();
  }
  select.onchange = () => selectPassage(Number(select.value));
  back.onclick = () => selectPassage(previous.pop(), false);
  el('map-view').onchange = redraw;
  new ResizeObserver(redraw).observe(el('austen-canvas'));
  update();
}
