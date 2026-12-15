// Acceptance for specs/seo-sheet-review.feature.md. Run with node --test.
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const file = new URL('index.html', import.meta.url);
function load(url, saved) {
  const { window } = new JSDOM(readFileSync(file, 'utf8'), {
    url, runScripts: 'dangerously',
    beforeParse(w) {
      if (saved) w.localStorage.setItem('frost.seo.review.v1', saved);
    },
  });
  const document = window.document;
  const get = selector => document.querySelector(selector);
  const pick = () => get('#choices input').click();
  return { window, document, get, pick };
}

test('compare-each-surface', () => {
  const { document, get } = load();
  const names = ['Overview', 'On-Page', 'Content', 'Links', 'Images', 'Social', 'Schema',
    'Indexability', 'Page Speed', 'Compliance', 'JavaScript', 'SERP', 'Visibility',
    'Search Console', 'Changes', 'Inspector', 'SEO Rail', 'More Panels', 'SEO Sheet'];
  const ids = new Set();
  for (const name of names) {
    assert.equal(get('#surface').textContent, name);
    const path = get('#before img').getAttribute('src');
    assert.ok(existsSync(new URL(path, file)), path);
    assert.ok(get('#finding').textContent && get('#keep').textContent);
    const choices = document.querySelectorAll('#choices input[type=checkbox]');
    assert.equal(choices.length, 3);
    for (const input of choices) {
      ids.add(input.value);
      assert.ok(get('#after [data-part="'+input.value+'"]'), input.value);
    }
    get('#next').click();
  }
  assert.equal(ids.size, 57);
  for (const img of document.querySelectorAll('template.evidence')) {
    assert.ok(existsSync(new URL(img.content.querySelector('img').getAttribute('src'), file)));
  }
});

test('shortlist-across-surfaces', () => {
  const { get, pick, window } = load('https://review.invalid');
  assert.equal(get('#choices input').checked, false);
  pick();
  get('#next').click();
  pick();
  get('#picks').click();
  const output = get('#output').value;
  assert.match(output, /01A.+Overview/);
  assert.match(output, /02A.+On-Page/);
  assert.doesNotMatch(output, /01B/);
  const saved = window.localStorage.getItem('frost.seo.review.v1');
  const restored = load('https://review.invalid', saved);
  restored.get('#picks').click();
  assert.equal(restored.get('#output').value, output);
  get('#clear').click();
  assert.equal(get('#output').value, '');
  get('#undo').click();
  assert.equal(get('#output').value, output);
  get('#browse').click();
  get('#search').value = 'JavaScript';
  get('#search').dispatchEvent(new window.Event('input'));
  assert.match(get('#results').textContent, /JavaScript/);
  assert.doesNotMatch(get('#results').textContent, /Inspector/);
  get('#start').click();
  assert.ok(get('#results input'));
});

test('review-without-storage', () => {
  const { get, pick } = load();
  pick();
  get('#next').click();
  get('#previous').click();
  assert.equal(get('#choices input').checked, true);
  get('#picks').click();
  assert.match(get('#output').value, /01A/);
});

test('compare-each-surface — highlights and alternate captures never change the shortlist', () => {
  const { document, get, window } = load();
  for (let i = 0; i < 19; i++) {
    for (const button of document.querySelectorAll('#choices button[data-idea]')) {
      button.click();
      assert.equal(get('#after .marked').dataset.part, button.dataset.idea);
      button.click();
      assert.equal(get('#after .marked'), null);
    }
    const first = get('#before img').getAttribute('src');
    get('#theme').click();
    assert.notEqual(get('#before img').getAttribute('src'), first);
    for (const option of get('#state').options) {
      get('#state').value = option.value;
      get('#state').dispatchEvent(new window.Event('change'));
      assert.ok(existsSync(new URL(get('#before img').getAttribute('src'), file)));
    }
    get('#next').click();
  }
  assert.equal(get('#tally').textContent, '0');
  get('#start').click();
  get('#addSix').click();
  assert.equal(get('#tally').textContent, '6');
  get('#results button[data-idea]').click();
  assert.equal(get('#after .marked').dataset.part, '17A');
  assert.equal(get('#choices input').checked, true);
});
