import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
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
});
