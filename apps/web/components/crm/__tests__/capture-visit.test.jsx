import React, { act } from 'react';
import TestRenderer from 'react-test-renderer';
import { CaptureVisit, CaptureVisitLink } from '../CaptureVisit';
import { ApiError, apiFetch } from '../../../lib/api';

jest.mock('next/link', () => ({ __esModule: true, default: ({ children, ...p }) => <a {...p}>{children}</a> }));
jest.mock('../../../lib/api', () => ({ apiFetch: jest.fn(), ApiError: class ApiError extends Error {} }));

const textOf = (n) => (typeof n === 'string' ? n : (n?.children ?? []).map(textOf).join(''));
const button = (t, name) => t.root.findAll((n) => n.type === 'button' && textOf(n) === name)[0];
const alerts = (t) => t.root.findAll((n) => typeof n.type === 'string' && n.props.role === 'alert').map(textOf);
const me = (over = {}, accepted = true) => ({ enrolled: true, notice: { version: '1', points: ['Point one'], accepted, locationRetentionDays: 90 }, hours: { start: '10:00', end: '19:00', days: [1] }, withinHours: true, ...over });
const here = () => ({ timestamp: Date.now(), coords: { latitude: 12.9, longitude: 77.6, accuracy: 9 } });

let tree;
let stop;
let watch;
let camera;
const video = { videoWidth: 3200, videoHeight: 1800, play: async () => {}, srcObject: null };
const canvas = { getContext: () => ({ drawImage: jest.fn() }), toBlob: (done) => done(new Blob(['jpg'], { type: 'image/jpeg' })) };
const render = async (el) => {
  await act(async () => { tree = TestRenderer.create(el, { createNodeMock: (e) => (e.type === 'video' ? video : null) }); });
  return tree;
};
const click = (name) => act(async () => { await button(tree, name).props.onClick(); });

beforeAll(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  URL.createObjectURL = () => 'blob:x';
  URL.revokeObjectURL = () => {};
});
beforeEach(() => {
  apiFetch.mockReset();
  stop = jest.fn();
  camera = jest.fn(async () => ({ getTracks: () => [{ stop }] }));
  watch = jest.fn((ok) => { ok(here()); return 7; });
  global.document = { createElement: () => canvas };
  Object.defineProperty(global, 'navigator', { configurable: true, value: { mediaDevices: { getUserMedia: camera }, geolocation: { watchPosition: watch, clearWatch: jest.fn() } } });
});
afterEach(async () => {
  await act(async () => tree.unmount());
  delete global.document;
});

it('touches neither camera nor location before the employee is switched on and agrees', async () => {
  apiFetch.mockResolvedValueOnce(me({ enrolled: false }));
  await render(<CaptureVisit />);
  expect(textOf(tree.root)).toContain('not switched on for you');
  await act(async () => tree.unmount());

  apiFetch.mockResolvedValueOnce(me({}, false)).mockResolvedValueOnce(me());
  await render(<CaptureVisit />);
  expect(textOf(tree.root)).toContain('Point one');
  expect(camera).not.toHaveBeenCalled();
  expect(watch).not.toHaveBeenCalled();
  await click('I understand and agree');
  expect(apiFetch.mock.calls.at(-1)[0]).toBe('field-tracking/notice');
  expect(camera).toHaveBeenCalledTimes(1);
});

it('offers no file picker, and sends the same capture again after a failure', async () => {
  apiFetch.mockResolvedValueOnce(me());
  await render(<CaptureVisit />);
  await act(async () => tree.root.findByType('video').props.onLoadedData());
  expect(tree.root.findAllByType('input')).toHaveLength(0);
  await click('Take photo');
  expect([canvas.width, canvas.height]).toEqual([1600, 900]);
  expect(stop).toHaveBeenCalled(); // the camera is off while the photo is reviewed

  apiFetch.mockRejectedValueOnce(new Error('offline'));
  await click('Submit visit');
  expect(alerts(tree)).toEqual([expect.stringContaining('was not sent')]);
  apiFetch.mockResolvedValueOnce({ shopName: 'Glow Studio', matched: 'SALON', distanceMeters: 11.4 });
  await click('Submit visit');
  const [first, second] = apiFetch.mock.calls.slice(-2).map(([p, o]) => { expect(p).toBe('field-tracking/visits'); return o.body; });
  expect(second.get('captureId')).toMatch(/^[0-9a-f-]{36}$/);
  for (const k of ['captureId', 'capturedAt', 'lat', 'lng', 'accuracy']) expect(second.get(k)).toBe(first.get(k));
  expect(second.get('photo').type).toBe('image/jpeg');
  expect(textOf(tree.root)).toContain('Glow Studio, 11 m away');
});

it('explains a blocked camera and a blocked location, one message at a time', async () => {
  camera.mockRejectedValueOnce(Object.assign(new Error(), { name: 'NotAllowedError' }));
  watch.mockImplementation((_ok, bad) => { bad({ code: 1 }); return 7; });
  apiFetch.mockResolvedValueOnce(me());
  await render(<CaptureVisit />);
  expect(alerts(tree)).toEqual([expect.stringContaining('camera is blocked')]);
  expect(button(tree, 'Take photo').props.disabled).toBe(true);
  await click('Try again');
  expect(alerts(tree)).toEqual([expect.stringContaining('Location is blocked')]);
});

it('shows one steady message when the page cannot load', async () => {
  apiFetch.mockRejectedValueOnce(new ApiError('Not available'));
  await render(<CaptureVisit />);
  expect(alerts(tree)).toEqual(['Not available']);
  expect(textOf(tree.root)).not.toContain('Loading');
});

it('shows the home page button only when the flag is on and the employee is switched on', async () => {
  await render(<CaptureVisitLink />);
  expect(tree.toJSON()).toBeNull();
  expect(apiFetch).not.toHaveBeenCalled();
  await act(async () => tree.unmount());
  process.env.NEXT_PUBLIC_FIELD_TRACKING_ENABLED = 'true';
  try {
    apiFetch.mockResolvedValueOnce(me());
    await render(<CaptureVisitLink />);
    expect(tree.root.findByType('a').props.href).toBe('/employee/capture-visit');
  } finally {
    delete process.env.NEXT_PUBLIC_FIELD_TRACKING_ENABLED;
  }
});
