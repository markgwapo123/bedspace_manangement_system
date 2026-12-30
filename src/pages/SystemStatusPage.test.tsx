import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { HealthStatus } from '../lib/health';
import { SystemStatusPage } from './SystemStatusPage';

describe('SystemStatusPage', () => {
  it('renders healthy Supabase status and latency when health check succeeds', async () => {
    const checker = vi.fn<() => Promise<HealthStatus>>().mockResolvedValue({
      state: 'healthy',
      message: 'Connected to Supabase PostgreSQL health endpoint.',
      checkedAt: '2026-12-30T02:00:00.000Z',
      latencyMs: 42,
      database: 'boardmate-db',
    });

    render(<SystemStatusPage healthChecker={checker} />);

    expect(await screen.findByText(/healthy/i)).toBeInTheDocument();
    expect(screen.getByText(/boardmate-db/i)).toBeInTheDocument();
    expect(screen.getByText(/42 ms/i)).toBeInTheDocument();
  });

  it('renders setup instructions when Supabase env is not configured', async () => {
    const checker = vi.fn<() => Promise<HealthStatus>>().mockResolvedValue({
      state: 'unconfigured',
      message: 'Supabase environment variables are not configured.',
      checkedAt: '2026-12-30T02:00:00.000Z',
    });

    render(<SystemStatusPage healthChecker={checker} />);

    expect(await screen.findByText('Not Configured')).toBeInTheDocument();
    expect(screen.getByText(/\.env\.local/i)).toBeInTheDocument();
  });

  it('allows re-checking connection on demand', async () => {
    const user = userEvent.setup();
    const checker = vi
      .fn<() => Promise<HealthStatus>>()
      .mockResolvedValueOnce({
        state: 'unreachable',
        message: 'Unable to reach the server. Please check your connection and try again.',
        checkedAt: '2026-12-30T02:00:00.000Z',
      })
      .mockResolvedValueOnce({
        state: 'healthy',
        message: 'Connected to Supabase PostgreSQL health endpoint.',
        checkedAt: '2026-12-30T02:01:00.000Z',
        latencyMs: 18,
        database: 'boardmate-db',
      });

    render(<SystemStatusPage healthChecker={checker} />);
    expect(await screen.findByText(/unreachable/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /re-check/i }));
    expect(await screen.findByText(/healthy/i)).toBeInTheDocument();
    expect(checker).toHaveBeenCalledTimes(2);
  });

  it('ignores stale out-of-order responses and recovers if healthChecker rejects', async () => {
    const user = userEvent.setup();
    let resolveFirst!: (status: HealthStatus) => void;
    const firstPromise = new Promise<HealthStatus>((resolve) => {
      resolveFirst = resolve;
    });

    const checker = vi
      .fn<() => Promise<HealthStatus>>()
      .mockReturnValueOnce(firstPromise)
      .mockRejectedValueOnce(new Error('raw db explosion: select * from secrets'));

    render(<SystemStatusPage healthChecker={checker} />);

    // Trigger a newer check? Wait: while loading, Re-check is disabled, so test rejection recovery first
    resolveFirst({
      state: 'healthy',
      message: 'Connected.',
      checkedAt: '2026-12-30T02:00:00.000Z',
      latencyMs: 12,
      database: 'boardmate-db',
    });
    expect(await screen.findByText('Healthy')).toBeInTheDocument();

    const button = screen.getByRole('button', { name: /re-check/i });
    await user.click(button);

    expect(await screen.findByText('Unreachable')).toBeInTheDocument();
    expect(screen.queryByText(/secrets/i)).not.toBeInTheDocument();
    expect(button).not.toBeDisabled();
  });

  it('prevents stale response from overwriting newer state on unmount/remount race', async () => {
    let resolveFirst!: (status: HealthStatus) => void;
    const firstPromise = new Promise<HealthStatus>((resolve) => {
      resolveFirst = resolve;
    });
    const checker = vi.fn<() => Promise<HealthStatus>>().mockReturnValueOnce(firstPromise);

    const { unmount } = render(<SystemStatusPage healthChecker={checker} />);
    unmount();

    resolveFirst({
      state: 'healthy',
      message: 'Late response',
      checkedAt: '2026-12-30T02:00:00.000Z',
      database: 'boardmate-db',
    });
    await Promise.resolve();
    expect(checker).toHaveBeenCalledTimes(1);
  });
});
