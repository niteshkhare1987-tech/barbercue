# AI platform and AI Hub

Phases 1 and 2 of the Mastra adoption plan: a cost ledger with limits, switches and run permits in the backend, and
one trial agent in a private service, [services/ai-hub](../../services/ai-hub/README.md). **Everything is off by
default.** With the switches off, no AI call is made and Visitor Intelligence works as before.

## How a question is answered

1. The fixed rules read the question. If they understand it, their answer is shown and no AI is used.
2. Otherwise, only in `LIVE` mode, the backend checks switch, model and limits, reserves the highest possible cost
   and sends the question to the hub with a signed permit for this one run.
3. The agent asks the backend for a report. The backend checks the permit, the switch, the number of calls and **the
   person's rights, read again from the database**, and then runs the same report code as the screen.
4. The backend shows its own figures. The agent's sentence is shown only if every number in it is in the report.
   If anything fails, the person gets the answer they would have had without the hub.

| Mode | What happens |
| --- | --- |
| `OFF` | Nothing. The default |
| `SHADOW` | The person sees the normal answer. The agent answers too, and only whether both chose the same report is kept |
| `LIVE` | The agent answers only what the rules do not understand |

The hub has no database access and no tool that changes anything. Its permit is for one run, one agent and named tools.

## Switches and settings

Backend: `AI_PLATFORM_ENABLED`, `AI_HUB_ENABLED` (on only when exactly `true`), `AI_HUB_URL` (private addresses only),
`AI_PERMIT_PRIVATE_KEY`. Hub: see its README.

Make the key pair. The private key goes to the backend, the public key to the hub:

```
openssl ecparam -name prime256v1 -genkey -noout | openssl pkcs8 -topk8 -nocrypt -out permit-private.pem
openssl ec -in permit-private.pem -pubout -out permit-public.pem
```

There is no screen yet. A platform admin uses the API; each change is written to the audit log:

- `GET /api/v1/admin/ai-platform`: mode, model, limits, money used, recent failures
- `PATCH /api/v1/admin/ai-platform/agents/vi-ask` with `mode`, `model`, `dailyUsd` or `monthlyUsd`
- the same with agent `*` for all agents together. `{"mode":"OFF"}` stops everything, also a run in progress

Limits at the start: `vi-ask` US$0.50 a day and US$5 a month; all agents together US$1 a day and US$5 a month. The
ledger covers agents that run through this platform. **The older agents still count their own costs** (phase 4).

## Start

1. Deploy with everything off. The migration only adds four tables.
2. Start the hub as a private service without a public domain. Set the keys and then both switches.
3. Run the evaluation with the chosen model (hub README). Continue only if it passes.
4. `SHADOW` for a week, then `LIVE`.

Before step 4 with an outside provider, decide whether the privacy page needs a line: a question typed by staff is
sent to that provider. No name, id, phone number or email is added, but staff could type one.

## Go back

| Need | Do | Time |
| --- | --- | --- |
| Stop the agent | `PATCH` mode `OFF` | at once |
| Stop everything | `AI_HUB_ENABLED=false` and restart, or stop the hub service | one restart |
| Remove it | Switches off, revert the code, then [rollback.sql](rollback.sql) | tables of this module only |

## Limits to know

- Runs in progress are held in the backend's memory. With more than one backend process, a tool call could reach the
  wrong one; the run then falls back to the normal answer. Use one process, or move this to the database first.
- If a backend stops in the middle of a run, the highest possible cost stays counted. This is on purpose.
- `ai_runs` holds the staff member's id, times, results and cost. It never holds the question or the answer. Old rows
  are not deleted yet.
- Mastra makes one release or more a week. Versions are pinned; update on purpose and run the tests.

## Tests

`.github/workflows/ai-hub-certification.yml` runs all of them. The end-to-end test uses the real backend, the real hub
and a stand-in model, on the disposable database `ai_hub_ci`.
