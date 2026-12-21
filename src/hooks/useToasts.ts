import { useCallback, useEffect, useRef, useState } from 'react';
import type { ToastMessage, ToastTone } from '../lib/types';

interface PushToastInput {
  tone: ToastTone;
  message: string;
  action?: ToastMessage['action'];
  durationMs?: number;
}

interface ToastApi {
  toasts: ToastMessage[];
  pushToast: (input: PushToastInput) => number;
  dismissToast: (id: number) => void;
}

const MAX_VISIBLE_TOASTS = 4;

export function useToasts(): ToastApi {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const counter = useRef(0);

  const removeToast = useCallback((id: number): void => {
    const timer = timers.current.get(id);
    if (timer !== undefined) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
    setToasts((previous) => previous.filter((toast) => toast.id !== id));
  }, []);

  const pushToast = useCallback(
    (input: PushToastInput): number => {
      counter.current += 1;
      const id = counter.current;
      const toast: ToastMessage = {
        id,
        tone: input.tone,
        message: input.message,
        action: input.action,
      };
      setToasts((previous) => [...previous.slice(-(MAX_VISIBLE_TOASTS - 1)), toast]);
      const duration =
        input.durationMs ?? (input.tone === 'error' ? 5600 : input.action ? 4600 : 2900);
      const timer = setTimeout(() => {
        timers.current.delete(id);
        setToasts((previous) => previous.filter((item) => item.id !== id));
      }, duration);
      timers.current.set(id, timer);
      return id;
    },
    [],
  );

  const dismissToast = useCallback(
    (id: number): void => {
      removeToast(id);
    },
    [removeToast],
  );

  useEffect(() => {
    const pendingTimers = timers.current;
    return () => {
      for (const timer of pendingTimers.values()) {
        clearTimeout(timer);
      }
      pendingTimers.clear();
    };
  }, []);

  return { toasts, pushToast, dismissToast };
}
