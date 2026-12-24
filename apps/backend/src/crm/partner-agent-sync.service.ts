import { createHash, createHmac, timingSafeEqual } from 'crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  CRM_WORKFLOW_LEAD_STATUSES,
  PARTNER_AGENT_DEMO_MINUTES,
  PartnerAgentErrorCode,
  leadStatusAfterCall,
  partnerAgentCallOutcome,
  partnerAgentTaskFor,
  type CrmLeadStatus,
  type PartnerAgentResult,
  type PartnerAgentResultStatus,
  type PartnerAgentSyncInput,
  type PartnerAgentSyncResponse,
} from '@barbercue/shared';
import { AppException } from '../common/exceptions/app.exception';
import { PrismaService } from '../prisma/prisma.service';
import { isContactLedgerConfigured } from '../salon-setup/contact-ledger.config';
import { logLeadActivity, notifyCrm } from './crm-events';
import { crmReminderGate } from './crm-reminder-gate';

type Tx = Prisma.TransactionClient;
interface Actor {
  employeeProfileId: string;
  userId: string;
}

const MIN_SECRET_LENGTH = 32;
const OPT_OUT_REASON = 'Asked not to be called (FastQue partner agent)';
const SOURCE_NOTE =
  'Added by the FastQue partner agent (AI call to an owner who asked for one).';

/** On only when explicitly enabled, with a long secret and the employee the agent acts as. */
export function isPartnerAgentSyncConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return (
    env.PARTNER_AGENT_SYNC_ENABLED === 'true' &&
    (env.PARTNER_AGENT_SYNC_SECRET ?? '').trim().length >= MIN_SECRET_LENGTH &&
    !!(env.PARTNER_AGENT_EMPLOYEE_CODE ?? '').trim()
  );
}

/** Constant-time check of `Authorization: Bearer <secret>` (digests, so length is not leaked either). */
export function partnerAgentAuthorized(
  header: string | undefined,
  secret: string,
): boolean {
  const digest = (s: string) => createHash('sha256').update(s).digest();
  return timingSafeEqual(
    digest(header ?? ''),
    digest(`Bearer ${secret.trim()}`),
  );
}

const last10 = (phone: string) => phone.replace(/\D/g, '').slice(-10);

/**
 * Applies results pushed by the FastQue partner agent (tools/partner-agent) to the Employee CRM:
 * each call attempt becomes one CrmCall, a booked demo a CrmMeeting, a callback a scheduled CrmCall,
 * a handoff (or an unresolved connected call) a CrmTask, and an opt-out closes the lead and adds the
 * number to the platform do-not-contact list. Idempotent per attempt through PartnerAgentLink.
 */
@Injectable()
export class PartnerAgentSyncService {
  constructor(private readonly prisma: PrismaService) {}

  assertAuthorized(header: string | undefined): void {
    if (!isPartnerAgentSyncConfigured())
      throw new AppException(
        PartnerAgentErrorCode.NOT_CONFIGURED,
        'Partner agent sync is not enabled for this environment.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    if (!partnerAgentAuthorized(header, process.env.PARTNER_AGENT_SYNC_SECRET!))
      throw new AppException(
        PartnerAgentErrorCode.UNAUTHORIZED,
        'Authorization required.',
        HttpStatus.UNAUTHORIZED,
      );
  }

  private async actor(): Promise<Actor> {
    const code = process.env.PARTNER_AGENT_EMPLOYEE_CODE!.trim();
    const p = await this.prisma.employeeProfile.findFirst({
      where: { employeeCode: { equals: code, mode: 'insensitive' } },
      select: { id: true, userId: true },
    });
    if (!p)
      throw new AppException(
        PartnerAgentErrorCode.EMPLOYEE_MISSING,
        'PARTNER_AGENT_EMPLOYEE_CODE does not match an employee.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    return { employeeProfileId: p.id, userId: p.userId };
  }

  /** An employee by code, or by full name when exactly one employee has it. */
  private async employee(tx: Tx, who: string): Promise<string | null> {
    const key = who.trim();
    if (!key) return null;
    const byCode = await tx.employeeProfile.findFirst({
      where: { employeeCode: { equals: key, mode: 'insensitive' } },
      select: { id: true },
    });
    if (byCode) return byCode.id;
    const byName = await tx.employeeProfile.findMany({
      where: { fullName: { equals: key, mode: 'insensitive' } },
      select: { id: true },
      take: 2,
    });
    return byName.length === 1 ? byName[0].id : null;
  }

  private async notify(
    tx: Tx,
    actor: Actor,
    employeeProfileId: string,
    ...args: Parameters<typeof notifyCrm> extends [unknown, unknown, ...infer R]
      ? R
      : never
  ) {
    const emp = await tx.employeeProfile.findUnique({
      where: { id: employeeProfileId },
      select: { userId: true },
    });
    if (emp && emp.userId !== actor.userId)
      await notifyCrm(tx, emp.userId, ...args);
  }

  async sync(input: PartnerAgentSyncInput): Promise<PartnerAgentSyncResponse> {
    const actor = await this.actor();
    const results: PartnerAgentSyncResponse['results'] = [];
    for (const r of input.results) {
      results.push(await this.applyWithRetry(actor, r));
      crmReminderGate.arm(); // here, because a later result may fail
    }
    return {
      results,
      suppressions: await this.suppress(actor, input.suppressions),
    };
  }

  /** A parallel push of the same attempt loses the unique race once; the retry then sees it as known. */
  private async applyWithRetry(actor: Actor, r: PartnerAgentResult) {
    try {
      return await this.apply(actor, r);
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      )
        return this.apply(actor, r);
      throw e;
    }
  }

  private apply(actor: Actor, r: PartnerAgentResult) {
    return this.prisma.$transaction(async (tx) => {
      const { leadId, newLead } = await this.leadFor(tx, actor, r);
      const ref = `attempt:${r.attemptId}`;
      const link = await tx.partnerAgentLink.findUnique({ where: { ref } });
      if (link?.outcome === r.outcome)
        return {
          attemptId: r.attemptId,
          status: 'UNCHANGED' as PartnerAgentResultStatus,
          leadId,
          newLead,
        };
      const lead = await tx.employeeCrmLead.findUniqueOrThrow({
        where: { id: leadId },
      });
      const callOutcome = partnerAgentCallOutcome(r.outcome);
      const calledAt = new Date(r.calledAt);
      const notes = [
        'AI call (Rhea)',
        `campaign ${r.campaign}`,
        `answered by ${r.role}`,
        r.handoffReason ? `handoff: ${r.handoffReason.replace(/_/g, ' ')}` : '',
        r.outcome === 'review'
          ? 'no result saved: review the provider record'
          : '',
        r.outcome === 'opt_out' ? 'asked not to be called again' : '',
      ]
        .filter(Boolean)
        .join(' · ');
      const callData = {
        outcome: callOutcome,
        calledAt,
        durationSeconds:
          r.durationSeconds === null ? null : Math.round(r.durationSeconds),
        notes,
        nextCallbackAt: r.callbackAt ? new Date(r.callbackAt) : null,
      } as const;
      let callId = link?.callId ?? null;
      if (callId)
        await tx.crmCall.update({ where: { id: callId }, data: callData });
      else
        callId = (
          await tx.crmCall.create({
            data: {
              ...callData,
              leadId,
              employeeProfileId: lead.employeeProfileId,
              createdByUserId: actor.userId,
            },
          })
        ).id;

      // Lead status: opt-out always closes the lead (unless it is already in onboarding); otherwise the CRM's own rule.
      const inWorkflow = CRM_WORKFLOW_LEAD_STATUSES.includes(lead.status);
      const next: CrmLeadStatus | null =
        r.outcome === 'opt_out'
          ? inWorkflow
            ? null
            : 'LOST'
          : leadStatusAfterCall(lead.status, callOutcome);
      await tx.employeeCrmLead.update({
        where: { id: leadId },
        data: {
          ...(link ? {} : { contactAttempts: { increment: 1 } }),
          lastContactedAt: calledAt,
          ...(next ? { status: next } : {}),
          ...(r.outcome === 'opt_out' && next
            ? { lostReason: OPT_OUT_REASON }
            : {}),
          ...(r.callbackAt ? { nextFollowUpAt: new Date(r.callbackAt) } : {}),
          ...(r.outcome === 'booked' && r.demo
            ? { meetingAt: new Date(r.demo.startsAt) }
            : {}),
        },
      });
      await logLeadActivity(
        tx,
        leadId,
        actor.userId,
        'CALL_LOGGED',
        `AI call: ${r.outcome.replace(/[_-]/g, ' ')}${link ? ` (was ${link.outcome})` : ''}`,
        { callId, partnerAgentAttemptId: r.attemptId, outcome: callOutcome },
      );

      const ids = await this.reconcileFollowUps(tx, actor, r, lead, link);
      const data = { leadId, callId, outcome: r.outcome, ...ids };
      if (link) await tx.partnerAgentLink.update({ where: { ref }, data });
      else await tx.partnerAgentLink.create({ data: { ref, ...data } });
      return {
        attemptId: r.attemptId,
        status: (link ? 'UPDATED' : 'CREATED') as PartnerAgentResultStatus,
        leadId,
        newLead,
      };
    });
  }

  /** Makes the meeting / task / callback match the current outcome: creates what is missing, cancels what no longer applies. */
  private async reconcileFollowUps(
    tx: Tx,
    actor: Actor,
    r: PartnerAgentResult,
    lead: {
      id: string;
      shopName: string;
      employeeProfileId: string;
      phone: string | null;
      addressLine: string | null;
      ownerName: string | null;
      contactName: string | null;
    },
    link: {
      meetingId: string | null;
      taskId: string | null;
      followUpCallId: string | null;
    } | null,
  ) {
    let meetingId = link?.meetingId ?? null;
    let taskId = link?.taskId ?? null;
    let followUpCallId = link?.followUpCallId ?? null;

    if (meetingId && r.outcome !== 'booked') {
      await tx.crmMeeting.updateMany({
        where: {
          id: meetingId,
          status: { in: ['SCHEDULED', 'CONFIRMED', 'RESCHEDULED'] },
        },
        data: {
          status: 'CANCELLED',
          notes: `Cancelled: AI call result changed to ${r.outcome}`,
        },
      });
      meetingId = null;
    }
    if (!meetingId && r.outcome === 'booked' && r.demo) {
      const startsAt = new Date(r.demo.startsAt);
      const rep =
        (await this.employee(tx, r.demo.rep)) ?? lead.employeeProfileId;
      const m = await tx.crmMeeting.create({
        data: {
          leadId: lead.id,
          employeeProfileId: rep,
          contactName: lead.ownerName || lead.contactName,
          contactPhone: lead.phone,
          startsAt,
          endsAt: new Date(
            startsAt.getTime() + PARTNER_AGENT_DEMO_MINUTES * 60_000,
          ),
          mode: 'PHONE',
          location: lead.addressLine,
          purpose: `FastQue ${PARTNER_AGENT_DEMO_MINUTES}-minute demo (booked on the AI call)`,
          agenda:
            'Call the salon business number. Show adding a walk-in and an appointment together.',
          createdByUserId: actor.userId,
        },
      });
      meetingId = m.id;
      await logLeadActivity(
        tx,
        lead.id,
        actor.userId,
        'MEETING_SCHEDULED',
        `Phone demo on ${startsAt.toISOString()} (booked on the AI call)`,
        { meetingId },
      );
      await this.notify(
        tx,
        actor,
        rep,
        'crm.meeting_reminder',
        `Demo with ${lead.shopName}`,
        startsAt.toISOString(),
        `/employee/activity/meetings?meeting=${m.id}`,
        `meeting:${m.id}`,
      );
    }

    const wanted = partnerAgentTaskFor(r.outcome, r.handoffReason);
    if (taskId && !wanted) {
      await tx.crmTask.updateMany({
        where: {
          id: taskId,
          status: { in: ['NOT_STARTED', 'IN_PROGRESS', 'BLOCKED'] },
        },
        data: { status: 'CANCELLED' },
      });
      taskId = null;
    }
    if (!taskId && wanted) {
      const t = await tx.crmTask.create({
        data: {
          subject: `${wanted.subject}: ${lead.shopName}`.slice(0, 200),
          description: 'Created from a FastQue partner agent call.',
          type: wanted.type,
          priority: r.outcome === 'review' ? 'HIGH' : 'NORMAL',
          leadId: lead.id,
          assigneeEmployeeId: lead.employeeProfileId,
          createdByUserId: actor.userId,
        },
      });
      taskId = t.id;
      await logLeadActivity(
        tx,
        lead.id,
        actor.userId,
        'TASK_CREATED',
        `Task T-${String(t.number).padStart(5, '0')}: ${t.subject}`,
        { taskId },
      );
      await this.notify(
        tx,
        actor,
        lead.employeeProfileId,
        'crm.task_assigned',
        `New task: ${t.subject}`,
        null,
        `/employee/activity/tasks?task=${t.id}`,
        `task:${t.id}`,
      );
    }

    if (followUpCallId && r.outcome !== 'callback') {
      await tx.crmCall.deleteMany({
        where: { id: followUpCallId, outcome: null },
      });
      followUpCallId = null;
    }
    if (!followUpCallId && r.outcome === 'callback' && r.callbackAt) {
      const at = new Date(r.callbackAt);
      const c = await tx.crmCall.create({
        data: {
          leadId: lead.id,
          employeeProfileId: lead.employeeProfileId,
          scheduledAt: at,
          createdByUserId: actor.userId,
          notes: 'Callback the owner asked for on the AI call',
        },
      });
      followUpCallId = c.id;
      await logLeadActivity(
        tx,
        lead.id,
        actor.userId,
        'CALL_SCHEDULED',
        `Callback scheduled for ${at.toISOString()}`,
        { callId: c.id },
      );
      await this.notify(
        tx,
        actor,
        lead.employeeProfileId,
        'crm.call_due',
        `Call ${lead.shopName}`,
        at.toISOString(),
        '/employee/activity/calls',
        `call:${c.id}`,
      );
    }
    return { meetingId, taskId, followUpCallId };
  }

  /** The agent's salon → one CRM lead: a previously linked lead, else an existing lead with that number or name+city, else a new one. */
  private async leadFor(tx: Tx, actor: Actor, r: PartnerAgentResult) {
    const ref = `lead:${r.lead.key}`;
    const linked = await tx.partnerAgentLink.findUnique({
      where: { ref },
      select: { leadId: true },
    });
    if (linked) return { leadId: linked.leadId, newLead: false };
    const pk = last10(r.lead.phone);
    const existing = await tx.employeeCrmLead.findFirst({
      where: {
        OR: [
          { phone: { endsWith: pk } },
          { whatsappPhone: { endsWith: pk } },
          {
            shopName: { equals: r.lead.name, mode: 'insensitive' },
            city: { equals: r.lead.city, mode: 'insensitive' },
          },
        ],
      },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    let leadId = existing?.id;
    if (!leadId) {
      const owner =
        (await this.employee(tx, r.lead.rep)) ?? actor.employeeProfileId;
      const lead = await tx.employeeCrmLead.create({
        data: {
          employeeProfileId: owner,
          shopName: r.lead.name,
          phone: r.lead.phone,
          city: r.lead.city,
          locality: r.lead.area || null,
          addressLine: r.lead.address || null,
          source: 'OTHER',
          status: owner === actor.employeeProfileId ? 'NEW' : 'ASSIGNED',
          notes: [
            SOURCE_NOTE,
            r.lead.sources ? `Sources: ${r.lead.sources}` : '',
          ]
            .filter(Boolean)
            .join('\n'),
          assignedAt: new Date(),
          assignedByUserId: actor.userId,
          createdByUserId: actor.userId,
        },
      });
      leadId = lead.id;
      await logLeadActivity(
        tx,
        leadId,
        actor.userId,
        'CREATED',
        'Lead created by the FastQue partner agent',
      );
      if (owner !== actor.employeeProfileId)
        await this.notify(
          tx,
          actor,
          owner,
          'crm.lead_assigned',
          `New lead: ${r.lead.name}`,
          r.lead.city,
          `/employee/leads/${leadId}`,
          `lead:${leadId}`,
        );
    }
    await tx.partnerAgentLink.create({ data: { ref, leadId } });
    return { leadId, newLead: !existing };
  }

  /** Opt-outs: the platform do-not-contact list (when the consent ledger is configured) and every CRM lead with that number. */
  private async suppress(
    actor: Actor,
    phones: string[],
  ): Promise<PartnerAgentSyncResponse['suppressions']> {
    const unique = [...new Set(phones)];
    const ledger = isContactLedgerConfigured();
    let platformListed = 0;
    let leadsClosed = 0;
    for (const phone of unique) {
      await this.prisma.$transaction(async (tx) => {
        if (ledger) {
          const phoneHash = createHmac(
            'sha256',
            process.env.CONTACT_LEDGER_HASH_KEY as string,
          )
            .update(phone)
            .digest('hex');
          const known = await tx.contactSuppression.findUnique({
            where: { phoneHash },
            select: { phoneHash: true },
          });
          if (!known) {
            await tx.contactSuppression.create({
              data: {
                phoneHash,
                reason: 'OPT_OUT',
                createdByUserId: actor.userId,
              },
            });
            platformListed++;
          }
        }
        const pk = last10(phone);
        const leads = await tx.employeeCrmLead.findMany({
          where: {
            OR: [
              { phone: { endsWith: pk } },
              { whatsappPhone: { endsWith: pk } },
            ],
          },
          select: { id: true, status: true, lostReason: true },
        });
        for (const lead of leads) {
          const links = await tx.partnerAgentLink.findMany({
            where: { leadId: lead.id },
          });
          const meetings = links
            .map((l) => l.meetingId)
            .filter((x): x is string => !!x);
          const tasks = links
            .map((l) => l.taskId)
            .filter((x): x is string => !!x);
          const calls = links
            .map((l) => l.followUpCallId)
            .filter((x): x is string => !!x);
          await tx.crmMeeting.updateMany({
            where: {
              id: { in: meetings },
              status: { in: ['SCHEDULED', 'CONFIRMED', 'RESCHEDULED'] },
            },
            data: { status: 'CANCELLED', notes: OPT_OUT_REASON },
          });
          await tx.crmTask.updateMany({
            where: {
              id: { in: tasks },
              status: { in: ['NOT_STARTED', 'IN_PROGRESS', 'BLOCKED'] },
            },
            data: { status: 'CANCELLED' },
          });
          await tx.crmCall.deleteMany({
            where: { id: { in: calls }, outcome: null },
          });
          if (lead.lostReason === OPT_OUT_REASON) continue;
          if (CRM_WORKFLOW_LEAD_STATUSES.includes(lead.status)) continue;
          await tx.employeeCrmLead.update({
            where: { id: lead.id },
            data: {
              status: 'LOST',
              lostReason: OPT_OUT_REASON,
              nextFollowUpAt: null,
            },
          });
          await logLeadActivity(
            tx,
            lead.id,
            actor.userId,
            'STATUS_CHANGED',
            `Not interested: ${OPT_OUT_REASON}`,
          );
          leadsClosed++;
        }
      });
    }
    return {
      received: unique.length,
      platformListed,
      platformListConfigured: ledger,
      leadsClosed,
    };
  }
}
