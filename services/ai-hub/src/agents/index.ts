import type { Agent, AgentConfig } from '@mastra/core/agent';
import type { z } from 'zod';
import { viAsk } from './vi-ask/agent.js';

export interface HubAgent {
  id: string;
  promptVersion: string;
  input: z.ZodTypeAny;
  message: (input: unknown) => string;
  noAnswer: string[];
  build: (model: AgentConfig['model']) => Agent;
}

export const agents: Record<string, HubAgent> = { [viAsk.id]: viAsk };
