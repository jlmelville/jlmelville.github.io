const filter = document.querySelector('#filter');
const status = document.querySelector('[role="status"]');
const years = document.querySelectorAll('main section');

// Match both "tsne" and "t-SNE", including a pasted nonbreaking hyphen.
function normalize(text) {
  return text.toLowerCase().replace(/[-‐‑]/g, '');
}

function showMatches() {
  const terms = normalize(filter.value).trim().split(/\s+/);
  let count = 0;
  for (const year of years) {
    const heading = year.querySelector('h2').textContent;
    const previous = count;
    for (const item of year.querySelectorAll('li')) {
      const text = normalize(heading + ' ' + item.textContent);
      item.hidden = !terms.every((term) => text.includes(term));
      if (!item.hidden) count++;
    }
    year.hidden = count === previous;
  }
  document.querySelector('nav').hidden = terms[0] !== '';
  status.textContent =
    count === 0 ? 'No matches. Try fewer words.' : count === 1 ? '1 article' : count + ' articles';
}

filter.addEventListener('input', showMatches);
showMatches();
filter.closest('.lookup').hidden = false;
