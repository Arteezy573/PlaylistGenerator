import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { Login } from '../../src/renderer/screens/Login.js';

beforeEach(() => {
  (globalThis as any).window.api = {
    getLoginQr: vi.fn(async () => ({ qrId: 'k', qrImageDataUrl: 'data:image/png;base64,AAA' })),
    pollLoginStatus: vi.fn(async () => ({ status: 'confirmed' })),
  };
});

describe('Login', () => {
  it('shows the QR image and calls onLoggedIn when confirmed', async () => {
    const onLoggedIn = vi.fn();
    render(<Login onLoggedIn={onLoggedIn} />);
    await waitFor(() => expect(screen.getByAltText(/qr/i)).toBeDefined());
    await waitFor(() => expect(onLoggedIn).toHaveBeenCalled(), { timeout: 3000 });
  });

  it('resumes polling after Refresh QR so onLoggedIn still fires (expiry + refresh regression)', async () => {
    let pollCalls = 0;
    (globalThis as any).window.api = {
      getLoginQr: vi.fn(async () => ({ qrId: 'k', qrImageDataUrl: 'data:image/png;base64,AAA' })),
      pollLoginStatus: vi.fn(async () => {
        pollCalls += 1;
        if (pollCalls === 1) return { status: 'expired' };
        return { status: 'confirmed' };
      }),
    };
    const onLoggedIn = vi.fn();
    render(<Login onLoggedIn={onLoggedIn} pollIntervalMs={20} />);

    await waitFor(() => expect(screen.getByText(/expired/i)).toBeDefined(), { timeout: 3000 });
    const refreshButton = await screen.findByRole('button', { name: /refresh qr/i }, { timeout: 3000 });
    fireEvent.click(refreshButton);

    await waitFor(() => expect(onLoggedIn).toHaveBeenCalled(), { timeout: 3000 });
  });

  it('shows a visible alert on poll rejection and keeps polling until confirmed', async () => {
    let pollCalls = 0;
    (globalThis as any).window.api = {
      getLoginQr: vi.fn(async () => ({ qrId: 'k', qrImageDataUrl: 'data:image/png;base64,AAA' })),
      pollLoginStatus: vi.fn(async () => {
        pollCalls += 1;
        if (pollCalls === 1) throw new Error('network blip');
        return { status: 'confirmed' };
      }),
    };
    const onLoggedIn = vi.fn();
    render(<Login onLoggedIn={onLoggedIn} pollIntervalMs={20} />);

    await waitFor(() => expect(screen.getByRole('alert')).toBeDefined(), { timeout: 3000 });
    await waitFor(() => expect(onLoggedIn).toHaveBeenCalled(), { timeout: 3000 });
  });
});
