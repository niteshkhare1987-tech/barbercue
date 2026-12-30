import { z } from 'zod';

/** Same shape as viRouteSchema in the backend. contracts/vi-ask.json is tested on both sides. */
export const reportInput = z
  .object({
    tool: z
      .enum(['visitors', 'live_now', 'top_demand_cities', 'onboarding_targets', 'abandonment', 'compare_cities', 'top_searches', 'channels', 'conversion', 'revenue'])
      .describe('The report'),
    period: z
      .enum(['today', 'yesterday', '7d', '30d', '90d', 'month', 'quarter', 'year'])
      .optional()
      .describe('Leave out when the question names no time'),
    cities: z.array(z.string().max(60)).max(2).optional().describe('Only for compare_cities: exactly the two places named'),
    limit: z.number().int().min(1).max(200).optional().describe('Only for onboarding_targets: how many salons'),
  })
  .strict();

export const runInput = z.object({ question: z.string().min(2).max(500) }).strict();
