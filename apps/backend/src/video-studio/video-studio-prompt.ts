import { VIDEO_STUDIO_SITUATION_DIRECTION, type VideoStudioSituation } from '@barbercue/shared';

/**
 * The FastQue look and the content rules. The server adds this to every prompt, so no admin has
 * to remember it and nobody can drop it by leaving it out of their prompt.
 */
export const VIDEO_STUDIO_BRAND_STYLE =
  'Photorealistic cinematic commercial footage, shot on a high-end cinema camera with anamorphic lenses, ' +
  'shallow depth of field, soft bokeh, 24fps, gentle film grain. Deep black and charcoal base; warm tungsten ' +
  'pendant lights; accent light in magenta-pink (#f2295c), coral (#f2542d) and orange (#ff7a3d), with soft violet ' +
  'glow and brushed gold (#a8791f) details. Smooth slow camera movement, no cuts. All people are fictional adults. ' +
  'No text, captions, logos, signage, neon signs, lettering, hashtags, watermarks or numbers anywhere in the frame. ' +
  'No dialogue and no music; quiet ambient room tone only.';

export function composeVideoStudioPrompt(situation: VideoStudioSituation, prompt: string): string {
  return `${VIDEO_STUDIO_BRAND_STYLE}\n\n${VIDEO_STUDIO_SITUATION_DIRECTION[situation]}\n\nShot: ${prompt.trim()}`;
}

/**
 * Prompts the studio refuses before any money is spent. The filter is deliberately simple and
 * conservative. Google applies its own safety checks as well; this check stops the obvious cases
 * (real or famous people, minors, sexual or violent content, brands) without paying for a
 * generation that Google would block or that FastQue must not publish.
 */
const RULES: Array<{ re: RegExp; reason: string }> = [
  {
    re: /\b(celebrit(y|ies)|famous|film ?star|movie ?star|bollywood (actor|actress|star)|cricketer|influencer|look ?alike|lookalike|deepfake|real person|real people|politician|prime minister|chief minister)\b/i,
    reason: 'The studio only shows fictional people. Remove references to real, famous or look-alike people.',
  },
  {
    re: /\b(child|children|kid|kids|minor|minors|baby|babies|toddler|teen|teens|teenager|school ?(boy|girl)|boy of \d|girl of \d|under ?18|\d{1,2}[- ]?(year|yr)s?[- ]?old)\b/i,
    reason: 'The studio only shows adults. Remove references to children or minors.',
  },
  {
    re: /\b(nude|naked|topless|lingerie|sexy|sexual|erotic|nsfw|blood|gore|weapon|gun|knife fight|violence|violent)\b/i,
    reason: 'That content is not allowed in FastQue brand videos.',
  },
  {
    re: /\b(logo of|brand logo|zomato|swiggy|urban company|lakme|loreal|l'or[eé]al|naturals salon|jawed habib|nike|adidas)\b/i,
    reason: 'Do not use other companies’ names, logos or branding.',
  },
];

export function checkVideoStudioPrompt(prompt: string): { ok: true } | { ok: false; reason: string } {
  for (const rule of RULES) {
    if (rule.re.test(prompt)) return { ok: false, reason: rule.reason };
  }
  return { ok: true };
}
