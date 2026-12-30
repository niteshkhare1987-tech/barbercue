import { Agent } from '@mastra/core/agent';
import { backendTool } from '../../backend-tool.js';
import { PROMPT, PROMPT_VERSION } from './prompt.js';
import { reportInput, runInput } from './schema.js';
import type { HubAgent } from '../index.js';

const analytics_report = backendTool({
  id: 'analytics_report',
  name: 'analytics.report',
  description: 'Runs one FastQue visitor report and returns its numbers. Read only.',
  inputSchema: reportInput,
});

export const viAsk: HubAgent = {
  id: 'vi-ask',
  promptVersion: PROMPT_VERSION,
  input: runInput,
  message: (input) => (input as { question: string }).question,
  /** Words that mean "no answer" and must never reach a person. */
  noAnswer: ['OUTSIDE', 'UNAVAILABLE'],
  build: (model) =>
    new Agent({
      id: 'vi-ask',
      name: 'Ask FastQue',
      instructions: PROMPT,
      model,
      maxRetries: 0,
      tools: { analytics_report },
    }),
};
