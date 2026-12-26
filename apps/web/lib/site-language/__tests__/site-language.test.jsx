import { JSDOM } from 'jsdom';
import { createTranslator } from '../translate';
import { startPageTranslator } from '../page-translator';
import site from '../hi-site.json';
import workspace from '../hi-workspace.json';
import { FIELD_NOTICE_POINTS } from '@barbercue/shared';

const words = {
  'Book now': 'अभी बुक करें',
  'Loading…': 'लोड हो रहा है…',
  '{0} people waiting': '{0} लोग इंतज़ार में',
  '{0} salon{1}': '{0} सैलून',
  '{0} at {1}': '{1} पर {0}',
  'Search salons': 'सैलून खोजें',
};
const settle = () => new Promise((r) => setTimeout(r, 0));

it.each([['site', site], ['workspace', workspace]])('every %s entry is filled and only uses parts its English has', (_, file) => {
  const slots = (s) => s.match(/\{\d+\}/g) ?? [];
  const wrong = Object.entries(file).filter(([en, hi]) => !hi.trim() || slots(hi).some((x) => !slots(en).includes(x)));
  expect(wrong).toEqual([]);
});

describe('translate', () => {
  const hi = createTranslator([words], 'HI');
  it('translates sentences, changing parts and marks around the words', () => {
    expect(hi(' Book now ')).toBe(' अभी बुक करें ');
    expect(hi('BOOK NOW →')).toBe('अभी बुक करें →');
    expect(hi('3 people waiting')).toBe('3 लोग इंतज़ार में');
  });
  it('leaves names, typed sentences and unknown wording in English', () => {
    expect(hi('Handsome Salon')).toBeNull();
    expect(hi('Great service at Handsome')).toBeNull();
    expect(hi('₹200')).toBeNull();
    expect(hi('2 salons')).toBe('2 सैलून');
    expect(hi('2 salons near Noida')).toBeNull();
  });
  it('uses the button wording only on buttons and links', () => {
    const open = createTranslator([{ Open: 'खुला', '[button] Open': 'खोलें' }], 'HI');
    expect(open('Open')).toBe('खुला');
    expect(open('Open', true)).toBe('खोलें');
    expect(open('Open')).toBe('खुला');
  });
  it('writes Hinglish in Roman letters', () => {
    const text = createTranslator([words], 'HINGLISH')('Book now');
    expect(text).toMatch(/^[A-Za-z ]+$/);
  });
});

describe('page', () => {
  beforeAll(() => {
    const { window } = new JSDOM('<!doctype html><body></body>');
    Object.assign(global, { window, document: window.document, Node: window.Node, MutationObserver: window.MutationObserver });
  });
  afterAll(() => ['window', 'document', 'Node', 'MutationObserver'].forEach((k) => delete global[k]));

  it('translates what is there and what comes later, skips typed text, and restores English', async () => {
    document.body.innerHTML = '<button title="Book now">Book now</button><p></p><input placeholder="Search salons"><textarea>Book now</textarea><b translate="no">Book now</b><select><option>Book now</option><option value="1">Book now</option></select>';
    const before = document.body.innerHTML;
    const p = document.querySelector('p');
    const count = document.createTextNode('3');
    p.append(count, document.createTextNode(' people waiting'));
    const stop = startPageTranslator(document.body, createTranslator([words], 'HI'));
    const button = document.querySelector('button');
    expect(button.textContent).toBe('अभी बुक करें');
    expect(button.title).toBe('अभी बुक करें');
    expect(document.querySelector('input').placeholder).toBe('सैलून खोजें');
    expect(document.querySelector('textarea').value).toBe('Book now');
    expect(document.querySelector('b').textContent).toBe('Book now');
    expect([...document.querySelectorAll('option')].map((o) => o.textContent)).toEqual(['Book now', 'अभी बुक करें']);
    expect(p.textContent).toBe('3 लोग इंतज़ार में');

    count.data = '4'; // React updates only the number
    button.firstChild.data = 'Loading…';
    const late = document.createElement('i');
    late.textContent = 'Book now';
    document.body.append(late);
    await settle();
    expect(p.textContent).toBe('4 लोग इंतज़ार में');
    expect(button.textContent).toBe('लोड हो रहा है…');
    expect(late.textContent).toBe('अभी बुक करें');

    stop();
    expect(p.textContent).toBe('4 people waiting');
    expect(button.textContent).toBe('Loading…');
    late.remove(); p.textContent = ''; button.textContent = 'Book now';
    expect(document.body.innerHTML).toBe(before);
  });

  it('leaves a part in English until React has taken it over, then translates it', async () => {
    global.IS_REACT_ACT_ENVIRONMENT = false;
    const React = require('react');
    const { renderToString } = require('react-dom/server');
    const { hydrateRoot } = require('react-dom/client');
    const problems = [];
    let stop;
    let ready;
    const slow = new Promise((resolve) => { ready = resolve; });
    let loaded = true; // the server has the slow part; the browser is still waiting for it
    const Slow = () => {
      if (!loaded) React.use(slow);
      return <p title="Book now">Book now</p>;
    };
    const Language = () => {
      React.useEffect(() => { stop = startPageTranslator(document.body, createTranslator([words], 'HI')); }, []);
      return null;
    };
    const App = () => (
      <main>
        <h1>Book now</h1>
        <React.Suspense fallback={null}><b>Book now</b>Book now</React.Suspense>
        <React.Suspense fallback={null}><Slow /></React.Suspense>
        <Language />
      </main>
    );
    document.body.innerHTML = `<div id="root">${renderToString(<App />)}</div>`;
    const server = document.querySelector('p');
    loaded = false;
    const root = hydrateRoot(document.getElementById('root'), <App />, { onRecoverableError: (e) => problems.push(e.message) });
    try {
      await new Promise((r) => setTimeout(r, 450));
      expect(document.querySelector('h1').textContent).toBe('अभी बुक करें');
      expect(document.querySelector('main').textContent).toBe('अभी बुक करेंअभी बुक करेंअभी बुक करेंBook now');
      expect(server.title).toBe('Book now');

      loaded = true;
      ready();
      await new Promise((r) => setTimeout(r, 450));
      expect(document.querySelector('p')).toBe(server); // kept, not built again
      expect(server.textContent).toBe('अभी बुक करें');
      expect(server.title).toBe('अभी बुक करें');
      expect(problems).toEqual([]);
      stop();
      expect(document.querySelector('main').textContent).toBe('Book now'.repeat(4));
    } finally {
      root.unmount();
      await new Promise((r) => setTimeout(r, 50));
    }
  });
});

it('field staff can read every point of the location notice in Hindi and Hinglish before they agree', () => {
  for (const language of ['HI', 'HINGLISH']) {
    const say = createTranslator([site, workspace], language);
    for (const text of [...FIELD_NOTICE_POINTS, 'I understand and agree', 'Your working hours: 07:00 to 21:00, Mon, Tue. Location history is deleted after 90 days.']) {
      expect([text, say(text) ?? text]).not.toEqual([text, text]);
    }
  }
});
