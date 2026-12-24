import { IdleGate } from '../common/idle-gate/idle-gate';

/**
 * Lets the CRM reminder sweep rest until the next reminder is due. Every change that can bring a
 * reminder forward arms it: tasks, meetings, calls, lead follow-ups, and a reminder being read (an
 * item that is still overdue is then reminded again). Unfinished onboarding applications need no
 * arm: they are reminded after 3 days, and the safety check finds them long before that.
 */
export const crmReminderGate = new IdleGate();
