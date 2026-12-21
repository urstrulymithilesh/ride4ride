"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import {
  PlaceAutocomplete,
  type PlaceOption,
} from "@/components/places/place-autocomplete";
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
  UsaMapSkeleton,
} from "@/components/ui/skeleton";

/**
 * Device location gate.
 *
 * ride4ride is location-first now: the map centers on the viewer and the
 * feed is sorted by distance. Device location is preferred; if the browser
 * blocks it, a manual city pick is available. Coordinates live only in
 * this provider and a persistent local cache — they are never sent to the
 * server, never put in a cookie, and never logged.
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
  const [manualOpen, setManualOpen] = useState(false);
  const [manualQuery, setManualQuery] = useState("");
  // True when the user picked a city by hand. A live GPS watch must not
  // override that choice — watching only follows the device fix.
  const [manual, setManual] = useState(false);
  const pathname = usePathname();

  const requestPosition = useCallback((silent = false) => {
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
        setStatus("granted");
      },
      (err) => {
        // A background refresh must not knock a cached user out of the app.
        if (silent) return;
        // 1 = PERMISSION_DENIED. Everything else is a device/position
        // failure, which is retryable and must not be framed as a denial.
        setStatus(err.code === err.PERMISSION_DENIED ? "denied" : "error");
      },
      {
        // City-level precision is plenty; high accuracy burns battery
        // and can time out indoors.
        enableHighAccuracy: false,
        timeout: 12_000,
        maximumAge: 5 * 60 * 1000,
      },
    );
  }, []);

  // A manually chosen city center. Persisted like a device fix, so the
  // next visit skips the permission gate entirely.
  const setManualLocation = useCallback((next: ViewerCoords) => {
    setCoords(next);
    writeCache(next);
    setManual(true);
    setStatus("granted");
    setManualOpen(false);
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
      // Browsers without it fall back to the explicit button.
      const permissions = navigator.permissions;
      if (!permissions?.query) {
        if (!cached) setStatus("prompt");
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
            setStatus("prompt");
          }
        })
        .catch(() => {
          if (live && !cached) setStatus("prompt");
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
    const id = navigator.geolocation.watchPosition(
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
      },
      () => {
        // A lost fix must not knock the user out: keep the last known
        // position and let the next fix correct it.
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
    prompt: {
      title: "Find rides near you",
      body: "ride4ride needs your location to center the map and sort rides by distance.",
      action: "Allow location",
    },
    denied: {
      title: "Location is blocked",
      body: "Allow location for this site in your browser settings, then try again. Or choose a city manually.",
      action: "Try again",
    },
    error: {
      title: "Couldn't get your location",
      body: "Turn on location services, check your connection, then try again.",
      action: "Try again",
    },
    unsupported: {
      title: "Location isn't available",
      body: "This browser can't share a location. Choose a city manually to continue.",
      action: null,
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
          className="reveal fixed inset-0 z-[100] flex flex-col items-center justify-center overflow-y-auto bg-app px-8 py-10 text-center"
        >
          {manualOpen ? (
            <>
              <h1
                id="location-gate-title"
                className="mt-5 text-xl font-semibold text-content"
              >
                Set your location
              </h1>
              <p className="mt-2 max-w-xs text-sm leading-relaxed text-muted">
                Search for your city or nearest airport. We&apos;ll use its
                approximate center and remember it on this device.
              </p>
              <div className="mt-5 w-full max-w-xs">
                <PlaceAutocomplete
                  value={manualQuery}
                  onValueChange={setManualQuery}
                  kind="all"
                  placeholder="City, University or Airport"
                  ariaLabel="City or airport"
                  surface="soft"
                  inputClassName="input placeholder:text-muted"
                  onPick={(place: PlaceOption) => {
                    if (
                      typeof place.lat === "number" &&
                      typeof place.lng === "number"
                    ) {
                      setManualLocation({
                        lat: place.lat,
                        lng: place.lng,
                        accuracy: null,
                      });
                    }
                  }}
                />
              </div>
              <button
                type="button"
                onClick={() => setManualOpen(false)}
                className="mt-4 text-xs font-medium text-muted underline decoration-1 underline-offset-4 hover:text-content"
              >
                Back
              </button>
            </>
          ) : (
            <>
              {/* Route-relevant skeleton while location resolves:
                  map on home, chat surfaces in chat, generic page
                  skeleton elsewhere — never the USA map off-home. */}
              {pathname === "/" ? (
                <UsaMapSkeleton className="w-[min(84vw,400px)]" />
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
                <h1 id="location-gate-title" className="sr-only">
                  {message.title}
                </h1>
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
                  {/* Manual city only once permission is actually refused
                      (denied) or impossible (unsupported: insecure origin /
                      no geolocation API). While checking or before the
                      prompt is answered there is no escape button — the
                      browser's own allow/deny choice comes first. */}
                  {gateStatus === "denied" || gateStatus === "unsupported" ? (
                    <button
                      type="button"
                      onClick={() => setManualOpen(true)}
                      className="mt-4 text-xs font-medium text-muted underline decoration-1 underline-offset-4 hover:text-content"
                    >
                      Choose a city instead
                    </button>
                  ) : null}
                </>
              )}
            </>
          )}
        </div>
      ) : null}
    </LocationContext.Provider>
  );
}
