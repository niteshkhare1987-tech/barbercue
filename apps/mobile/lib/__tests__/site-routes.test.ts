import { isLeftOut, nativeScreenFor, siteHrefFor } from '../site-routes';

describe('website pages in the app', () => {
  it('opens the matching website page for the screens notifications and the assistant name', () => {
    expect(siteHrefFor('BookingDetail', { bookingId: 'b1' }, true)).toBe('/account/bookings#booking-b1');
    expect(siteHrefFor('Conversation', { conversationId: 'c 1' }, true)).toBe('/account/messages?c=c%201');
    expect(siteHrefFor('QueueHome', undefined, true)).toBe('/account/live-queue');
    expect(siteHrefFor('SalonSearch', { initialFavoritesOnly: true }, true)).toBe('/account/favorites');
    expect(siteHrefFor('SalonSearch', { initialQuery: 'hair & spa' }, false)).toBe('/search?shopName=hair%20%26%20spa');
    expect(siteHrefFor('SalonProfile', { countryCode: 'in', citySlug: 'delhi', salonSlug: 'a' }, true)).toBe('/in/delhi/a');
  });

  it('goes home for a screen without a page', () => {
    expect(siteHrefFor('Unknown', undefined, true)).toBe('/account');
    expect(siteHrefFor('Unknown', undefined, false)).toBe('/');
  });

  it('keeps the talking assistant native, for customers only', () => {
    expect(nativeScreenFor('/assistant', true)).toBe('Assistant');
    expect(nativeScreenFor('/style-advisor', true)).toBeNull();
    expect(siteHrefFor('StyleAdvisor', undefined, true)).toBe('/style-advisor');
    expect(nativeScreenFor('/assistant', false)).toBeNull();
    expect(nativeScreenFor('/account', true)).toBeNull();
  });

  it('leaves out what the app stores do not allow', () => {
    for (const href of ['/app', '/account/premium', 'https://fastque.com/app?x=1', 'https://play.google.com/store/apps/details?id=x']) expect(isLeftOut(href)).toBe(true);
    for (const href of ['/account', '/search', '/account/profile', 'https://maps.google.com/']) expect(isLeftOut(href)).toBe(false);
  });
});
