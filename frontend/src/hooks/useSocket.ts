import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { getAccessToken, onTokenChange, refreshSession } from '../api/client';

let socket: Socket | null = null;

/** Shared, authenticated Socket.IO connection (token sent in the handshake). */
export function getSocket(): Socket {
  if (!socket) {
    socket = io({
      path: '/socket.io',
      autoConnect: false,
      transports: ['websocket', 'polling'],
      auth: (cb) => cb({ token: getAccessToken() }),
      reconnectionDelayMax: 10_000,
    });
    socket.on('connect_error', async (err) => {
      if (err.message === 'UNAUTHORIZED') {
        const t = await refreshSession();
        if (t) socket?.connect();
      }
    });
    onTokenChange((t) => {
      if (!t) socket?.disconnect();
    });
  }
  if (!socket.connected && getAccessToken()) socket.connect();
  return socket;
}

export function useSocketStatus() {
  const [connected, setConnected] = useState(() => socket?.connected ?? false);
  useEffect(() => {
    const s = getSocket();
    const on = () => setConnected(true);
    const off = () => setConnected(false);
    s.on('connect', on);
    s.on('disconnect', off);
    setConnected(s.connected);
    return () => {
      s.off('connect', on);
      s.off('disconnect', off);
    };
  }, []);
  return connected;
}

/** Subscribe to a socket event for the lifetime of the component. */
export function useSocketEvent<T>(event: string, handler: (payload: T) => void) {
  useEffect(() => {
    const s = getSocket();
    s.on(event, handler);
    return () => {
      s.off(event, handler);
    };
  }, [event, handler]);
}

/**
 * After the socket reconnects (network drop, backend restart) refetch active
 * queries so events missed while disconnected are not lost.
 */
export function useResyncOnReconnect() {
  const qc = useQueryClient();
  useEffect(() => {
    const s = getSocket();
    let wasDisconnected = false;
    const onDisconnect = () => {
      wasDisconnected = true;
    };
    const onConnect = () => {
      if (!wasDisconnected) return;
      wasDisconnected = false;
      void qc.invalidateQueries({ refetchType: 'active' });
    };
    s.on('disconnect', onDisconnect);
    s.on('connect', onConnect);
    return () => {
      s.off('disconnect', onDisconnect);
      s.off('connect', onConnect);
    };
  }, [qc]);
}
