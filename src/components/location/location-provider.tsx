"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import {
  LOCATION_CACHE_KEY,
  LocationContext,
  type LocationStatus,
  type ViewerCoords,
} from "./location-context";
import {
  ChatRowSkeleton,
  ChatThreadSkeleton,
  PageHeaderSkeleton,
  Skeleton,
} from "@/components/ui/skeleton";
import { UsaMapSkeleton } from "@/components/ui/usa-skeleton";

/**
 * Device location gate.
 *
 * ride4ride is location-first now: the map centers on the viewer and the
 * feed is sorted by distance. Entry requires a granted device fix (new
 * visitors are asked directly, with no intermediate prompt screen);
 * refusal/failure shows an Allow-location retry. Coordinates live only
 * in this provider and a persistent local cache — they are never sent
 * to the server, never put in a cookie, and never logged.
 */

type Status = LocationStatus;

// Persisted so a returning visitor is not asked again on every tab or
// reload. A granted browser permission still refreshes it silently; if
// permission is blocked, the saved location keeps the app usable.
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

interface CachedCoords extends ViewerCoords {
  at: number;
}

interface CachedViewer {
  coords: ViewerCoords;
  at: number;
}

function readCache(): CachedViewer | null {
  try {
    const raw = localStorage.getItem(LOCATION_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedCoords;
    if (
      typeof parsed?.lat !== "number" ||
      typeof parsed?.lng !== "number" ||
      typeof parsed?.at !== "number" ||
      Date.now() - parsed.at > CACHE_TTL_MS
    ) {
      localStorage.removeItem(LOCATION_CACHE_KEY);
      return null;
    }
    return {
      coords: {
        lat: parsed.lat,
        lng: parsed.lng,
        accuracy: parsed.accuracy ?? null,
      },
      at: parsed.at,
    };
  } catch {
    return null;
  }
}

function writeCache(coords: ViewerCoords) {
  try {
    localStorage.setItem(
      LOCATION_CACHE_KEY,
      JSON.stringify({ ...coords, at: Date.now() }),
    );
  } catch {
    // Private mode etc. — in-memory state still drives this visit.
  }
}

export function LocationProvider({ children }: { children: React.ReactNode }) {
  const [coords, setCoords] = useState<ViewerCoords | null>(null);
  const [status, setStatus] = useState<Status>("checking");
  // True when the user picked a city by hand. A live GPS watch must not
  // override that choice — watching only follows the device fix.
  const [manual, setManual] = useState(false);
  // One non-silent escalation per mount when a silent refresh fails
  // (blocked geolocation must surface, not freeze on the cache).
  const silentRetriedRef = useRef(false);
  const pathname = usePathname();

  // Hoisted so the silent-failure escalation can re-ask non-silently.
  function askPosition(silent = false) {
    // Insecure origins (plain-HTTP LAN IPs) have no usable geolocation:
    // browsers either hide the API or never answer it. Treat as
    // unsupported instead of hanging on "checking" forever.
    if (!navigator.geolocation || !window.isSecureContext) {
      if (!silent) setStatus("unsupported");
      return;
    }
    // A silent refresh keeps the already-granted app visible; the button
    // path shows the "finding you" state instead.
    if (!silent) setStatus("checking");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const next: ViewerCoords = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: Number.isFinite(position.coords.accuracy)
            ? position.coords.accuracy
            : null,
        };
        setCoords(next);
        writeCache(next);
        setManual(false);
        silentRetriedRef.current = false;
        setStatus("granted");
      },
      (err) => {
        // Revoked/blocked permission is never swallowed: cached coords
        // must not keep a blocked user inside on stale data.
        if (err.code === err.PERMISSION_DENIED) {
          setStatus("denied");
          return;
        }
        // Transient silent-refresh failures keep the cached session —
        // but only once: a repeated failure escalates to the visible
        // checking/error state so a blocked browser (e.g. Shields)
        // surfaces instead of freezing the dot on the cache forever.
        if (silent) {
          if (!silentRetriedRef.current) {
            silentRetriedRef.current = true;
            askPosition(false);
          }
          return;
        }
        setStatus("error");
      },
      {
        // City-level precision is plenty; high accuracy burns battery
        // and can time out indoors.
        enableHighAccuracy: false,
        timeout: 12_000,
        maximumAge: 5 * 60 * 1000,
      },
    );
  }
  // askPosition only touches stable setters/refs, so the first
  // closure stays correct forever; including it would churn identity.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const requestPosition = useCallback(
    (silent = false) => askPosition(silent),
    [],
  );

  // A manually chosen city center. Persisted like a device fix, so the
  // next visit skips the permission gate entirely.
  const setManualLocation = useCallback((next: ViewerCoords) => {
    setCoords(next);
    writeCache(next);
    setManual(true);
    setStatus("granted");
  }, []);

  useEffect(() => {
    let live = true;
    const unsupported =
      typeof navigator === "undefined" ||
      !navigator.geolocation ||
      !window.isSecureContext;
    if (unsupported) {
      // Microtask, not a sync setState in the effect body — the lint rule
      // (and React's guidance) treats the latter as a cascading render.
      Promise.resolve().then(() => {
        if (live) setStatus("unsupported");
      });
      return () => {
        live = false;
      };
    }

    Promise.resolve().then(() => {
      if (!live) return;
      // The IP-scoped city picker is gone. Clear its old client-side
      // leftovers so a stale city can't linger in storage or a cookie.
      try {
        localStorage.removeItem("r4r-city");
        localStorage.removeItem("r4r-location");
        document.cookie = "r4r-city=; Max-Age=0; path=/";
      } catch {
        // Storage can be unavailable in private mode; nothing to clear.
      }

      const cached = readCache();
      if (cached) {
        setCoords(cached.coords);
        setStatus("granted");
      }

      // Permissions API lets a returning visitor skip the prompt entirely.
      // Browsers without it fall back to asking directly.
      const permissions = navigator.permissions;
      if (!permissions?.query) {
        if (!cached) requestPosition(false);
        return;
      }

      permissions
        .query({ name: "geolocation" as PermissionName })
        .then((result) => {
          if (!live) return;
          if (result.state === "granted") {
            // A fresh cache is good enough for this visit; don't tear the
            // map down just to move the dot a few meters. Older caches
            // refresh silently in the background.
            if (!cached) requestPosition(false);
            else if (Date.now() - cached.at > 60_000) requestPosition(true);
          } else if (result.state === "denied") {
            if (!cached) setStatus("denied");
          } else if (!cached) {
            // No intermediate prompt screen: ask the browser directly.
            // The checking skeleton stays up until the user answers.
            requestPosition(false);
          }
        })
        .catch(() => {
          if (live && !cached) requestPosition(false);
        });
    });

    return () => {
      live = false;
    };
  }, [requestPosition]);

  // Live tracking: follow the device as it moves. watchPosition fires on
  // every significant fix, so the blue dot, map center, and distance
  // sort stay current while walking or riding. Skipped for manual city
  // picks (no device fix to follow — the chosen center stands), and
  // cleaned up on unmount or when the user switches to manual.
  useEffect(() => {
    if (manual || status !== "granted") return;
    if (typeof navigator === "undefined" || !navigator.geolocation) return;
    let gotFix = false;
    const id = navigator.geolocation.watchPosition(
      (position) => {
        gotFix = true;
        const next: ViewerCoords = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: Number.isFinite(position.coords.accuracy)
            ? position.coords.accuracy
            : null,
        };
        setCoords(next);
        writeCache(next);
      },
      (err) => {
        // Blocked from the start (no live fix this session): surface
        // the denied gate instead of freezing on the cached coords.
        // A lost fix after live updates keeps the last position.
        if (!gotFix && err.code === err.PERMISSION_DENIED) {
          setStatus("denied");
        }
      },
      {
        enableHighAccuracy: false,
        timeout: 12_000,
        maximumAge: 5_000,
      },
    );
    return () => {
      navigator.geolocation.clearWatch(id);
    };
  }, [manual, status]);

  const value = {
    coords,
    status,
    request: requestPosition,
    setManualLocation,
  };

  // Legal pages must stay readable before permission is granted —
  // otherwise a visitor can't review the policy that explains the
  // location request. Everything else is gated.
  const gateOptional = pathname === "/privacy-terms";
  const gated = !(status === "granted" && coords);
  const showGate = gated && !gateOptional;

  // "granted" without coords is a transient state (cache cleared between
  // renders); treat it as still checking rather than indexing past the map.
  const gateStatus: Exclude<Status, "granted"> =
    status === "granted" ? "checking" : status;

  const copy: Record<
    Exclude<Status, "granted">,
    { title: string; body: string; action: string | null }
  > = {
    checking: {
      title: "Finding you",
      body: "",
      action: null,
    },
    denied: {
      title: "Location is blocked",
      body: "Allow location for this site in your browser settings, then try again.",
      action: "Allow location",
    },
    error: {
      title: "Couldn't get your location",
      body: "Turn on location services, check your connection, then try again.",
      action: "Allow location",
    },
    unsupported: {
      title: "Location isn't available",
      body: "This browser can't share a location.",
      action: "Allow location",
    },
  };

  const message = copy[gateStatus];

  return (
    <LocationContext.Provider value={value}>
      {/* Keep the wrapper mounted whether or not the gate is up: swapping
          the tree would remount the whole app the moment permission is
          granted. Inert only while the modal is actually showing. */}
      <div className="contents" inert={showGate ? true : undefined}>
        {children}
      </div>
      {showGate ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="location-gate-title"
          className={`reveal fixed inset-0 z-[100] flex flex-col items-center justify-center overflow-y-auto px-8 py-10 text-center ${pathname === "/" && gateStatus === "checking" ? "bg-transparent" : "bg-app"}`}
        >
          <>
              {/* Route-relevant skeleton while location resolves:
                  map on home, chat surfaces in chat, generic page
                  skeleton elsewhere — never the USA map off-home. */}
              {pathname === "/" ? (
                <>
                  <div className="-mt-[25dvh] mb-6 flex flex-col items-center gap-2">
                    <p className="text-lg font-semibold tracking-[0.5px] text-content">
                      ride4ride.com
                    </p>
                    <p className="max-w-xs text-center text-sm leading-relaxed text-muted">
                      100% free and open to anyone in the USA
                    </p>
                  </div>
                  <div className="relative">
                    {/* While checking, the gate is transparent and the
                        map's own USA overlay (behind this dialog) is the
                        single loader — this spacer only preserves the
                        stack layout. Other states render the gate USA. */}
                    {gateStatus === "checking" ? (
                      <div
                        aria-hidden="true"
                        className="aspect-[1000/589] w-[min(84vw,400px)] max-w-full"
                      />
                    ) : (
                      <UsaMapSkeleton className="w-[min(84vw,400px)]" />
                    )}
                  </div>
                </>
              ) : pathname.startsWith("/chat/") ? (
                <div className="h-[70dvh] w-full max-w-[480px]">
                  <ChatThreadSkeleton />
                </div>
              ) : pathname === "/chat" ? (
                <div className="w-full max-w-[480px]">
                  <PageHeaderSkeleton align="left" />
                  <div className="mt-4 flex flex-col gap-2">
                    {[0, 1, 2].map((i) => (
                      <ChatRowSkeleton key={i} />
                    ))}
                  </div>
                </div>
              ) : (
                <div className="w-full max-w-[480px]">
                  <PageHeaderSkeleton />
                  <div className="card mt-4 space-y-4">
                    <Skeleton className="h-6 w-2/5" />
                    <Skeleton className="h-6 w-full" />
                    <Skeleton className="h-6 w-4/5" />
                  </div>
                </div>
              )}
              {gateStatus === "checking" ? (
                <>
                  <h1 id="location-gate-title" className="sr-only">
                    {message.title}
                  </h1>
                  {pathname === "/" ? (
                    <>
                      <div className="mt-6 flex flex-col items-center gap-2">
                        <button
                          type="button"
                          onClick={() => requestPosition()}
                          className="btn flex min-h-11 flex-col items-center gap-0.5 bg-white px-6 py-2 text-[18px] leading-[1.15] text-black"
                        >
                          <span>Allow location</span>
                          <span className="text-[11px] font-normal leading-[1.2] opacity-60">
                            to browse rides near you
                          </span>
                        </button>
                      </div>
                      <div className="mt-6 flex flex-col items-center gap-1">
                        <p className="text-xs text-faint">
                          No card or payment required.
                        </p>
                        <p className="text-xs text-faint">
                          Just a phone number to log in
                        </p>
                      </div>
                    </>
                  ) : null}
                </>
              ) : (
                <>
                  <div className="mt-5 flex items-center justify-center gap-2">
                    <h1
                      id="location-gate-title"
                      className="text-xl font-semibold text-content"
                    >
                      {message.title}
                    </h1>
                  </div>
                  {message.body ? (
                    <p className="mt-2 max-w-xs text-sm leading-relaxed text-muted">
                      {message.body}
                    </p>
                  ) : null}
                  {message.action ? (
                    <button
                      type="button"
                      onClick={() => requestPosition()}
                      className="btn btn-primary mt-6 min-h-11 px-6 text-sm"
                    >
                      {message.action}
                    </button>
                  ) : null}
                  {pathname === "/" ? (
                    <div className="mt-6 flex flex-col items-center gap-1">
                      <p className="text-xs text-faint">
                        No card or payment required.
                      </p>
                      <p className="text-xs text-faint">
                        Just a phone number to log in
                      </p>
                    </div>
                  ) : null}
                </>
              )}
          </>
        </div>
      ) : null}
    </LocationContext.Provider>
  );
}
