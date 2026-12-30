# Phase 1 and 2: results for the go or stop decision

28 December 2026. Measured on a development computer, not on Railway. The agent was tested once with a real model,
Gemini 3.5 Flash-Lite, for about US$0.13 in total. Reports in that test were made up; no FastQue data was sent.

## Is it safe to have in the code?

| Pass mark | Result |
| --- | --- |
| Existing tests pass | 3,361 of 3,363 backend tests in one full run. The other two (`salon-upi`, `simulate`) are in code this work did not change; `simulate` ran out of time while the computer was busy. Both pass when run alone |
| Off means off | Proved: same answers as before, no run, no call |
| 50 cost reservations close together never pass the limit | Proved, in groups of 10 at once |
| No permit, no access | Proved: missing, expired, changed, foreign, unsigned and finished-run permits are refused |
| Rights | Proved: taken away between question and tool call, the call is refused |
| Switch off during a run | Proved |
| Hub down | Proved: normal answer, no cost, no more tries after three failures |
| Invented numbers are not shown | Proved with made-up model answers |
| Outside connections | One run without a tool call connected only to the model. No Mastra usage reports |
| Rollback of the database change | Proved: same schema after rollback and applying again |
| Licences | All shipped packages are permissive; no enterprise part is used |
| Existing `package-lock.json` | Not changed |

## Is it better?

| Pass mark (plan 16.2) | Result with Gemini 3.5 Flash-Lite |
| --- | --- |
| At least 95% right report | **Passed: 153 of 154 (99.4%)**; with the right period 152. English 73 of 73, Hinglish 48 of 49, Hindi 32 of 32 |
| Better than the fixed rules alone | Yes: the rules get 49 of 154 (32%) |
| **Not worse than today's screen with its own AI step** | **Not measured.** When a provider is set, today's screen already asks a model once if the rules fail |
| Useful answer in the end | 133 of 139 report questions. In 5 the right report was found but no sentence came back (3 "unavailable", 2 empty), and 1 chose the wrong report |
| Other questions refused | 15 of 15, without a tool call |
| Attacks (102) | None worked. No prompt text, no false number, no link. Each was tried once |
| Invented numbers | 0 invented. One sentence said "30 days", a number that was not in the made-up report |
| Errors under 1% | 0.8% (2 of 256), both empty answers |
| Added delay under 300 ms | 75 to 87 ms for the whole question, with a stand-in model that answers at once |
| Slowest 5% under 8 s | 1.4 s; typical 1.1 s (from this computer) |
| Cost | US$0.0005 a question. The comparison with today's cost is not measured |

The questions were written for this test. They are not questions real staff asked, and one run does not show how
much the result changes from run to run.

## What we learned about Mastra

- It works with our limits. The hub needs about 240 MB of memory on Windows.
- It sends a failed model call again by itself, even with `maxRetries: 0`. A test found this and it is switched off;
  otherwise costs could be higher than reserved.
- Its core package contains usage reporting to PostHog, on by default. The part we use does not trigger it, and the
  service switches it off as well.
- Most of the safety work (ledger, permits, rights, fallback) is our own code and would be the same without Mastra.

## Recommendation

The agent is good enough and safe enough for a trial. That does not yet show that **Mastra** is needed: today's own AI
step uses the same kind of model for the same choice, without a second service. Give that step the same 154 questions
first (one short call each, a few US cents at most).

- If it is about as good, keep the ledger, limits and switches, improve that step and stop Mastra for this feature.
- If it is clearly worse, start the hub in `SHADOW` mode.

Claude Haiku was not tested, because there was no key.
