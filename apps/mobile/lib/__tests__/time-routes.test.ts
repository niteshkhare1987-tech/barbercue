import { appScreenFor, tabFor, tabHref } from '../time-routes';

const names = (href: string, signedIn = false) => appScreenFor(href, signedIn)?.name ?? null;

describe('which addresses are the app’s own screens', () => {
  it('home, search, a salon, its line, its bookings and the live turn', () => {
    expect(names('/')).toBe('TimeHome');
    expect(names('/account', true)).toBe('TimeHome');
    expect(names('/search?city=noida')).toBe('TimeExplore');
    expect(names('/account/discover', true)).toBe('TimeExplore');
    expect(names('/in/noida/royal-salon')).toBe('TimeSalon');
    expect(names('/queue/royal-salon?country=in&city=noida')).toBe('TimeJoin');
    expect(names('/book/royal-salon?country=in&city=noida')).toBe('TimeBook');
    expect(names('/account/live-queue', true)).toBe('TimeTurn');
    expect(names('/account/menu', true)).toBe('TimeMenu');
    expect(names('/account/notifications', true)).toBe('TimeNews');
  });

  it('visits and one visit, however the address names it', () => {
    expect(names('/account/bookings', true)).toBe('TimeVisits');
    for (const href of ['/account/bookings?visit=b-1', '/account/bookings#booking-b-1']) expect(appScreenFor(href, true)).toEqual({ name: 'TimeVisit', params: { id: 'b-1' } });
    expect(names('/account/bookings?view=site&tab=all', true)).toBeNull();
  });

  it('the looks, one look on a photo, and the looks that were kept', () => {
    expect(names('/style-gallery')).toBe('TimeStyles');
    expect(appScreenFor('/style-gallery?look=low-fade', false)).toEqual({ name: 'TimeTry', params: { look: 'low-fade' } });
    expect(appScreenFor('/style-advisor', true)).toEqual({ name: 'TimeTry', params: undefined });
    expect(names('/account/style-gallery', true)).toBe('TimeLooks');
  });

  it('carries over what the address says', () => {
    expect(appScreenFor('/book/royal-salon?country=in&city=noida&serviceId=a,b&staffId=s&date=2026-12-25&offer=o', true)?.params).toMatchObject({
      countryCode: 'in', citySlug: 'noida', salonSlug: 'royal-salon', serviceIds: ['a', 'b'], staffId: 's', date: '2026-12-25', offer: 'o',
    });
    expect(appScreenFor('/account/live-queue?salon=s1', false)?.params).toEqual({ salonId: 's1' });
    expect(appScreenFor('/search?service=Beard%20Trim&city=noida', false)?.params).toEqual({ service: 'Beard Trim', city: 'noida', when: 'now' });
  });

  it('leaves every other address, and the ones asked for on purpose, to the website’s pages', () => {
    for (const href of ['/search?view=site', '/search?view=site&map=1', '/search?minRating=4', '/in/noida/royal-salon?view=site', '/in/noida/areas/sector-18', '/in/noida/royal-salon/videos',
      '/in/noida', '/offers', '/login', '/account/profile', '/queue/royal-salon', '/dashboard', '/about', '/#how']) expect(names(href, true)).toBeNull();
  });
});

describe('the bar at the bottom', () => {
  it('opens every tab and finds its way back to it', () => {
    for (const tab of ['visits', 'styles'] as const) expect(tabFor(tabHref(tab, true), true)).toBe(tab);
    expect(tabFor(tabHref('you', false), false)).toBe('you');
    expect(tabFor('/account/profile', true)).toBe('you');
    expect(tabFor('/offers', false)).toBe('explore');
  });
  it('stays away from pages outside of it', () => {
    expect(tabFor('/register', false)).toBeNull();
    expect(tabFor('/for-business', true)).toBeNull();
  });
});
