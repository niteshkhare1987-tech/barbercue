/// <reference types="jest" />
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const TIME = join(__dirname, '../../time');
const read = (file: string) => readFileSync(join(TIME, file), 'utf8');

/** Owner's rule: our original logo stands on every page and is never changed. */
describe('our logo', () => {
  it('stands on every screen of our own', () => {
    const screens = readdirSync(TIME).filter((f) => f.endsWith('.tsx') && f !== 'parts.tsx' && (f === 'Terms.tsx' || /<Frame[ >]/.test(read(f))));
    expect(screens.length).toBeGreaterThan(9);
    expect(screens.filter((f) => !/<(Bar|Logo)[ />]/.test(read(f)))).toEqual([]);
  });

  it('is the original picture, the same file as on the website', () => {
    expect(read('parts.tsx')).toContain("require('../assets/brand/fastque-clean-lockup.png')");
    const print = (file: string) => createHash('sha256').update(readFileSync(join(__dirname, '../../../..', file))).digest('hex');
    expect(print('apps/mobile/assets/brand/fastque-clean-lockup.png')).toBe(print('apps/web/public/brand/fastque-clean-lockup-transparent.png'));
    expect(print('apps/mobile/assets/brand/fastque-clean-lockup.png')).toBe('2cfb74dd8f4358710582fd910a075fb2b7453716f74c491dbcddc291319158c2');
  });
});
