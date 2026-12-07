import { z } from "zod";

// FastQue partner agent (tools/partner-agent) → Employee CRM. The agent is a separate Python worker that calls salon
// owners who asked for a call (Bolna voice agent "Rhea"). After each call it pushes the result here, so booked demos,
// callbacks and handoffs land in the CRM as meetings, scheduled calls and tasks without anyone re-typing them.
//
//   POST crm/partner-agent/results   machine route: Authorization: Bearer <PARTNER_AGENT_SYNC_SECRET>
//
// Off unless PARTNER_AGENT_SYNC_ENABLED=true AND the secret (≥ 32 chars) AND PARTNER_AGENT_EMPLOYEE_CODE are set.
// Re-sending a result never duplicates anything: every agent lead and call attempt is linked to its CRM rows once.

export const PARTNER_AGENT_PATHS = { root: "crm/partner-agent", results: "results" } as const;
export const PARTNER_AGENT_MAX_RESULTS = 100;
export const PARTNER_AGENT_MAX_SUPPRESSIONS = 500;
export const PARTNER_AGENT_DEMO_MINUTES = 10;

export const PartnerAgentErrorCode = {
  NOT_CONFIGURED: "PARTNER_AGENT_SYNC_NOT_CONFIGURED",
  UNAUTHORIZED: "PARTNER_AGENT_SYNC_UNAUTHORIZED",
  EMPLOYEE_MISSING: "PARTNER_AGENT_EMPLOYEE_MISSING",
} as const;

/** Business outcomes the agent records (see tools/partner-agent/fastque/campaign.py and provider.py). */
export const PARTNER_AGENT_OUTCOMES = [
  "booked",
  "callback",
  "handoff",
  "declined",
  "wrong_number",
  "opt_out",
  "review",
  "no-answer",
  "busy",
  "voicemail",
  "failed",
  "call-failed",
  "error",
  "canceled",
  "cancelled",
  "stopped",
  "balance-low",
] as const;
export type PartnerAgentOutcome = (typeof PARTNER_AGENT_OUTCOMES)[number];

export const PARTNER_AGENT_HANDOFF_REASONS = [
  "pricing",
  "human_requested",
  "owner_unavailable",
  "no_slot",
  "activation_help",
  "other",
] as const;

const iso = z.string().datetime({ offset: true });
const e164 = z.string().regex(/^\+91[6-9][0-9]{9}$/, "Indian mobile in +91 format");
const text = (max: number) => z.string().trim().max(max);

export const partnerAgentResultSchema = z
  .object({
    /** The agent's attempt id (UUID). One CRM call per attempt. */
    attemptId: z.string().uuid(),
    lead: z
      .object({
        /** Stable agent-side identity of the salon branch (hex digest). */
        key: z.string().regex(/^[0-9a-f]{16,64}$/),
        name: text(200).min(1),
        city: text(80).min(1),
        area: text(120).default(""),
        address: text(300).default(""),
        phone: e164,
        /** Employee code or exact full name of the assigned rep, if the source had one. */
        rep: text(120).default(""),
        sources: text(500).default(""),
      })
      .strict(),
    campaign: text(80).min(1),
    outcome: z.enum(PARTNER_AGENT_OUTCOMES),
    role: z.enum(["owner", "manager", "staff", "unknown"]).default("unknown"),
    calledAt: iso,
    durationSeconds: z.number().min(0).max(86_400).nullable().default(null),
    /** booked only: the demo the owner accepted on the call. */
    demo: z.object({ startsAt: iso, rep: text(120).min(1) }).strict().nullable().default(null),
    /** callback only: the time the owner asked to be called back. */
    callbackAt: iso.nullable().default(null),
    /** handoff only. */
    handoffReason: z.enum(PARTNER_AGENT_HANDOFF_REASONS).nullable().default(null),
  })
  .strict()
  .superRefine((r, ctx) => {
    if (r.outcome === "booked" && !r.demo)
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["demo"], message: "A booked result needs the demo." });
    if (r.outcome === "callback" && !r.callbackAt)
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["callbackAt"], message: "A callback needs its time." });
  });
export type PartnerAgentResult = z.infer<typeof partnerAgentResultSchema>;

export const partnerAgentSyncSchema = z
  .object({
    results: z.array(partnerAgentResultSchema).max(PARTNER_AGENT_MAX_RESULTS).default([]),
    /** Numbers that asked not to be called (on a call or to an operator). Honoured platform-wide. */
    suppressions: z.array(e164).max(PARTNER_AGENT_MAX_SUPPRESSIONS).default([]),
  })
  .strict();
export type PartnerAgentSyncInput = z.infer<typeof partnerAgentSyncSchema>;

export type PartnerAgentResultStatus = "CREATED" | "UPDATED" | "UNCHANGED";
export interface PartnerAgentSyncResponse {
  results: Array<{ attemptId: string; status: PartnerAgentResultStatus; leadId: string; newLead: boolean }>;
  suppressions: {
    received: number;
    /** Added to the platform do-not-contact list (0 when the consent ledger is not configured). */
    platformListed: number;
    platformListConfigured: boolean;
    /** CRM leads with that number marked "Not interested" and their open agent tasks/meetings cancelled. */
    leadsClosed: number;
  };
}

/** How an agent outcome is logged as a CRM call. */
export function partnerAgentCallOutcome(
  outcome: PartnerAgentOutcome,
): "MEETING_SCHEDULED" | "CALLBACK_REQUESTED" | "CONNECTED" | "NOT_INTERESTED" | "INVALID_NUMBER" | "NO_ANSWER" | "BUSY" | "OTHER" {
  switch (outcome) {
    case "booked":
      return "MEETING_SCHEDULED";
    case "callback":
      return "CALLBACK_REQUESTED";
    case "handoff":
    case "review":
      return "CONNECTED";
    case "declined":
    case "opt_out":
      return "NOT_INTERESTED";
    case "wrong_number":
      return "INVALID_NUMBER";
    case "no-answer":
    case "voicemail":
      return "NO_ANSWER";
    case "busy":
      return "BUSY";
    default:
      return "OTHER";
  }
}

/** The CRM task a handoff (or an unresolved connected call) creates for the rep. */
export function partnerAgentTaskFor(
  outcome: PartnerAgentOutcome,
  reason: (typeof PARTNER_AGENT_HANDOFF_REASONS)[number] | null,
): { type: "PRICING_FOLLOW_UP" | "CALL_OWNER" | "SCHEDULE_MEETING" | "OTHER"; subject: string } | null {
  if (outcome === "review")
    return { type: "OTHER", subject: "Review AI call: no result was saved (check the provider record)" };
  if (outcome !== "handoff") return null;
  switch (reason) {
    case "pricing":
      return { type: "PRICING_FOLLOW_UP", subject: "Owner asked about pricing on the AI call" };
    case "owner_unavailable":
      return { type: "CALL_OWNER", subject: "Owner was not available on the AI call" };
    case "no_slot":
      return { type: "SCHEDULE_MEETING", subject: "No demo slot suited the owner: arrange a time" };
    case "human_requested":
      return { type: "CALL_OWNER", subject: "Owner asked to speak with a person" };
    case "activation_help":
      return { type: "OTHER", subject: "Owner asked for activation help" };
    default:
      return { type: "OTHER", subject: "Follow up the AI call" };
  }
}
