import TestRenderer, { act } from "react-test-renderer";
import { Role, estimateVideoStudioCostUsd } from "@barbercue/shared";
import { canOpenAdminPath } from "../../../../lib/admin-route-access";
import { adminNavFor } from "../../shell/admin-nav";
import { AdminVideoStudio } from "../AdminVideoStudio";

jest.mock("../../../../lib/api", () => {
  class ApiError extends Error {}
  return { ApiError, apiFetch: jest.fn(), apiFetchBlob: jest.fn() };
});

const { apiFetch } = jest.requireMock("../../../../lib/api");

const textOf = (node) => (typeof node === "string" ? node : (node.children ?? []).map(textOf).join(""));
const config = (over = {}) => ({
  enabled: true,
  model: "gemini-omni-1.2-flash",
  dailyCapUsd: 5,
  monthlyCapUsd: 25,
  spentTodayByMeUsd: 0,
  spentThisMonthUsd: 0,
  ...over,
});
const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 5));
    await Promise.resolve();
  });

function mockApi(cfg, jobs = []) {
  apiFetch.mockImplementation((path, opts) => {
    if (path.endsWith("/config")) return Promise.resolve(cfg);
    if (opts?.method === "POST") {
      return Promise.resolve({
        id: "j1",
        status: "QUEUED",
        prompt: "x",
        situation: "HAIRCUT",
        aspectRatio: "16:9",
        durationSeconds: 6,
        resolution: "1080p",
        estimatedCostUsd: 0.7,
        actualCostUsd: null,
        errorMessage: null,
        hasVideo: false,
        publicUrl: null,
        createdAt: new Date().toISOString(),
        createdByName: null,
      });
    }
    return Promise.resolve(jobs);
  });
}

async function render() {
  let tree;
  await act(async () => {
    tree = TestRenderer.create(<AdminVideoStudio />);
  });
  await flush();
  return tree;
}

describe("AI Video Studio access", () => {
  it("only platform admins and co-founders can open it", () => {
    const path = "/dashboard/admin/video-studio";
    expect(canOpenAdminPath([Role.PLATFORM_ADMIN], path)).toBe(true);
    expect(canOpenAdminPath([Role.CO_FOUNDER], path)).toBe(true);
    for (const r of [Role.PLATFORM_VIEWER, Role.HR_ADMIN, Role.SALES_ADMIN, Role.SALON_OWNER, Role.CUSTOMER]) {
      expect(canOpenAdminPath([r], path)).toBe(false);
    }
    expect(adminNavFor([Role.PLATFORM_ADMIN]).some((i) => i.id === "video-studio")).toBe(true);
    expect(adminNavFor([Role.PLATFORM_VIEWER]).some((i) => i.id === "video-studio")).toBe(false);
  });
});

describe("AdminVideoStudio", () => {
  beforeEach(() => apiFetch.mockReset());

  it("explains how to switch it on when the backend has it off, and cannot submit", async () => {
    mockApi(config({ enabled: false }));
    const tree = await render();
    expect(textOf(tree.toJSON())).toContain("The studio is switched off.");
    expect(tree.root.findByProps({ type: "submit" }).props.disabled).toBe(true);
  });

  it("needs a prompt and an explicit cost confirmation, then sends the confirmed estimate", async () => {
    mockApi(config());
    const tree = await render();
    const submit = () => tree.root.findByProps({ type: "submit" });
    expect(textOf(tree.toJSON())).toContain(`US$${estimateVideoStudioCostUsd("1080p", 6).toFixed(2)}`);

    await act(async () =>
      tree.root.findByType("textarea").props.onChange({ target: { value: "A barber finishes a sharp skin fade." } }),
    );
    expect(submit().props.disabled).toBe(true);
    await act(async () => tree.root.findByProps({ type: "checkbox" }).props.onChange({ target: { checked: true } }));
    expect(submit().props.disabled).toBe(false);

    await act(async () => tree.root.findByType("form").props.onSubmit({ preventDefault() {} }));
    const post = apiFetch.mock.calls.find(([, o]) => o?.method === "POST");
    expect(post[0]).toBe("admin/video-studio/jobs");
    expect(JSON.parse(post[1].body)).toEqual({
      prompt: "A barber finishes a sharp skin fade.",
      situation: "HAIRCUT",
      aspectRatio: "16:9",
      durationSeconds: 6,
      resolution: "1080p",
      confirmedEstimateUsd: estimateVideoStudioCostUsd("1080p", 6),
    });
  });

  it("blocks a job that would go over the daily cap", async () => {
    mockApi(config({ dailyCapUsd: 1, spentTodayByMeUsd: 0.64 }));
    const tree = await render();
    expect(textOf(tree.toJSON())).toContain("over your daily cap");
  });

  it("shows actual cost and the failure reason on jobs", async () => {
    const base = {
      situation: "BEAUTY",
      aspectRatio: "9:16",
      durationSeconds: 8,
      resolution: "720p",
      estimatedCostUsd: 0.62,
      publicUrl: null,
      createdAt: new Date().toISOString(),
      createdByName: "a@x.test",
    };
    mockApi(config(), [
      { ...base, id: "a", status: "SUCCEEDED", prompt: "facial", actualCostUsd: 0.5, errorMessage: null, hasVideo: true },
      {
        ...base,
        id: "b",
        status: "FAILED",
        prompt: "spa",
        actualCostUsd: null,
        errorMessage: "Google rate limit or quota reached. Try again later.",
        hasVideo: false,
      },
    ]);
    const text = textOf((await render()).toJSON());
    expect(text).toContain("Cost US$0.50");
    expect(text).toContain("Google rate limit or quota reached.");
    expect(text).toContain("Preview video");
    expect(text).toContain("Publish (public link)");
  });
});
