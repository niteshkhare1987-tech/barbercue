// A failed request shows ONE steady message: no shimmering placeholder under it, and no blanking of good figures.
import React, { act } from "react";
import TestRenderer from "react-test-renderer";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let mockCalls = [];
jest.mock("../../../../lib/api", () => {
  class ApiError extends Error {}
  return {
    ApiError,
    getAccessToken: () => null,
    apiFetch: (path) => new Promise((resolve, reject) => { mockCalls.push({ path, resolve, reject: () => reject(new ApiError("Something went wrong.")) }); }),
  };
});
import { useVi } from "../vi-api";
import { LoadError, Loading } from "../parts";

function Probe({ path, k = "k" }) {
  const res = useVi(path, k);
  return <div><LoadError res={res} />{!res.data ? <Loading res={res} height={300} /> : <p>{`value ${res.data.v}`}</p>}</div>;
}

const tick = () => act(async () => { jest.advanceTimersByTime(1); await Promise.resolve(); });
const settle = (fn) => act(async () => { fn(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
const seen = (tree) => {
  const text = JSON.stringify(tree.toJSON());
  return { loading: text.includes("aria-busy"), alert: text.includes('"role":"alert"'), text };
};

let tree;
const mount = async (el) => { await act(async () => { tree = TestRenderer.create(el); }); await tick(); };
const update = async (el) => { await act(async () => { tree.update(el); }); await tick(); };

beforeEach(() => { mockCalls = []; jest.useFakeTimers(); globalThis.window = globalThis; });
afterEach(async () => { await act(async () => tree.unmount()); jest.useRealTimers(); delete globalThis.window; });

describe("Visitor Intelligence loading states", () => {
  it("shows the placeholder while loading, then only the message when the request fails", async () => {
    await mount(<Probe path="a" />);
    expect(seen(tree)).toMatchObject({ loading: true, alert: false });
    await settle(() => mockCalls[0].reject());
    expect(seen(tree)).toMatchObject({ loading: false, alert: true });
  });

  it("does not bring the placeholder back while retrying, and recovers", async () => {
    await mount(<Probe path="a" />);
    await settle(() => mockCalls[0].reject());
    await act(async () => { tree.root.findByType("button").props.onClick(); });
    await tick();
    expect(mockCalls).toHaveLength(2);
    expect(seen(tree)).toMatchObject({ loading: false, alert: true });
    await settle(() => mockCalls[1].resolve({ v: 7 }));
    expect(seen(tree)).toMatchObject({ loading: false, alert: false });
    expect(seen(tree).text).toContain("value 7");
  });

  it("keeps the figures on screen when a background refresh fails", async () => {
    await mount(<Probe path="a" />);
    await settle(() => mockCalls[0].resolve({ v: 1 }));
    await update(<Probe path="a" k="k2" />);
    await settle(() => mockCalls[1].reject());
    expect(seen(tree).text).toContain("value 1");
    expect(seen(tree).text).toContain("Showing the last loaded figures");
  });

  it("never shows old figures under a new filter that failed", async () => {
    await mount(<Probe path="a" />);
    await settle(() => mockCalls[0].resolve({ v: 1 }));
    await update(<Probe path="b" />);
    await settle(() => mockCalls[1].reject());
    expect(seen(tree).text).not.toContain("value 1");
    expect(seen(tree)).toMatchObject({ loading: false, alert: true });
  });

  it("ignores a slow answer to an earlier filter", async () => {
    await mount(<Probe path="a" />);
    await update(<Probe path="b" />);
    await settle(() => mockCalls[1].resolve({ v: 2 }));
    await settle(() => mockCalls[0].resolve({ v: 1 }));
    expect(seen(tree).text).toContain("value 2");
  });

  it("frequent live refreshes do not starve a slow response", async () => {
    await mount(<Probe path="a" />);
    await update(<Probe path="a" k="k2" />);
    await update(<Probe path="a" k="k3" />);
    await settle(() => mockCalls[0].resolve({ v: 1 }));
    expect(seen(tree).text).toContain("value 1");
  });
});
