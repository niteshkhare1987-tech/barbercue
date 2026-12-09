import { checkVideoStudioPrompt, composeVideoStudioPrompt, VIDEO_STUDIO_BRAND_STYLE } from './video-studio-prompt';

describe('video studio prompt rules', () => {
  it.each([
    'A barber gives a sharp skin fade to a smiling client',
    'A stylist blow-dries long dark hair in a premium salon',
    'Slow pan across a candle-lit spa room with a happy client',
  ])('allows ordinary salon prompts: %s', (p) => {
    expect(checkVideoStudioPrompt(p).ok).toBe(true);
  });

  it.each([
    ['A famous cricketer getting a haircut', 'fictional'],
    ['Shah Rukh lookalike in the chair', 'fictional'],
    ['A deepfake of a real person', 'fictional'],
    ['A kid getting a first haircut', 'adults'],
    ['A 12-year-old girl at the salon', 'adults'],
    ['Teenager with a new style', 'adults'],
    ['Topless model at a spa', 'not allowed'],
    ['A barber with a gun', 'not allowed'],
    ['Zomato style delivery rider at the salon', 'companies'],
  ])('rejects %s', (p, reasonPart) => {
    const r = checkVideoStudioPrompt(p);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain(reasonPart);
  });

  it('always adds the brand style and the situation before the admin prompt', () => {
    const out = composeVideoStudioPrompt('BEAUTY', '  calm facial  ');
    expect(out.startsWith(VIDEO_STUDIO_BRAND_STYLE)).toBe(true);
    expect(out).toContain('beauty therapist');
    expect(out.endsWith('Shot: calm facial')).toBe(true);
    for (const colour of ['#f2295c', '#f2542d', '#ff7a3d', '#a8791f']) expect(out).toContain(colour);
  });
});
