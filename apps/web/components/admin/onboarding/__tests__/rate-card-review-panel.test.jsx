import React, { act } from "react";
import TestRenderer from "react-test-renderer";
import { RateCardReviewPanel, editPayload } from "../RateCardReviewPanel";
import { apiFetch } from "../../../../lib/api";

jest.mock("../../../ui/Button", () => ({ Button: ({ children, ...props }) => <button {...props}>{children}</button> }));
jest.mock("../../../../lib/api", () => {
  class MockApiError extends Error {
    constructor(status, body) {
      super(body?.error?.message ?? "Request failed");
      this.status = status;
    }
  }
  return { apiFetch: jest.fn(), ApiError: MockApiError };
});

const BASE = "admin/onboarding-applications/app-1";

const item = (over) => ({
  id: "i1",
  serviceName: "Haircut",
  variant: null,
  category: "Hair",
  gender: "MEN",
  priceKind: "FIXED",
  priceMin: "200.00",
  priceMax: null,
  priceText: "₹200",
  durationMinutes: 30,
  durationSource: "LISTED",
  durationText: "30 min",
  durationBasis: null,
  needsReview: false,
  reviewReasons: [],
  status: "PENDING",
  publishable: true,
  publishedServiceId: null,
  publishedAt: null,
  ...over,
});

const imp = (over) => ({
  id: "imp-1",
  mediaId: "m1",
  mediaFilename: "menu.jpg",
  status: "SUCCEEDED",
  statusMessage: null,
  attempts: 1,
  model: "gemini-3.6-flash",
  modelVersion: "gemini-3.6-flash-001",
  inputTokens: 1200,
  outputTokens: 400,
  estimatedCostUsd: null,
  skippedCount: 1,
  skippedNames: ["Cold Coffee"],
  queuedAt: "2026-12-09T10:00:00.000Z",
  finishedAt: "2026-12-09T10:00:10.000Z",
  retryable: false,
  items: [
    item({}),
    item({ id: "i2", serviceName: "Hair Spa", variant: "Long", priceKind: "RANGE", priceMin: "800.00", priceMax: "1200.00", priceText: "800-1200", durationMinutes: 55, durationSource: "ESTIMATED", durationBasis: "Hair Spa (FastQue default)" }),
    item({ id: "i3", serviceName: "Bridal Makeup", priceKind: "UNCLEAR", priceMin: null, priceText: "On consultation", durationMinutes: null, durationSource: "MISSING", needsReview: true, reviewReasons: ["Printed price has no amount."], publishable: false }),
  ],
  ...over,
});

const overview = (over = {}) => ({ enabled: true, canEdit: true, salonId: null, imports: [imp({})], ...over });

const text = (tree) => JSON.stringify(tree.toJSON());
const byTestId = (tree, id) => tree.root.findAll((n) => n.props["data-testid"] === id && typeof n.type === "string");
const buttons = (tree, label) =>
  tree.root.findAll((n) => n.type === "button" && JSON.stringify(n.props.children).includes(label));

async function render(data) {
  apiFetch.mockResolvedValueOnce(data);
  let tree;
  await act(async () => {
    tree = TestRenderer.create(<RateCardReviewPanel base={BASE} />);
  });
  // The first load is deferred one tick.
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  return tree;
}

beforeEach(() => apiFetch.mockReset());

it("shows ranges, unclear prices and Estimated durations for review", async () => {
  const tree = await render(overview());
  expect(apiFetch).toHaveBeenCalledWith(`${BASE}/rate-cards`);
  const prices = byTestId(tree, "price").map((n) => n.children.join(""));
  expect(prices).toEqual(["₹200", "₹800 – ₹1,200", "Needs review"]);
  const sources = byTestId(tree, "duration-source").map((n) => n.children.join(""));
  expect(sources[0]).toBe("Listed");
  expect(sources[1]).toBe("Estimated (Hair Spa (FastQue default))");
  expect(sources[2]).toBe("Missing");
  expect(byTestId(tree, "needs-review")).toHaveLength(1);
  expect(text(tree)).toContain("Cold Coffee");
  // Unclear price cannot be accepted until edited.
  const accept = buttons(tree, "Accept");
  expect(accept.map((b) => b.props.disabled)).toEqual([false, false, true]);
});

it("accepting sends a PATCH for that item only", async () => {
  const tree = await render(overview());
  apiFetch.mockResolvedValueOnce(item({ status: "ACCEPTED" }));
  await act(async () => buttons(tree, "Accept")[0].props.onClick());
  expect(apiFetch).toHaveBeenLastCalledWith(`${BASE}/rate-cards/items/i1`, { method: "PATCH", body: JSON.stringify({ status: "ACCEPTED" }) });
  expect(text(tree)).toContain("Accepted");
});

it("read-only viewers see drafts without any actions", async () => {
  const tree = await render(overview({ canEdit: false }));
  expect(buttons(tree, "Accept")).toHaveLength(0);
  expect(buttons(tree, "Edit")).toHaveLength(0);
  expect(buttons(tree, "Publish")).toHaveLength(0);
});

it("publishing waits for the salon (approval) and for accepted drafts", async () => {
  let tree = await render(overview({ imports: [imp({ items: [item({ status: "ACCEPTED" })] })] }));
  expect(buttons(tree, "Publish 1 accepted")[0].props.disabled).toBe(true);
  expect(byTestId(tree, "publish-needs-salon")).toHaveLength(1);

  tree = await render(overview({ salonId: "salon-1", imports: [imp({ items: [item({ status: "ACCEPTED" })] })] }));
  const publish = buttons(tree, "Publish 1 accepted")[0];
  expect(publish.props.disabled).toBe(false);
  apiFetch.mockResolvedValueOnce({ published: 1, skippedExisting: [], overview: overview({ salonId: "salon-1", imports: [imp({ items: [item({ status: "PUBLISHED" })] })] }) });
  await act(async () => publish.props.onClick());
  expect(apiFetch).toHaveBeenLastCalledWith(`${BASE}/rate-cards/publish`, { method: "POST", body: "{}" });
  expect(text(tree)).toContain("Published 1 service to the salon.");
});

it("shows a clear status for failed, rejected and switched-off reads, with Read again", async () => {
  const tree = await render(
    overview({
      enabled: false,
      imports: [
        imp({ id: "f", status: "FAILED", statusMessage: "Google had a temporary error.", retryable: true, items: [], skippedCount: 0 }),
        imp({ id: "r", status: "REJECTED", statusMessage: "This is a restaurant menu.", retryable: true, items: [], skippedCount: 0 }),
      ],
    }),
  );
  const statuses = byTestId(tree, "rate-card-status").map((n) => n.children.join(""));
  expect(statuses).toEqual(["Could not be read", "Not a salon or spa rate card"]);
  expect(text(tree)).toContain("This is a restaurant menu.");
  expect(byTestId(tree, "rate-card-disabled")).toHaveLength(1);
  apiFetch.mockResolvedValueOnce(overview({ imports: [imp({ id: "f", status: "QUEUED", items: [] })] }));
  await act(async () => buttons(tree, "Read again")[0].props.onClick());
  expect(apiFetch).toHaveBeenLastCalledWith(`${BASE}/rate-cards/f/retry`, { method: "POST", body: "{}" });
});

it("polls while a rate card is still being read", async () => {
  jest.useFakeTimers();
  try {
    apiFetch.mockResolvedValueOnce(overview({ imports: [imp({ status: "RUNNING", items: [] })] }));
    await act(async () => {
      TestRenderer.create(<RateCardReviewPanel base={BASE} />);
    });
    await act(async () => {
      jest.advanceTimersByTime(0);
    });
    expect(apiFetch).toHaveBeenCalledTimes(1);
    apiFetch.mockResolvedValue(overview());
    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    expect(apiFetch).toHaveBeenCalledTimes(2);
  } finally {
    jest.useRealTimers();
  }
});

it("editPayload enforces the price kind and never invents a price", () => {
  const base = { serviceName: "Bridal Makeup", variant: "", priceKind: "UNCLEAR", priceMin: "", priceMax: "", durationMinutes: "" };
  expect(editPayload(base).body).toEqual({ serviceName: "Bridal Makeup", variant: null, priceKind: "UNCLEAR", priceMin: null, priceMax: null, durationMinutes: null });
  expect(editPayload({ ...base, priceKind: "FIXED" }).problem).toMatch(/Enter the price/);
  expect(editPayload({ ...base, priceKind: "RANGE", priceMin: "900", priceMax: "500" }).problem).toMatch(/highest/);
  expect(editPayload({ ...base, priceKind: "STARTING_AT", priceMin: "15000", durationMinutes: "180" }).body).toMatchObject({ priceKind: "STARTING_AT", priceMin: 15000, priceMax: null, durationMinutes: 180 });
  expect(editPayload({ ...base, priceKind: "FIXED", priceMin: "100", durationMinutes: "3" }).problem).toMatch(/Duration/);
});
