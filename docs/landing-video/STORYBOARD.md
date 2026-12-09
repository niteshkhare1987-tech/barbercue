# FastQue landing hero film — storyboard (draft for approval)

**Model:** Gemini Omni 1.2 Flash (`gemini-omni-1.2-flash`, stable). Veo 3.1 isn't available on our Gemini API key: every Veo model id returns 404, and Google's docs say the Gemini API Veo 3.1 previews shut down on 2026-10-22.
**API:** Interactions API (`POST /v1beta/interactions`) through the Google Gen AI SDK (`@google/genai`).
**Output per clip:** 1080p (Google upscales it from 720p), 16:9, 24 fps, MP4. The clips come with audio, which we strip.
**Target:** a 20–24 s seamless loop, full-bleed behind the hero headline. The style is a premium food-delivery-style hero film. It uses only original FastQue footage, with no third-party footage, logos, text or layouts.

## Look and brand

- **Grade:** deep black and charcoal base. Accents come from FastQue's own palette:
  - magenta-pink `#f2295c`
  - coral `#f2542d`
  - orange `#ff7a3d`
  - gold `#a8791f` / `#f7ecd3`
  - violet/purple practical lights, as in the existing hero photos
- **Light:** warm tungsten pendants, glowing round mirrors, and magenta/violet accent light on shelves and walls. It matches `public/landing/hero/*.webp`, which we use as mood references.
- **Camera:** slow dolly and push-in moves, a shallow depth of field and anamorphic-style bokeh. No fast cuts inside a clip.
- **People:** fictional, AI-generated adults in premium Indian salons. No real people or celebrities, and no children.
- **On screen:** no text, logos, prices, numbers or claims. The page's HTML headline carries the message.
- **Safe area:** keep the main subject in the right two-thirds of the frame, because the headline sits on the left on desktop. For mobile, the main action also stays near the centre so a 9:16 crop works.

## Shots (6 s each, 4 shots = 24 s; trim to 22–23 s with crossfades)

| # | Shot | Prompt focus |
|---|------|--------------|
| 1 | **Precision cut (test clip)** | A premium Indian barbershop at night. A skilled barber does a scissor-over-comb cut on a smiling client in a black cape. A slow push-in from a medium to a close shot. Warm pendant light and magenta shelf glow. |
| 2 | **Blow-dry and style** | A stylist blow-dries and round-brushes a woman's long dark hair in front of a glowing round gold-rimmed mirror. Hair moves in slow motion. Orange/coral rim light. |
| 3 | **Beauty and care** | A calm facial or head massage in a dim spa room. Candle-warm gold light and soft violet background. A slow lateral dolly. |
| 4 | **The reveal (loop point)** | The client turns from the mirror, delighted with a fresh fade and styled beard. The barber smiles behind them. A slow pull-back to a wide shot of the whole lit salon, ending on a dark, calm frame that dissolves back into shot 1. |

## Deliverables (after the sample is approved)

- Desktop: 1920×1080 WebM (VP9) + MP4 (H.264), no audio, ~3–6 MB each
- Mobile: 9:16 centre crop at 720×1280 (or 608×1080), WebM + MP4, no audio, ~1.5–3 MB each
- Poster: a WebP still from shot 1, used as the LCP image and the `prefers-reduced-motion` fallback

**The landing page stays untouched until the user approves the sample clip.**

## Workflow

1. Dry run, which prints the estimate and makes no call: `node scripts/landing-video/generate.mjs --shot 1`
2. Paid call, run only after the estimate is approved: add `--execute`. Before calling, the script writes the estimate and running total to `SPEND.md`, and it refuses any call that would take the total past $25. It saves the MP4 to `docs/landing-video/raw/` (git-ignored) and records the actual token usage.
3. Review the test clip (shot 1). If it's approved, generate shots 2–4.
4. Use FFmpeg (needs install approval) to strip the audio, crossfade the shots into a 22–24 s loop, and encode WebM and MP4 for desktop and mobile, plus a poster.
5. After that, integrate the video into the landing hero, run the tests and Lighthouse, and check the page at desktop and phone widths in light and dark mode.
