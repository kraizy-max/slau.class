import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { LiveEvent, NotificationView } from '../../shared/types';
import { api } from '../lib/api';
import { useToast } from './ToastContext';

interface LiveValue {
  notifications: NotificationView[];
  unread: number;
  markRead: (ids: string[]) => Promise<void>;
  markAllRead: () => Promise<void>;
  /** Listen for live events (e.g. new messages). Returns an unsubscribe function. */
  subscribe: (listener: (event: LiveEvent) => void) => () => void;
  connected: boolean;
}

const LiveContext = createContext<LiveValue | null>(null);

/**
 * Keeps one WebSocket open to /api/live while someone is signed in, reconnecting
 * with a growing delay if it drops, and keeps the notification bell current.
 */
export function LiveProvider({ children }: { children: ReactNode }) {
  const toast = useToast();
  const [notifications, setNotifications] = useState<NotificationView[]>([]);
  const [unread, setUnread] = useState(0);
  const [connected, setConnected] = useState(false);
  const listeners = useRef(new Set<(event: LiveEvent) => void>());

  const load = useCallback(async () => {
    try {
      const res = await api.get<{ notifications: NotificationView[]; unread: number }>('/notifications');
      setNotifications(res.notifications);
      setUnread(res.unread);
    } catch {
      // Offline or signed out: the bell simply stays as it was.
    }
  }, []);

  useEffect(() => {
    let socket: WebSocket | null = null;
    let retry = 0;
    let timer: number | undefined;
    let ping: number | undefined;
    let stopped = false;

    const connect = () => {
      if (stopped) return;
      const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/live`;
      socket = new WebSocket(url);
      socket.onopen = () => {
        retry = 0;
        setConnected(true);
        void load(); // catch up on anything missed while disconnected
        ping = window.setInterval(() => socket?.readyState === WebSocket.OPEN && socket.send('ping'), 30_000);
      };
      socket.onmessage = (e) => {
        if (e.data === 'pong') return;
        let event: LiveEvent;
        try {
          event = JSON.parse(e.data as string) as LiveEvent;
        } catch {
          return;
        }
        if (event.kind === 'notification') {
          setNotifications((list) => [event.notification, ...list.filter((n) => n.id !== event.notification.id)].slice(0, 50));
          setUnread((n) => n + 1);
          toast({ title: event.notification.title, message: event.notification.body, tone: 'info' });
        }
        for (const listener of listeners.current) listener(event);
      };
      socket.onclose = () => {
        setConnected(false);
        window.clearInterval(ping);
        if (stopped) return;
        retry += 1;
        timer = window.setTimeout(connect, Math.min(30_000, 1000 * 2 ** Math.min(retry, 5)));
      };
    };

    void load();
    connect();
    const onOnline = () => {
      if (socket?.readyState !== WebSocket.OPEN) {
        window.clearTimeout(timer);
        connect();
      }
    };
    window.addEventListener('online', onOnline);
    return () => {
      stopped = true;
      window.removeEventListener('online', onOnline);
      window.clearTimeout(timer);
      window.clearInterval(ping);
      socket?.close();
    };
  }, [load, toast]);

  const markRead = useCallback(async (ids: string[]) => {
    const fresh = ids.filter((id) => notifications.some((n) => n.id === id && !n.read));
    if (!fresh.length) return;
    setNotifications((list) => list.map((n) => (fresh.includes(n.id) ? { ...n, read: true } : n)));
    setUnread((n) => Math.max(0, n - fresh.length));
    await api.post('/notifications/read', { ids: fresh }).catch(() => undefined);
  }, [notifications]);

  const markAllRead = useCallback(async () => {
    setNotifications((list) => list.map((n) => ({ ...n, read: true })));
    setUnread(0);
    await api.post('/notifications/read', { all: true }).catch(() => undefined);
  }, []);

  const subscribe = useCallback((listener: (event: LiveEvent) => void) => {
    listeners.current.add(listener);
    return () => {
      listeners.current.delete(listener);
    };
  }, []);

  return (
    <LiveContext.Provider value={{ notifications, unread, markRead, markAllRead, subscribe, connected }}>{children}</LiveContext.Provider>
  );
}

export function useLive(): LiveValue {
  const value = useContext(LiveContext);
  if (!value) throw new Error('useLive must be used inside LiveProvider');
  return value;
}
