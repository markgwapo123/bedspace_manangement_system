import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef, useState } from 'react';
import { describe, expect, it } from 'vitest';
import { useModalFocus } from './useModalFocus';

function ModalHarness() {
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(open, dialogRef, () => setOpen(false), true);

  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Open Dialog
      </button>
      <button type="button">Outside Button</button>
      {open && (
        <div ref={dialogRef} role="dialog" aria-modal="true" tabIndex={-1}>
          <button type="button">First Action</button>
          <button type="button" onClick={() => setOpen(false)}>
            Last Action
          </button>
        </div>
      )}
    </div>
  );
}

describe('useModalFocus', () => {
  it('traps Tab/Shift+Tab inside the dialog, pulls focus back if it escapes, and restores trigger focus on Escape', async () => {
    const user = userEvent.setup();
    render(<ModalHarness />);

    const trigger = screen.getByRole('button', { name: 'Open Dialog' });
    const outside = screen.getByRole('button', { name: 'Outside Button' });
    await user.click(trigger);

    const first = screen.getByRole('button', { name: 'First Action' });
    const last = screen.getByRole('button', { name: 'Last Action' });
    expect(first).toHaveFocus();

    await user.tab({ shift: true });
    expect(last).toHaveFocus();

    await user.tab();
    expect(first).toHaveFocus();

    // Simulate focus slipping outside the modal container; Shift+Tab must pull focus back inside instead of moving to another outside control
    outside.focus();
    expect(outside).toHaveFocus();
    await user.tab({ shift: true });
    expect(last).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });
});
