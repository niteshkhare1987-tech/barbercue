#!/usr/bin/env node
/**
 * Generates one landing-hero clip with Gemini Omni 1.2 Flash, using the Google Gen AI SDK's
 * Interactions API. It is a dry run by default: it prints the request and the cost estimate,
 * and calls nothing.
 *
 *   node scripts/landing-video/generate.mjs --shot 1                # dry run
 *   node scripts/landing-video/generate.mjs --shot 1 --execute      # paid call
 *
 * Options:
 *   --env-file <path>   .env to read GEMINI_API_KEY from when it is not in the environment
 *   --out <dir>         where the MP4 is written (default: docs/landing-video/raw, git-ignored)
 *   --budget <usd>      hard cap for the running estimated total (default 25)
 *
 * The key is never printed or written anywhere. Before every paid call, the estimate and the
 * new running total are added to docs/landing-video/SPEND.md. A call that would take the total
 * past the budget is refused.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "..", "..");
const docs = join(repo, "docs", "landing-video");
const ledgerPath = join(docs, "SPEND.md");

const TOKENS_PER_SECOND = { "360p": 1931, "720p": 5792, "1080p": 8688, "4k": 17376 };
const USD_PER_M_VIDEO_OUT = 12.0;
const USD_PER_M_INPUT = 1.5;
const THINKING_MARGIN = 1.1;

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const plan = JSON.parse(readFileSync(join(docs, "shots.json"), "utf8"));
const shotId = Number(opt("shot", "0"));
const shot = plan.shots.find((s) => s.id === shotId);
if (!shot) {
  console.error(`Unknown --shot. Pick one of: ${plan.shots.map((s) => s.id).join(", ")}`);
  process.exit(2);
}
const resolution = opt("resolution", plan.resolution);
const aspectRatio = opt("aspect", plan.aspect_ratio);
const seconds = Number(shot.duration.replace("s", ""));
const prompt = `${plan.style}\n\nShot: ${shot.prompt}`;
const budget = Number(opt("budget", "25"));

const promptTokensGuess = Math.ceil(prompt.length / 4);
const estimate =
  ((seconds * TOKENS_PER_SECOND[resolution] * USD_PER_M_VIDEO_OUT) / 1e6) * THINKING_MARGIN +
  (promptTokensGuess * USD_PER_M_INPUT) / 1e6;

function runningTotal() {
  // Sum the "Estimate" column of every ledger row that made a call.
  let total = 0;
  for (const line of readFileSync(ledgerPath, "utf8").split("\n")) {
    const cells = line.split("|").map((c) => c.trim());
    if (cells.length < 9 || !/^\d+$/.test(cells[1]) || /^(not sent|rejected)/.test(cells[8])) continue;
    total += Number(cells[5].replace("$", "")) || 0;
  }
  return total;
}

const before = runningTotal();
const after = before + estimate;
const request = {
  model: plan.model,
  input: prompt,
  response_format: {
    type: "video",
    duration: shot.duration,
    aspect_ratio: aspectRatio,
    resolution,
    // Google's docs say videos over 4 MB (above 720p) should be delivered by URI.
    delivery: opt("delivery", resolution === "360p" || resolution === "720p" ? "inline" : "uri"),
  },
  store: true,
};

console.log(`Shot ${shot.id} (${shot.name}): ${seconds}s ${resolution} ${aspectRatio}`);
console.log(`Estimated cost: $${estimate.toFixed(3)}  running total: $${before.toFixed(3)} -> $${after.toFixed(3)} of $${budget}`);
if (after > budget) {
  console.error("Refused: this call would take the estimated total past the approved budget.");
  process.exit(3);
}
if (!flag("execute")) {
  console.log("Dry run. The request body would be:");
  console.log(JSON.stringify({ ...request, input: `${request.input.slice(0, 120)}…` }, null, 2));
  console.log("Re-run with --execute to make the paid call.");
  process.exit(0);
}

function readKey() {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY.trim();
  const envFile = opt("env-file", join(repo, "apps", "backend", ".env"));
  if (!existsSync(envFile)) return "";
  const line = readFileSync(envFile, "utf8").split(/\r?\n/).find((l) => l.startsWith("GEMINI_API_KEY="));
  return line ? line.slice("GEMINI_API_KEY=".length).trim().replace(/^["']|["']$/g, "") : "";
}
const apiKey = readKey();
if (!apiKey) {
  console.error("GEMINI_API_KEY not found in the environment or --env-file.");
  process.exit(4);
}

// Load the SDK. GENAI_MODULE_DIR lets you use an install outside this checkout.
const require = createRequire(process.env.GENAI_MODULE_DIR ? join(process.env.GENAI_MODULE_DIR, "x.js") : import.meta.url);
const { GoogleGenAI } = await import(pathToFileURL(require.resolve("@google/genai")).href);
const ai = new GoogleGenAI({ apiKey });

// Write the estimate to the ledger before the call.
const rowNo = (readFileSync(ledgerPath, "utf8").match(/^\| \d+ \|/gm) || []).length + 1;
const stamp = new Date().toISOString().replace("T", " ").slice(0, 16);
const pendingRow = `| ${rowNo} | ${stamp} | ${shot.id} ${shot.name} | ${seconds}s ${resolution} ${aspectRatio} | $${estimate.toFixed(3)} | $${after.toFixed(3)} | pending | pending |`;
writeFileSync(ledgerPath, readFileSync(ledgerPath, "utf8").trimEnd() + "\n" + pendingRow + "\n");


let actualCell = "n/a";
let resultCell = "";
try {
  const started = Date.now();
  const interaction = await ai.interactions.create(request);
  const elapsed = Math.round((Date.now() - started) / 1000);
  const video =
    interaction.output_video ??
    (interaction.steps ?? []).flatMap((s) => s.content ?? []).find((c) => c?.type === "video");
  const usage = interaction.usage ?? interaction.total_usage;
  if (usage) {
    const out = usage.total_output_tokens ?? 0;
    const inp = usage.total_input_tokens ?? 0;
    const think = usage.total_thought_tokens ?? 0;
    // Thinking tokens are billed as output; priced at the higher video rate to stay conservative.
    actualCell = `$${(((out + think) * USD_PER_M_VIDEO_OUT + inp * USD_PER_M_INPUT) / 1e6).toFixed(3)} (${inp} in / ${out} video / ${think} thinking tok)`;
    console.log("Usage:", JSON.stringify(usage));
  }
  let bytes;
  if (video?.data) {
    bytes = Buffer.from(video.data, "base64");
  } else if (video?.uri) {
    // Poll the file until it is ACTIVE, then download it. The key goes in a header, never in the URL.
    const fileName = (video.uri.match(/files\/[^/:?]+/) || [])[0];
    for (let i = 0; fileName && i < 120; i++) {
      const f = await ai.files.get({ name: fileName });
      if (f.state === "ACTIVE") break;
      if (f.state === "FAILED") throw new Error("video file processing FAILED");
      await new Promise((r) => setTimeout(r, 5000));
    }
    const res = await fetch(video.uri, { headers: { "x-goog-api-key": apiKey }, redirect: "follow" });
    if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
    bytes = Buffer.from(await res.arrayBuffer());
  } else {
    throw new Error(`no video in response (status: ${interaction.status ?? "unknown"})`);
  }
  const outDir = resolve(opt("out", join(docs, "raw")));
  mkdirSync(outDir, { recursive: true });
  const file = join(outDir, `shot-${shot.id}-${shot.name}-${resolution}-${aspectRatio.replace(":", "x")}-r${rowNo}.mp4`);
  writeFileSync(file, bytes);
  resultCell = `ok, ${elapsed}s, ${file.split(/[\\/]/).pop()}`;
  console.log(`Saved ${file}`);
} catch (err) {
  const status = err?.status ?? err?.code;
  if (status === 429 || status === 400 || status === 403) actualCell = "$0.00";
  resultCell = `${status === 429 || status === 400 || status === 403 ? "rejected" : "failed"}: ${String(err?.message ?? err).replace(/\|/g, "/").slice(0, 120)}`;
  console.error(resultCell);
  process.exitCode = 1;
} finally {
  const ledger = readFileSync(ledgerPath, "utf8").replace(pendingRow, pendingRow.replace("| pending | pending |", `| ${actualCell} | ${resultCell} |`));
  writeFileSync(ledgerPath, ledger);
}
