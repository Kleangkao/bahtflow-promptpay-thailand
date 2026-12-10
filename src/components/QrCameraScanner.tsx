"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, CameraOff } from "lucide-react";

interface QrCameraScannerProps {
  onScan: (rawText: string) => void;
}

export function QrCameraScanner({ onScan }: QrCameraScannerProps) {
  const [active, setActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scannerRef = useRef<{ stop: () => Promise<void>; clear: () => void } | null>(null);
  const containerId = "promptpay-qr-reader";

  useEffect(() => {
    if (!active) return;
    let cancelled = false;

    async function start() {
      try {
        setError(null);
        const { Html5Qrcode } = await import("html5-qrcode");
        if (cancelled) return;
        const qr = new Html5Qrcode(containerId);
        scannerRef.current = qr;
        await qr.start(
          { facingMode: "environment" },
          { fps: 10, qrbox: { width: 220, height: 220 } },
          (decodedText) => {
            onScan(decodedText);
            setActive(false);
          },
          () => {
            // ignore per-frame decode misses
          }
        );
      } catch (err) {
        setError(
          err instanceof Error
            ? `Camera unavailable: ${err.message}`
            : "Camera unavailable in this browser context."
        );
        setActive(false);
      }
    }

    start();

    return () => {
      cancelled = true;
      const instance = scannerRef.current;
      scannerRef.current = null;
      if (instance) {
        instance
          .stop()
          .then(() => instance.clear())
          .catch(() => {});
      }
    };
  }, [active, onScan]);

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => setActive((v) => !v)}
        className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm font-medium text-slate-100 hover:bg-slate-700"
      >
        {active ? <CameraOff className="h-4 w-4" /> : <Camera className="h-4 w-4" />}
        {active ? "Stop Camera Scanner" : "Scan with Camera"}
      </button>

      {error && (
        <p className="rounded-md border border-amber-500/40 bg-amber-950/40 px-3 py-2 text-xs text-amber-200">
          {error}
        </p>
      )}

      {active && (
        <div
          id={containerId}
          className="overflow-hidden rounded-xl border border-slate-700 bg-black"
        />
      )}
    </div>
  );
}
