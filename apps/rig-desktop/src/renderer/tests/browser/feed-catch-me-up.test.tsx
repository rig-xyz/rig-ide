import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The empty Feed after Not now: Rig has never read for them, so it offers
 * Catch me up, which starts the catch-up; once Rig has read, it's the plain
 * empty line, which without Rig Alpha says where to let Rig read on its own.
 */

const orch = vi.hoisted(() => ({
  since: vi.fn(),
  catchUpNow: vi.fn(),
}));
const settings = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@renderer/lib/ipc', () => ({ rpc: { rig: { orch, settings } }, events: { on: () => () => {} } }));

import { FeedEmpty } from '@renderer/features/home-feed/catch-me-up';

beforeAll(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  orch.since.mockReset();
  orch.catchUpNow.mockReset();
  settings.get.mockResolvedValue({ alphaEnabled: false });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const mount = async (onOpenAdvanced?: () => void) => {
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <FeedEmpty live onOpenAdvanced={onOpenAdvanced} />
      </QueryClientProvider>
    )
  );
};
const q = (sel: string) => host.querySelector<HTMLElement>(sel);

describe('the empty Feed', () => {
  it('offers Catch me up to someone Rig never read for, and starts it', async () => {
    orch.since.mockResolvedValue({ success: true, data: { since: null } });
    orch.catchUpNow.mockResolvedValue({ success: true, data: { outcome: 'started' } });
    await mount();
    await vi.waitFor(() => expect(q('[data-testid="feed-catch-me-up"]')).not.toBeNull());
    const button = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Catch me up'))!;
    await act(async () => button.click());
    expect(orch.catchUpNow).toHaveBeenCalledTimes(1);
    // The catch-up strip shows it reading; the offer steps aside.
    await vi.waitFor(() => expect(q('[data-testid="feed-catch-me-up"]')).toBeNull());
  });

  it('comes back when the catch-up could not start', async () => {
    orch.since.mockResolvedValue({ success: true, data: { since: null } });
    orch.catchUpNow.mockResolvedValue({ success: true, data: { outcome: 'skipped' } });
    await mount();
    await vi.waitFor(() => expect(q('[data-testid="feed-catch-me-up"]')).not.toBeNull());
    const button = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Catch me up'))!;
    await act(async () => button.click());
    await vi.waitFor(() => expect(q('[data-testid="feed-catch-me-up"]')).not.toBeNull());
  });

  it('is the plain line once Rig has read for them, and says where Rig Alpha is', async () => {
    orch.since.mockResolvedValue({ success: true, data: { since: '2026-10-27T09:00:00.000Z' } });
    const onOpenAdvanced = vi.fn();
    await mount(onOpenAdvanced);
    await vi.waitFor(() => expect(host.textContent).toContain('Nothing waiting on you.'));
    expect(q('[data-testid="feed-catch-me-up"]')).toBeNull();
    expect(q('[data-testid="feed-reads-when-asked"]')?.textContent).toContain('Rig reads when you ask.');
    await act(async () => q('[data-testid="feed-open-advanced"]')!.click());
    expect(onOpenAdvanced).toHaveBeenCalledTimes(1);
  });

  it('says nothing more with Rig Alpha on: Rig reads on its own', async () => {
    settings.get.mockResolvedValue({ alphaEnabled: true });
    orch.since.mockResolvedValue({ success: true, data: { since: '2026-10-27T09:00:00.000Z' } });
    await mount();
    await vi.waitFor(() => expect(host.textContent).toContain('Nothing waiting on you.'));
    await act(async () => new Promise((r) => setTimeout(r, 50)));
    expect(q('[data-testid="feed-reads-when-asked"]')).toBeNull();
  });

  it('tells someone never read for what happens after Catch me up', async () => {
    orch.since.mockResolvedValue({ success: true, data: { since: null } });
    await mount();
    await vi.waitFor(() => expect(q('[data-testid="feed-catch-me-up"]')).not.toBeNull());
    expect(q('[data-testid="feed-catch-me-up"]')!.textContent).toContain('After that, Rig reads when you ask');
    settings.get.mockResolvedValue({ alphaEnabled: true });
    await act(async () => root.unmount());
    root = createRoot(host);
    await mount();
    await vi.waitFor(() => expect(q('[data-testid="feed-catch-me-up"]')?.textContent).toContain('Rig keeps up on its own'));
  });
});
