import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AppShell } from './AppShell';

describe('AppShell', () => {
  it('renders navigation landmarks and page children', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <AppShell>
          <h1>Overview Content</h1>
        </AppShell>
      </MemoryRouter>,
    );

    expect(screen.getByRole('main')).toHaveTextContent('Overview Content');
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main-content');
    expect(
      screen.getByRole('link', { name: /skip to main content/i }),
    ).toHaveAttribute('href', '#main-content');
    expect(screen.getAllByRole('link', { name: /overview/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: /system status/i }).length).toBeGreaterThan(0);
  });

  it('opens mobile navigation drawer and closes it with Escape key', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/']}>
        <AppShell>
          <p>Body</p>
        </AppShell>
      </MemoryRouter>,
    );

    const openButton = screen.getByRole('button', { name: /open navigation menu/i });
    expect(openButton).toHaveAttribute('aria-expanded', 'false');
    expect(openButton).toHaveAttribute('aria-controls', 'mobile-nav-drawer');

    await user.click(openButton);
    expect(openButton).toHaveAttribute('aria-expanded', 'true');
    const dialog = screen.getByRole('dialog', { name: /navigation menu/i });
    expect(dialog).toHaveAttribute('id', 'mobile-nav-drawer');
    expect(screen.getByRole('button', { name: /close navigation menu/i })).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(openButton).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('dialog', { name: /navigation menu/i })).not.toBeInTheDocument();
    expect(openButton).toHaveFocus();
  });
});
