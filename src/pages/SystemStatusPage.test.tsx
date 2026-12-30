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
});
