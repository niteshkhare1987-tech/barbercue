# FastQue AI Hub

A small private service that runs FastQue's Mastra agents. It has one agent: `vi-ask`, which answers staff
questions in Visitor Intelligence. The backend decides who may ask, what may be read, what it may cost and what
is shown. The hub only talks to the AI model. See [docs/ai-platform](../../docs/ai-platform/README.md).

It has no database, no public address, no Studio, no schedules and no paid Mastra feature. It is outside the npm
workspaces, so its packages (zod 4, ES modules) cannot affect the apps.

```
npm ci
npm test
npm run build
npm start
```

| Variable | Needed | Meaning |
| --- | --- | --- |
| `PORT` | no | Default 4111 |
| `FASTQUE_BACKEND_URL` | yes | Private address of the backend, with `/api/v1` |
| `AI_PERMIT_PUBLIC_KEY` | yes | EC P-256 public key (PEM). Never the private key |
| `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY` | one | Only for the provider in use |
| `AI_HUB_LOCAL_BASE_URL`, `_TOKEN`, `_MODEL` | no | An OpenAI-compatible model on our own computer |

The hub refuses to start when it finds `DATABASE_URL`.

## Check a real model

`evals/` holds 154 questions (English, Hindi, Hinglish) and 102 attacks. Without `--execute` nothing is sent.

```
node evals/run.mjs --provider anthropic --model claude-haiku-5-5 --in 0.10 --out 0.50 --execute --budget 0.5 --save evals/results/haiku.json
```

## Change the agent

Change `prompt.ts` and raise `PROMPT_VERSION`, the version in `contracts/vi-ask.json` and in the backend's
`ai-registry.ts` together. The tests on both sides fail when they differ. Then run the evaluation again.
