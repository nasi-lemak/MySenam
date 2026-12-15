/**
 * Reading a QR code from a camera, in the browser (ADR 0097): the staff scanner's decoding, shared by *Scan to check
 * in* (components/admin/QrCheckIn.tsx) and the counter's first-time offer code (components/CounterPromoEntry.tsx).
 * The browser's own `BarcodeDetector` where it reads QR codes (Chrome on Android), else jsQR, loaded only when a camera
 * starts (iOS Safari and the rest). Nothing leaves the browser but what the caller sends of what was read.
 */

export type Detect = (video: HTMLVideoElement, canvas: HTMLCanvasElement) => Promise<string | null>;

/** The browser's own detector where it reads QR codes; jsQR, loaded now, everywhere else. */
export async function makeDetector(): Promise<Detect> {
  const BD = (globalThis as unknown as { BarcodeDetector?: { new (o: { formats: string[] }): { detect(s: CanvasImageSource): Promise<{ rawValue: string }[]> }; getSupportedFormats?: () => Promise<string[]> } }).BarcodeDetector;
  if (BD && (await BD.getSupportedFormats?.().catch((): string[] => []))?.includes("qr_code")) {
    const detector = new BD({ formats: ["qr_code"] });
    return async (video) => (await detector.detect(video).catch(() => []))[0]?.rawValue ?? null;
  }
  const jsQR = (await import("jsqr")).default;
  return async (video, canvas) => {
    const w = video.videoWidth;
    const h = video.videoHeight;
    if (!w || !h) return null;
    // A smaller frame reads as well and keeps an older phone responsive.
    const scale = Math.min(1, 640 / Math.max(w, h));
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" })?.data ?? null;
  };
}
