/**
 * Keeps where one looks. It is not React state: moving the canvas changes one style of one element, and
 * only what depends on it (the zoom row, an open list) is drawn again.
 */
import { useSyncExternalStore } from "react";
import type { Camera } from "./camera.ts";

export interface CameraStore {
  get(): Camera;
  set(camera: Camera): void;
  subscribe(listener: () => void): () => void;
}

export function createCameraStore(): CameraStore {
  let now: Camera = { x: 0, y: 0, zoom: 1 };
  const listeners = new Set<() => void>();
  return {
    get: () => now,
    set(camera) {
      if (camera.x === now.x && camera.y === now.y && camera.zoom === now.zoom) return;
      now = camera;
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

export const useCamera = (store: CameraStore): Camera => useSyncExternalStore(store.subscribe, store.get);
export const useZoom = (store: CameraStore): number => useSyncExternalStore(store.subscribe, () => store.get().zoom);
