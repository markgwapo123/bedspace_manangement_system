import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AppErrorBoundary } from './AppErrorBoundary';

function ExplodingChild(): never {
  throw new Error('pg_secret_internal_stack_trace_leak');
}

describe('AppErrorBoundary', () => {
  it('catches unexpected render errors and shows a safe recovery message without leaking stack details', () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      render(
        <AppErrorBoundary>
          <ExplodingChild />
        </AppErrorBoundary>,
      );

      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(screen.getByText(/something went wrong/i)).toBeInTheDocument();
      expect(
        screen.queryByText(/pg_secret_internal_stack_trace_leak/i),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /reload page/i }),
      ).toBeInTheDocument();
    } finally {
      consoleSpy.mockRestore();
    }
  });
});
