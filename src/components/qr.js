import QRCode from 'qrcode';

/**
 * Generates a high-contrast QR code onto a canvas element purely client-side.
 * No external QR API calls.
 */
export async function renderQrToCanvas(canvas, url, size = 220) {
  if (!canvas || !url) return;
  await QRCode.toCanvas(canvas, url, {
    width: size,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0F172A',
      light: '#FFFFFF',
    },
  });
}

export async function downloadQrPng(url, filename = 'pharmacy-qr-code.png', size = 640) {
  const dataUrl = await QRCode.toDataURL(url, {
    width: size,
    margin: 3,
    errorCorrectionLevel: 'H',
    color: {
      dark: '#0F172A',
      light: '#FFFFFF',
    },
  });
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
