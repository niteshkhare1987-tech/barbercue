import { act, createElement } from 'react';
import TestRenderer from 'react-test-renderer';
import { apiFetch } from '../api';
import { useAssistantEnabled } from '../use-assistant-enabled';

jest.mock('../api', () => ({ apiFetch: jest.fn() }));
const api = apiFetch as jest.Mock;

async function seen(): Promise<boolean> {
  let value = false;
  const Probe = () => { value = useAssistantEnabled(); return null; };
  let tree: ReturnType<typeof TestRenderer.create> | null = null;
  await act(async () => { tree = TestRenderer.create(createElement(Probe)); });
  await act(async () => tree?.unmount());
  return value;
}

describe('assistant menu lines', () => {
  it('stay hidden while the assistant is switched off on the server', async () => {
    api.mockResolvedValue({ enabled: false, writes: false });
    expect(await seen()).toBe(false);
  });
  it('stay hidden when the server cannot be reached', async () => {
    api.mockRejectedValue(new Error('offline'));
    expect(await seen()).toBe(false);
    api.mockImplementation(() => { throw new Error('offline'); });
    expect(await seen()).toBe(false);
  });
  it('come back when it is switched on again', async () => {
    api.mockResolvedValue({ enabled: true, writes: false });
    expect(await seen()).toBe(true);
  });
});
