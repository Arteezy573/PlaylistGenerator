type ApiFn = (params: Record<string, unknown>) => Promise<{ body: any }>;
export interface QrApi {
  login_qr_key: ApiFn;
  login_qr_create: ApiFn;
  login_qr_check: ApiFn;
}

export interface QrCreated { qrId: string; qrImageDataUrl: string }
export type QrCheck =
  | { status: 'pending' }
  | { status: 'scanned' }
  | { status: 'confirmed'; cookie: string }
  | { status: 'expired' };

export interface QrLogin {
  createQr(): Promise<QrCreated>;
  check(qrId: string): Promise<QrCheck>;
}

export function makeQrLogin(api: QrApi): QrLogin {
  return {
    async createQr(): Promise<QrCreated> {
      const keyRes = await api.login_qr_key({ timestamp: Date.now() });
      const unikey: string = keyRes.body.data.unikey;
      const createRes = await api.login_qr_create({ key: unikey, qrimg: true, timestamp: Date.now() });
      return { qrId: unikey, qrImageDataUrl: createRes.body.data.qrimg };
    },
    async check(qrId: string): Promise<QrCheck> {
      const res = await api.login_qr_check({ key: qrId, timestamp: Date.now() });
      const code: number = res.body.code;
      switch (code) {
        case 803: return { status: 'confirmed', cookie: res.body.cookie };
        case 802: return { status: 'scanned' };
        case 800: return { status: 'expired' };
        default: return { status: 'pending' }; // 801 and anything unexpected
      }
    },
  };
}
