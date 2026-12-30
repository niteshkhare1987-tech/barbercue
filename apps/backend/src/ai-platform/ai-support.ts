import { HttpStatus } from '@nestjs/common';
import { AppException } from '../common/exceptions/app.exception';

export type AiFlag = 'AI_PLATFORM_ENABLED' | 'AI_HUB_ENABLED';

/** Off unless exactly "true"; AI_PLATFORM_ENABLED gates the hub. Read on every use, so off is immediate. */
export const aiFlag = (name: AiFlag): boolean =>
  process.env.AI_PLATFORM_ENABLED === 'true' && process.env[name] === 'true';

export const aiFail = (
  code: string,
  message: string,
  status: HttpStatus = HttpStatus.BAD_REQUEST,
) => new AppException(code, message, status);

export const aiNotFound = () =>
  aiFail('AI_PLATFORM_DISABLED', 'Not available.', HttpStatus.NOT_FOUND);

/** A limit is reached. The caller goes on without AI. */
export class AiBudgetError extends Error {}
