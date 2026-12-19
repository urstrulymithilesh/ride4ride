"use client";

import { createContext, useContext } from "react";

/** Coordinates stay in the browser; nothing here is sent to the server. */
export interface ViewerCoords {
  lat: number;
  lng: number;
  accuracy: number | null;
}

/** LocalStorage key for the persisted device/manual location. */
export const LOCATION_CACHE_KEY = "r4r-viewer-location";

/**
 * Pathname this document started on, captured when this module first
 * evaluates. The provider chunk evaluates during the initial document
 * load (any route), so this stays the entry route for the whole
 * session — unlike a capture in the map chunk, which only loads on
 * soft navigation after the URL has already changed. Server renders
 * default to "/" (the only route that SSRs the map), matching the
 * client on a cold load of `/`.
 */
export const DOC_START_PATH =
  typeof window !== "undefined" ? window.location.pathname : "/";

export type LocationStatus =
  | "checking"
  | "prompt"
  | "granted"
  | "denied"
  | "error"
  | "unsupported";

export interface LocationContextValue {
  coords: ViewerCoords | null;
  status: LocationStatus;
  request: () => void;
  /** Persist a manually chosen city center and grant the gate. */
  setManualLocation: (next: ViewerCoords) => void;
}

export const LocationContext = createContext<LocationContextValue | null>(
  null,
);

export function useViewerLocation(): LocationContextValue {
  const ctx = useContext(LocationContext);
  if (!ctx) {
    throw new Error("useViewerLocation must be used inside <LocationProvider>");
  }
  return ctx;
}
