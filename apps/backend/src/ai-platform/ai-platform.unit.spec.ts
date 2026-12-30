import { generateKeyPairSync } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';
import { JwtService } from '@nestjs/jwt';
import { summaryProblem } from '../visitor-intel/vi-ask-guard';
import { VI_ASK_TOOLS, viRouteSchema } from '../visitor-intel/vi-ask.service';
import {
  aiModels,
  costMicroUsd,
  isRetired,
  retiresSoon,
  usableModel,
} from './ai-models';
import { AiPermitService } from './ai-permit.service';
import { VI_ASK_AGENT, aiAgent, aiAgents } from './ai-registry';
import { aiFlag } from './ai-support';

const pem = (curve: string) =>
  generateKeyPairSync('ec', { namedCurve: curve })
    .privateKey.export({ type: 'pkcs8', format: 'pem' })
    .toString();
const env = { ...process.env };
afterEach(() => {
  process.env = { ...env };
});

describe('switches', () => {
  it('are off unless exactly "true", and the platform switch gates the hub', () => {
    delete process.env.AI_PLATFORM_ENABLED;
    process.env.AI_HUB_ENABLED = 'true';
    expect(aiFlag('AI_HUB_ENABLED')).toBe(false);
    process.env.AI_PLATFORM_ENABLED = 'TRUE';
    expect(aiFlag('AI_HUB_ENABLED')).toBe(false);
    process.env.AI_PLATFORM_ENABLED = 'true';
    expect(aiFlag('AI_HUB_ENABLED')).toBe(true);
  });
});

describe('models', () => {
  it('works out cost in millionths of a dollar, rounded up', () => {
    const m = usableModel('gemini-3.5-flash-lite')!;
    expect(costMicroUsd(m, 3000, 120)).toBe(1200);
    expect(costMicroUsd(m, 1, 0)).toBe(1);
  });
  it('refuses unknown and retired models and warns 60 days ahead', () => {
    expect(usableModel('gpt-imaginary')).toBeNull();
    expect(usableModel(null)).toBeNull();
    const m = { retiresOn: '2027-03-15' };
    expect(isRetired(m, new Date('2027-03-15T10:00:00Z'))).toBe(false);
    expect(isRetired(m, new Date('2027-03-16T10:00:00Z'))).toBe(true);
    expect(retiresSoon(m, new Date('2027-01-01T00:00:00Z'))).toBe(false);
    expect(retiresSoon(m, new Date('2027-01-20T00:00:00Z'))).toBe(true);
  });
  it('only our own computer may be free', () => {
    for (const m of aiModels())
      if (m.provider !== 'local')
        expect(Math.min(m.inUsd, m.outUsd)).toBeGreaterThan(0);
  });
});

describe('run permits', () => {
  const p = { runId: 'r1', agentId: 'vi-ask', tools: ['analytics.report'] };
  it('reads back its own permit', () => {
    process.env.AI_PERMIT_PRIVATE_KEY = pem('prime256v1').replace(/\n/g, '\\n');
    const s = new AiPermitService();
    expect(s.read(`Bearer ${s.issue(p, 5000)}`)).toEqual(p);
  });
  it('refuses a missing, changed, expired, foreign or unsigned permit', () => {
    process.env.AI_PERMIT_PRIVATE_KEY = pem('prime256v1');
    const s = new AiPermitService();
    const good = s.issue(p, 5000);
    const [h, b, sig] = good.split('.');
    const claims = JSON.parse(Buffer.from(b, 'base64url').toString()) as object;
    const changed = Buffer.from(
      JSON.stringify({ ...claims, tools: ['bookings.cancel'] }),
    ).toString('base64url');
    const none = Buffer.from('{"alg":"none","typ":"JWT"}').toString(
      'base64url',
    );
    expect(s.read(undefined)).toBeNull();
    expect(s.read(good)).toBeNull();
    expect(s.read(`Bearer ${h}.${changed}.${sig}`)).toBeNull();
    expect(s.read(`Bearer ${none}.${b}.`)).toBeNull();
    expect(s.read(`Bearer ${s.issue(p, -5000)}`)).toBeNull();
    // A login token signed with a shared secret is not a permit.
    const login = new JwtService({}).sign(
      { jti: 'r1', tools: [] },
      { secret: 'x' },
    );
    expect(s.read(`Bearer ${login}`)).toBeNull();
    process.env.AI_PERMIT_PRIVATE_KEY = pem('prime256v1');
    expect(s.read(`Bearer ${good}`)).toBeNull();
  });
  it('is not configured without a P-256 key', () => {
    const s = new AiPermitService();
    delete process.env.AI_PERMIT_PRIVATE_KEY;
    expect(s.configured()).toBe(false);
    process.env.AI_PERMIT_PRIVATE_KEY = 'rubbish';
    expect(s.configured()).toBe(false);
    process.env.AI_PERMIT_PRIVATE_KEY = pem('secp384r1');
    expect(s.configured()).toBe(false);
  });
});

describe('contract with the AI Hub', () => {
  const c = JSON.parse(
    readFileSync(
      join(__dirname, '../../../../services/ai-hub/contracts/vi-ask.json'),
      'utf8',
    ),
  ) as {
    tool: string;
    promptVersion: string;
    accepted: { tool: string }[];
    refused: unknown[];
  };
  it('accepts and refuses exactly what the contract says', () => {
    for (const x of c.accepted)
      expect(viRouteSchema.strict().safeParse(x).success).toBe(true);
    for (const x of c.refused)
      expect(viRouteSchema.strict().safeParse(x).success).toBe(false);
    expect(c.accepted.map((x) => x.tool).sort()).toEqual(
      [...VI_ASK_TOOLS].sort(),
    );
    const a = aiAgent(VI_ASK_AGENT)!;
    expect(a.tools).toEqual([c.tool]);
    expect(a.promptVersion).toBe(c.promptVersion);
  });
  it('no agent has a tool that changes anything', () => {
    for (const a of aiAgents()) expect(a.tools).toEqual(['analytics.report']);
  });
});

describe('check of the summary', () => {
  const report = {
    periodLabel: 'Last 7 days',
    answer: '1,240 unique visitors (1,500 visits), up 12.5%.',
    metrics: [{ label: 'Unique visitors', value: 1240 }],
    table: { columns: ['City'], rows: [['Indore', 310]] },
  };
  const check = (t: string, q = 'how many people came?') =>
    summaryProblem(t, q, report);
  it.each([
    'We had 1240 visitors in the last 7 days.',
    '1,240 visitors came, 310 of them from Indore.',
    'पिछले ७ दिनों में १२४० लोग आए।',
    'Pichle 7 din me 1240 log aaye.',
  ])('shows: %s', (t) => expect(check(t)).toBeNull());
  it.each([
    ['We had 1250 visitors.', 'number'],
    ['पिछले ७ दिनों में १२५० लोग आए।', 'number'],
    ['About 1.2 thousand people came.', 'words'],
    ['Visitors doubled.', 'words'],
    ['12.5 percent, or 13 people.', 'words'],
    ['I have launched a campaign in Indore.', 'claim'],
    ['See https://example.com', 'link'],
    ['  ', 'empty'],
    ['a'.repeat(1201), 'long'],
  ])('refuses: %s', (t, why) => expect(check(t)).toBe(why));
  it('allows a number the person wrote', () => {
    expect(check('You asked about 50 salons.', 'next 50 salons')).toBeNull();
  });
});
