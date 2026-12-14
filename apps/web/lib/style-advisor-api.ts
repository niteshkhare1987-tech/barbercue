// AI Style Advisor + AI Style Gallery (9 Dec): both ask Gemini (through FastQue) to draw looks on
// the customer's own photo. The Advisor picks 3 looks; the Gallery sends one gallery look id.
import {
  STYLE_ADVISOR_PATHS,
  type StyleAdvisorAllowanceDto,
  type StyleAdvisorResultDto,
} from "@barbercue/shared";
import { apiFetch, ApiError } from "./api";
import { saveLook, setLookForNextVisit } from "./style-looks";

const BASE = STYLE_ADVISOR_PATHS.styleAdvisor;
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

export function getAllowance(): Promise<StyleAdvisorAllowanceDto> {
  return apiFetch<StyleAdvisorAllowanceDto>(`${BASE}/${STYLE_ADVISOR_PATHS.allowance}`);
}

export function makeLooks(photo: File, styleId?: string, prompt?: string): Promise<StyleAdvisorResultDto> {
  const form = new FormData();
  form.append("image", photo);
  if (styleId) form.append("styleId", styleId);
  if (prompt) form.append("prompt", prompt);
  return apiFetch<StyleAdvisorResultDto>(`${BASE}/${STYLE_ADVISOR_PATHS.generate}`, { method: "POST", body: form });
}

/** Null when the photo is fine, else what to tell the customer. */
export function photoProblem(file: File): string | null {
  return PHOTO_TYPES.includes(file.type) && file.size <= PHOTO_MAX_BYTES ? null : "Please choose a JPEG, PNG or WebP photo under 5 MB.";
}

/** Saves a made look (a data: URL) to My Looks and marks it for the next booking / queue join. */
export async function keepLookForSalon(previewUrl: string, label: string): Promise<void> {
  const blob = await (await fetch(previewUrl)).blob();
  const look = await saveLook(blob, label);
  await setLookForNextVisit(look.id, true);
}

export function lookError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === "AI_PROVIDER_NOT_CONFIGURED") return "AI looks are switched off right now. Please try again later. Your photo was not stored.";
    return err.message;
  }
  return "Something went wrong. Please try again.";
}
