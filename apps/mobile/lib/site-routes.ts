import { isCreditsEnabled } from './feature-flags';

/**
 * The customer side of the app shows the website's own pages (site/SitePage.tsx). These rules say which
 * page stands for one of the app's older screens (push notifications, the assistant and saved selections
 * still name those), which few pages the app keeps a screen of its own for, and which it does not show.
 */
export type NativeScreen = 'Assistant';
type Params = Record<string, unknown> | undefined;

const text = (v: unknown): string | null => (typeof v === 'string' && v ? v : typeof v === 'number' ? String(v) : null);
const query = (values: Record<string, unknown>): string => {
  const out = Object.entries(values).flatMap(([k, v]) => { const t = text(v); return t ? [`${k}=${encodeURIComponent(t)}`] : []; }).join('&');
  return out ? `?${out}` : '';
};

const FIXED: Record<string, string> = {
  CustomerDashboard: '/account', Home: '/account', HomeTab: '/account',
  SearchTab: '/account/discover', Offers: '/offers',
  MyBookings: '/account/bookings', BookingsTab: '/account/bookings', MyInvoices: '/account/invoices', InvoiceDetail: '/account/invoices',
  QueueHome: '/account/live-queue', QueueTab: '/account/live-queue',
  Account: '/account/profile', AccountTab: '/account/profile', MyProfile: '/account/profile', MyReviews: '/account/reviews',
  RecentlyViewed: '/account', Notifications: '/account/notifications', CreditsHistory: '/account/rewards', RegisterShop: '/dashboard/register-shop',
  IssueDropBox: '/issue-dropbox', Messages: '/account/messages', Jobs: '/jobs', JobSearch: '/talent/jobs', Professionals: '/talent/professionals',
  JobRegister: '/talent/register', JobProfile: '/talent/profile', JobResume: '/talent/profile/resume', ShiftCode: '/talent/attend',
  HomeServices: '/home-services', HomeSearch: '/home-services/search', HomeBooking: '/home-services/booking', HomeAccount: '/account/home-services', HomeCommunity: '/home-services/community',
  StyleAdvisor: '/style-advisor', StyleGallery: '/style-gallery',
  RoleSelect: '/', CustomerLogin: '/login', EmployeeLogin: '/employee/login', OwnerRegister: '/owner/register', GuestBrowse: '/search',
};

/** The website address for one of the app's older screens; '/account' for one that has none. */
export function siteHrefFor(screen: string, params: Params, signedIn: boolean): string {
  const p = params ?? {};
  const id = (v: unknown) => encodeURIComponent(text(v) ?? '');
  switch (screen) {
    case 'SalonSearch': {
      if (p.initialFavoritesOnly) return '/account/favorites';
      return `${signedIn ? '/account/discover' : '/search'}${query({ shopName: p.initialQuery, style: p.selectedStyleName })}`;
    }
    case 'SalonProfile': return `/${id(p.countryCode)}/${id(p.citySlug)}/${id(p.salonSlug)}${query({ offer: p.offerId, style: p.selectedStyleName })}`;
    case 'BookingDetail': return `/account/bookings#booking-${id(p.bookingId)}`;
    case 'Conversation': return `/account/messages${query({ c: p.conversationId })}`;
    case 'JobDetail': return `/talent/jobs/${id(p.id)}`;
    case 'ProfessionalDetail': return `/talent/professionals/${id(p.slug)}`;
    case 'HomeProfessional': return `/home-services/professionals/${id(p.id)}`;
    case 'HomeTracking': return `/home-services/tracking/${id(p.code)}`;
    case 'OwnerStaffLogin': return p.role === 'STAFF' ? '/staff/login' : '/owner/login';
    case 'PasswordRecovery': return `/forgot-password${query({ audience: p.audience })}`;
    default: return FIXED[screen] ?? (signedIn ? '/account' : '/');
  }
}

/** The talking assistant: the app's own screen does this better. */
export function nativeScreenFor(pathname: string, signedIn: boolean): NativeScreen | null {
  return signedIn && pathname === '/assistant' ? 'Assistant' : null;
}

/**
 * Not in the app: installing the app, and what the stores do not allow here (buying Premium by UPI;
 * FastQue Credits, see lib/feature-flags.ts). Links to these are left out too.
 */
export function isLeftOut(href: string): boolean {
  const path = href.replace(/^https?:\/\/(www\.)?fastque\.com(?=\/|$)/i, '').split(/[?#]/)[0];
  if (/^https?:\/\/(play\.google\.com|apps\.apple\.com)\//i.test(href)) return true;
  if (path === '/app' || path === '/account/premium') return true;
  return !isCreditsEnabled() && (path === '/account/rewards' || path === '/account/credits');
}
