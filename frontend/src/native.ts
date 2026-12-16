import { mockInvoke } from './mock';
import type { Envelope } from './types';

/** Contrato que expone `Bridge.kt` como `window.AndroidBridge`. */
export interface AndroidBridge {
  invoke(op: string, argsJson: string): string;
  defaultWorkspace(): string;
  getPref(key: string): string | null;
  setPref(key: string, value: string): void;
}

declare global {
  interface Window {
    AndroidBridge?: AndroidBridge;
    __vsdroidResolve?: (id: number, payload: string) => void;
    vsdroidBack?: () => boolean;
  }
}

const pending = new Map<number, (payload: string) => void>();

/** Registra el callback que Kotlin invoca al terminar una operación async. */
export function installResolver(): void {
  window.__vsdroidResolve = (id, payload) => {
    const resolve = pending.get(id);
    if (!resolve) return;
    pending.delete(id);
    resolve(payload);
  };
}

export function hasNativeBridge(): boolean {
  return typeof window !== 'undefined' && window.AndroidBridge !== undefined;
}

export function defaultWorkspace(): string {
  const bridge = window.AndroidBridge;
  if (bridge) return bridge.defaultWorkspace();
  return '/mock/workspace';
}

export function getPref(key: string): string | null {
  const bridge = window.AndroidBridge;
  if (bridge) return bridge.getPref(key);
  try {
    return window.localStorage.getItem(`vsdroid.${key}`);
  } catch {
    return null;
  }
}

export function setPref(key: string, value: string): void {
  const bridge = window.AndroidBridge;
  if (bridge) {
    bridge.setPref(key, value);
    return;
  }
  try {
    window.localStorage.setItem(`vsdroid.${key}`, value);
  } catch {
    // Sin persistencia disponible (modo navegador restringido).
  }
}

function parseEnvelope<T>(raw: string): Envelope<T> {
  try {
    return JSON.parse(raw) as Envelope<T>;
  } catch {
    return { ok: false, error: 'respuesta inválida del núcleo nativo' };
  }
}

/**
 * Invoca una operación del núcleo. En Android pasa por Bridge → JNI → Rust;
 * en navegador (sin AndroidBridge) usa el backend simulado de `mock.ts`.
 */
export function callNative<T>(op: string, args: Record<string, unknown>): Promise<Envelope<T>> {
  const bridge = window.AndroidBridge;
  if (!bridge) return Promise.resolve(mockInvoke<T>(op, args));
  return new Promise<Envelope<T>>((resolve) => {
    let id: number;
    try {
      id = Number(bridge.invoke(op, JSON.stringify(args)));
    } catch (error) {
      resolve({
        ok: false,
        error: error instanceof Error ? error.message : 'fallo invocando al núcleo',
      });
      return;
    }
    pending.set(id, (payload) => resolve(parseEnvelope<T>(payload)));
  });
}
