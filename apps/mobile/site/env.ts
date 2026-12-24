import { getApiBaseUrl } from '../lib/api';

/**
 * The website's public settings (NEXT_PUBLIC_…), the same values its live build has. They are part of
 * every page a visitor gets, so nothing here is secret. Change a value here when it changes there.
 */
export const siteEnv = {
  SITE_URL: 'https://fastque.com',
  values: {
    get NEXT_PUBLIC_API_BASE_URL() { return getApiBaseUrl(); },
    get NEXT_PUBLIC_BACKEND_ORIGIN() { return getApiBaseUrl().replace(/\/api\/v1\/?$/, ''); },
    NEXT_PUBLIC_SITE_URL: 'https://fastque.com',
    NEXT_PUBLIC_CONNECT_RECRUITMENT_ENABLED: 'true',
    NEXT_PUBLIC_FASTQUE_CONNECT_ENABLED: 'true',
    NEXT_PUBLIC_FASTQUE_DIRECT_COMMERCE_ENABLED: 'true',
    NEXT_PUBLIC_FASTQUE_HOME_ENABLED: 'true',
    NEXT_PUBLIC_FASTQUE_TALENT_ENABLED: 'true',
    NEXT_PUBLIC_FASTQUE_WHATSAPP: '+919650841437',
    NEXT_PUBLIC_GOOGLE_CLIENT_ID: '871155185690-bcl6bu22nphvg85hklflag78sqfp7khv.apps.googleusercontent.com',
    NEXT_PUBLIC_GROWTH_AI_ENABLED: 'true',
    NEXT_PUBLIC_WORK_MARKETPLACE_ENABLED: 'true',
    // The app does not measure visits: no cookies, no question about them.
    NEXT_PUBLIC_VISITOR_INTEL_ENABLED: undefined,
  } as Record<string, string | undefined>,
};
