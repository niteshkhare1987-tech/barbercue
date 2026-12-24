import fs from 'fs';
import path from 'path';
import { homeHindi } from '@barbercue/shared';

jest.mock('next/navigation', () => ({ useRouter: () => ({}), usePathname: () => mockPath, useSearchParams: () => new URLSearchParams() }));
jest.mock('../../../lib/auth-context', () => ({ useAuth: () => ({ user: null, status: 'unauthenticated' }) }));
let mockPath = '/home-services';

const dir = path.join(__dirname, '..');
// Written the same way in both languages.
const SAME = /^(FastQue: .*|WhatsApp|UPI ID: .*|.* \(IST\))$/;

/** Every fixed sentence and simple template that a screen passes to tr(). */
const sentences = (src) => [
  ...[...src.matchAll(/\btr\("((?:[^"\\]|\\.)+)"\)/g)].map((m) => m[1]),
  ...[...src.matchAll(/\btr\(`((?:[^`$]|\$\{[^`{}]*\})+)`\)/g)].map((m) => m[1].replace(/\$\{[^}]*\}/g, (x) => /\? ['"]([^'"]*)['"]/.exec(x)?.[1] ?? '7')),
];

describe('FastQue Home in Hindi', () => {
  it.each(fs.readdirSync(dir).filter((f) => f.endsWith('.tsx') && f !== 'AdminHome.tsx'))('%s has Hindi for all of its wording', (file) => {
    const missing = sentences(fs.readFileSync(path.join(dir, file), 'utf8')).filter((s) => !SAME.test(s) && !/[\u0900-\u097f]/.test(homeHindi(s)));
    expect(missing).toEqual([]);
  });

  it('changes the wording for a Hindi reader, but not on FastQue staff pages', () => {
    const { act, create } = require('react-test-renderer');
    const { KindBadge } = require('../HomeUi');
    const saved = {};
    global.IS_REACT_ACT_ENVIRONMENT = true;
    global.window = { localStorage: { getItem: (k) => saved[k] ?? null }, addEventListener: () => {}, removeEventListener: () => {} };
    const shown = () => {
      let r;
      act(() => { r = create(<KindBadge kind="INDEPENDENT_PROFESSIONAL" label="Independent FastQue Professional" />); });
      return r.toJSON().children.join('');
    };
    expect(shown()).toBe('Independent FastQue Professional');
    saved['fq-home-lang'] = '"hi"';
    expect(shown()).toBe('स्वतंत्र FastQue प्रोफेशनल');
    mockPath = '/dashboard/admin/home';
    expect(shown()).toBe('Independent FastQue Professional');
    delete global.window;
  });
});
