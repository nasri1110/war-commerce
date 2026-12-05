'use client';

import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';

export interface TurnstileWidgetHandle {
  /** Minta token baru (token lama sekali pakai / kedaluwarsa). */
  reset: () => void;
}

interface TurnstileWidgetProps {
  siteKey: string;
  onTokenChange: (token: string | null) => void;
  onError?: () => void;
}

interface TurnstileRenderOptions {
  sitekey: string;
  callback: (token: string) => void;
  'expired-callback': () => void;
  'error-callback': () => void;
  language?: string;
  theme?: string;
}

interface TurnstileApi {
  render: (element: HTMLElement, options: TurnstileRenderOptions) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId?: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

let scriptPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
  if (typeof window !== 'undefined' && window.turnstile) {
    return Promise.resolve();
  }
  if (!scriptPromise) {
    scriptPromise = new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = SCRIPT_SRC;
      script.async = true;
      script.defer = true;
      script.onload = () => resolve();
      script.onerror = () => {
        scriptPromise = null;
        reject(new Error('Gagal memuat skrip Turnstile'));
      };
      document.head.appendChild(script);
    });
  }
  return scriptPromise;
}

/**
 * Widget Cloudflare Turnstile (render eksplisit). Token bersifat sekali
 * pakai dan kedaluwarsa ±5 menit: saat kedaluwarsa token dikosongkan dan
 * widget di-reset otomatis; pemanggil juga bisa memanggil reset() lewat
 * ref setelah token terkirim ke server.
 */
export const TurnstileWidget = forwardRef<TurnstileWidgetHandle, TurnstileWidgetProps>(
  function TurnstileWidget({ siteKey, onTokenChange, onError }, ref) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const widgetIdRef = useRef<string | null>(null);
    const callbacksRef = useRef({ onTokenChange, onError });
    callbacksRef.current = { onTokenChange, onError };

    useImperativeHandle(ref, () => ({
      reset: () => {
        if (widgetIdRef.current && window.turnstile) {
          window.turnstile.reset(widgetIdRef.current);
        }
      },
    }));

    useEffect(() => {
      let cancelled = false;

      loadTurnstileScript()
        .then(() => {
          if (cancelled || !containerRef.current || !window.turnstile) return;
          widgetIdRef.current = window.turnstile.render(containerRef.current, {
            sitekey: siteKey,
            language: 'id',
            theme: 'auto',
            callback: (token: string) => callbacksRef.current.onTokenChange(token),
            'expired-callback': () => {
              callbacksRef.current.onTokenChange(null);
              if (widgetIdRef.current && window.turnstile) {
                window.turnstile.reset(widgetIdRef.current);
              }
            },
            'error-callback': () => {
              callbacksRef.current.onTokenChange(null);
              callbacksRef.current.onError?.();
            },
          });
        })
        .catch(() => {
          if (!cancelled) callbacksRef.current.onError?.();
        });

      return () => {
        cancelled = true;
        if (widgetIdRef.current && window.turnstile) {
          window.turnstile.remove(widgetIdRef.current);
          widgetIdRef.current = null;
        }
      };
    }, [siteKey]);

    return <div ref={containerRef} data-testid="turnstile-widget" />;
  },
);
