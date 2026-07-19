import { describe, it, expect, vi } from 'vitest';
import { makeQrLogin, QrApi } from '../../src/main/netease-qr.js';

function fakeApi(over: Partial<QrApi> = {}): QrApi {
  return {
    login_qr_key: vi.fn(async () => ({ body: { data: { unikey: 'UNI-1' } } })),
    login_qr_create: vi.fn(async () => ({ body: { data: { qrimg: 'data:image/png;base64,ABC' } } })),
    login_qr_check: vi.fn(async () => ({ body: { code: 801 } })),
    ...over,
  };
}

describe('qr login', () => {
  it('creates a QR with id and image', async () => {
    const qr = makeQrLogin(fakeApi());
    expect(await qr.createQr()).toEqual({ qrId: 'UNI-1', qrImageDataUrl: 'data:image/png;base64,ABC' });
  });
  it('maps check codes to statuses', async () => {
    const mk = (code: number, cookie?: string) =>
      makeQrLogin(fakeApi({ login_qr_check: vi.fn(async () => ({ body: { code, cookie } })) }));
    expect(await mk(800).check('k')).toEqual({ status: 'expired' });
    expect(await mk(801).check('k')).toEqual({ status: 'pending' });
    expect(await mk(802).check('k')).toEqual({ status: 'scanned' });
    expect(await mk(803, 'COOKIE').check('k')).toEqual({ status: 'confirmed', cookie: 'COOKIE' });
  });
});
