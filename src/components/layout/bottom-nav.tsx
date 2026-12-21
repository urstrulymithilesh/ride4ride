"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { QuickPost, POST_DRAFT_KEY } from "@/components/rides/quick-post";
import type { PostDraft } from "@/components/rides/quick-post";
import { ProfileLink } from "@/components/layout/profile-link";
import { ChatBadge } from "@/components/chat/chat-badge";
import { OPEN_POST_EVENT } from "@/components/rides/empty-post-cta";
import { ChatIcon } from "@/components/places/search-icons";
import { RECENTER_EVENT } from "@/components/places/search-form";
import { useViewerLocation } from "@/components/location/location-context";
import { CAR_GLYPH_PATH } from "@/lib/marker-art";
import { HailPersonIcon } from "@/components/places/search-icons";

function SmileyCarIcon() {
  return (
    <svg
      width="28"
      height="20"
      viewBox="113 26 593 424"
      fill="none"
      aria-hidden="true"
    >
      <path
        fill="currentColor"
        fillRule="evenodd"
        d={CAR_GLYPH_PATH}
      />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg
      width="28"
      height="28"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </svg>
  );
}

/**
 * Dock visibility gate + profile-slot active state. One place: feeds,
 * chat list, account.
 */
function isProfilePath(pathname: string): boolean {
  return pathname === "/account";
}

/**
 * Floating pinned bottom nav: a solid-black pill (1px hairline
 * stroke) divided into four equal quarters (grid-cols-4) — hail |
 * car | chats | profile — hovering 4px above the bottom edge
 * (plus safe-area) with 12px side gutters. Each quarter cell is the
 * full tap target and carries its own press feedback (wash, brighten,
 * compress on the cell, icon compression relative to its state).
 * Cells are min-h-16 with symmetric 10px top/bottom padding so each
 * icon (1.25x active) sits centered with equal space above and
 * below. The + post button floats top-right above the bar, recenter
 * top-left. Tabs preserve every other search param (mirroring the
 * page's hrefWith defaults), so switching type never clears filters.
 */
function FeedDock() {
  const { coords } = useViewerLocation();
  const sp = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const dockRef = useRef<HTMLDivElement>(null);

  // Keep the dock (and the + button inside it) pinned to the layout
  // viewport's bottom edge while searching/typing. Sticky/fixed
  // bottom chrome otherwise rides up with the visual viewport when
  // the keyboard opens (iOS) — measure the dock's rendered bottom
  // and counter-transform it back to the layout bottom (minus at
  // most a 56px browser-toolbar allowance), per visualViewport
  // event, so it never visibly moves.
  useEffect(() => {
    const vv = window.visualViewport;
    const el = dockRef.current;
    if (!vv || !el) return;
    let ty = 0;
    const apply = () => {
      if (el.getClientRects().length === 0) return;
      const overlap = window.innerHeight - vv.height - vv.offsetTop;
      const allowance = Math.min(56, Math.max(0, overlap));
      const desired = window.innerHeight - vv.offsetTop - allowance;
      const dy = desired - el.getBoundingClientRect().bottom;
      if (Math.abs(dy) > 0.5) {
        ty += dy;
        el.style.transform = ty ? `translateY(${ty}px)` : "";
      }
    };
    apply();
    vv.addEventListener("resize", apply);
    vv.addEventListener("scroll", apply);
    window.addEventListener("resize", apply);
    return () => {
      vv.removeEventListener("resize", apply);
      vv.removeEventListener("scroll", apply);
      window.removeEventListener("resize", apply);
      el.style.transform = "";
    };
  }, []);

  // Feed-only auto-refresh, aligned to the wall clock (:00 and :30 of
  // every minute — 2,880 refreshes a day). The camera stash keeps the
  // refresh from yanking the viewport (see RidesMap landing); the stash
  // is dropped on tab switch so each tab keeps its own landing view.
  useEffect(() => {
    if (pathname !== "/" && pathname !== "/rides") return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      timer = setTimeout(
        () => {
          try {
            const w = window as unknown as {
              __r4rMap?: {
                getCenter: () => { toArray: () => [number, number] };
                getZoom: () => number;
              };
              __r4rViewport?: {
                center: [number, number];
                zoom: number;
                at: number;
              };
            };
            const m = w.__r4rMap;
            if (m)
              w.__r4rViewport = {
                center: m.getCenter().toArray(),
                zoom: m.getZoom(),
                at: Date.now(),
              };
          } catch {
            // Map not ready — refresh anyway.
          }
          router.refresh();
          schedule();
        },
        30000 - (Date.now() % 30000),
      );
    };
    schedule();
    return () => {
      if (timer) clearTimeout(timer);
      try {
        delete (window as unknown as { __r4rViewport?: unknown })
          .__r4rViewport;
      } catch {
        // ignore
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // Post-login draft restore: a signed-out submit saves the draft and
  // bounces through sign-in; landing back here reopens the popup at the
  // confirm step. Reads storage in a post-hydration microtask — the draft
  // exists only client-side, so render-time reads desync the server HTML
  // and leave attributes React won't patch. Clearing (X, success,
  // terminal error) removes it.
  const [postDraft, setPostDraft] = useState<PostDraft | null>(null);
  const [postOpen, setPostOpen] = useState(false);
  useEffect(() => {
    let live = true;
    Promise.resolve().then(() => {
      if (!live) return;
      try {
        const raw = localStorage.getItem(POST_DRAFT_KEY);
        if (raw) {
          setPostDraft(JSON.parse(raw) as PostDraft);
          setPostOpen(true);
        }
      } catch {
        // Corrupt draft: drop it rather than crash the dock.
        try {
          localStorage.removeItem(POST_DRAFT_KEY);
        } catch {
          // ignore
        }
      }
    });
    return () => {
      live = false;
    };
  }, [pathname]);

  const closePost = () => {
    try {
      localStorage.removeItem(POST_DRAFT_KEY);
    } catch {
      // ignore
    }
    setPostDraft(null);
    setPostOpen(false);
  };

  // The empty-feed "be the first to post one" button lives in a server
  // component, so it can't flip this state directly — it fires an event
  // and the dock opens the popup in place. setState runs in the event
  // callback, not the effect body.
  useEffect(() => {
    const open = () => setPostOpen(true);
    window.addEventListener(OPEN_POST_EVENT, open);
    return () => window.removeEventListener(OPEN_POST_EVENT, open);
  }, []);

  // The tab IS the route: hail lives at /, cars at /rides. Filters carry
  // over; the dead ?type= scheme is stripped, never written. Tabs only
  // light up on the feeds — everywhere else (profile, chat) nothing is
  // current, so hail doesn't falsely highlight.
  const isOffer = pathname === "/rides";
  const isFeed = pathname === "/" || pathname === "/rides";
  // On the messages page neither ride tab is active — chats is.
  const isMessages = pathname === "/chat";
  const tab = (value: "get" | "offer", label: React.ReactNode, name: string) => {
    const isActive = isFeed && !isMessages && (value === "offer") === isOffer;
    const params = new URLSearchParams(sp.toString());
    // Auth-flow and legacy params must not leak into feed links when the
    // dock renders off-feed (sign-in carries ?redirectTo=).
    params.delete("redirectTo");
    params.delete("type");
    const qs = params.toString();
    const href = value === "offer" ? "/rides" : "/";
    return (
      <Link
        href={qs ? `${href}?${qs}` : href}
        aria-current={isActive ? "page" : undefined}
        aria-label={name}
        className={`flex min-h-16 w-full min-w-0 items-center justify-center pt-2.5 pb-2.5 group transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:bg-white/10 active:text-white active:scale-[0.97] motion-reduce:active:scale-100 touch-manipulation [text-shadow:0_1px_2px_rgba(0,0,0,0.6)] ${
          isActive ? "text-white" : "text-white/40 hover:text-content"
        }`}
      >
        <span
          className={`flex transition-transform duration-200 ${isActive ? "scale-125 group-active:scale-[1.18]" : "scale-90 group-active:scale-[0.85]"}`}
        >
          {label}
        </span>
      </Link>
    );
  };

  return (
    <>
      {/* Dock stands down while the post form is open: the card has its
          own X and Back nav, so the dock would only duplicate them.
          In-flow sticky footer at the shell's end (the shell is a
          min-h-100dvh flex column with #main flex-1 above it), floating
          4px above the bottom edge (plus safe-area) with 12px side
          gutters — pinned via the sticky offset, so it never jumps
          when the keyboard opens while searching. The offset carries
          the safe-area inset on notched devices. */}
      <div
        ref={dockRef}
        className={`sticky bottom-0 z-[var(--z-chrome)] mx-auto w-full max-w-[480px] px-3 pb-[calc(4px+env(safe-area-inset-bottom,0px))] ${postOpen ? "hidden" : ""}`}
      >
        {/* Recenter belongs to the hail map only; /rides is a list
            board with no map to recenter. Stacked directly above the
            + button, centred on it (51px from the right edge of the
            column) with a 24px gap: + top sits 87px above the dock top,
            so the 38px visual starts 149px above it. The hit area is
            44px (the wrapper/button below, centre unchanged) so the tap
            target meets the 44px guideline without growing the circle. */}
        {pathname === "/" ? (
          <span
            data-recenter
            style={{ top: "-152px" }}
            className="absolute right-[29px] z-[var(--z-chat)] flex h-11 w-11 items-center justify-center"
          >
            <button
              type="button"
              onClick={() => {
                // Drop any pin selection first: the sheet closes and the
                // hidden pins return before the camera flies home.
                window.dispatchEvent(new Event(RECENTER_EVENT));
                const map = (
                window as unknown as {
                  __r4rMap?: {
                    flyTo: (opts: {
                      center: [number, number];
                      zoom: number;
                      bearing?: number;
                      essential: boolean;
                    }) => void;
                  };
                }
              ).__r4rMap;
              if (!coords || !map) return;
              const raw = getComputedStyle(
                document.documentElement,
              ).getPropertyValue("--r4r-min-zoom");
              const n = parseFloat(raw);
              map.flyTo({
                center: [coords.lng, coords.lat],
                zoom: Number.isFinite(n) ? n : 10,
                // Recenter also squares the compass: north up again, no
                // matter how the map was spun.
                bearing: 0,
                essential:
                  typeof window !== "undefined" &&
                  window.matchMedia("(prefers-reduced-motion: reduce)")
                    .matches
                    ? false
                    : true,
              });
            }}
            aria-label="Recenter map on my location"
            className="flex h-11 w-11 items-center justify-center rounded-full text-white transition-transform duration-150 active:scale-95"
          >
            <span className="glass-dark flex h-[38px] w-[38px] items-center justify-center rounded-full border border-white/15 opacity-85">
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="currentColor"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M20.2 2.8Q21.5 2.3 21 3.6L12.9 20.6Q12.4 21.4 12 20.6V12.4Q12 11.9 11.5 11.9H3.4Q2.6 11.9 2.6 11.1V10.9Q2.6 10.4 3.2 10.2Z" transform="translate(-0.05 0.55)" />
            </svg>
            </span>
            </button>
          </span>
        ) : null}
        {/* Post button sits where recenter used to be (top-right above
            the dock), centered on the old recenter spot: 51px from the
            right edge, center 51px above the dock top. Feeds only —
            posting starts from the ride boards, not chat/account. */}
        {isFeed ? (
        <span
          style={{ top: "-87px" }}
          className="absolute right-[15px] z-[var(--z-chat)] flex items-center justify-center"
        >
          <button
            type="button"
            onClick={() => (postOpen ? closePost() : setPostOpen(true))}
            aria-label={postOpen ? "Close" : "Post a ride"}
            aria-expanded={postOpen}
            aria-haspopup="dialog"
            className="glass-dark r4r-plus-pulse flex h-[72px] w-[72px] items-center justify-center rounded-full border border-white/15 opacity-85 text-white transition-transform duration-150 active:scale-95"
          >
            <span
              aria-hidden="true"
              className={`flex transition-transform duration-200 ${postOpen ? "rotate-45" : ""}`}
            >
              <PlusIcon />
            </span>
          </button>
        </span>
        ) : null}
        <nav
          aria-label="Ride type"
          className="glass-dark relative grid grid-cols-4 overflow-hidden rounded-[20px] border border-white/15 opacity-85"
        >
          {tab("get", <HailPersonIcon />, "Need ride")}
          {tab("offer", <SmileyCarIcon />, "Ride available")}
          <Link
            href="/chat"
            aria-label="Chats"
            aria-current={isMessages ? "page" : undefined}
            className={`relative flex min-h-16 w-full min-w-0 items-center justify-center pt-2.5 pb-2.5 group transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:bg-white/10 active:text-white active:scale-[0.97] motion-reduce:active:scale-100 touch-manipulation ${
              isMessages ? "text-white" : "text-white/40 hover:text-content"
            }`}
          >
            <span
              className={`flex transition-transform duration-200 ${
                isMessages
                  ? "scale-125 group-active:scale-[1.18]"
                  : "scale-90 group-active:scale-[0.85]"
              }`}
            >
              <ChatIcon />
            </span>
            <ChatBadge />
          </Link>
          <ProfileLink active={isProfilePath(pathname)} />
        </nav>
      </div>
      {postOpen ? (
        <QuickPost
          key={postDraft ? "draft" : "new"}
          initialDraft={postDraft}
          onDone={closePost}
          onClose={closePost}
        />
      ) : null}
    </>
  );
}

function BottomNavInner() {
  const pathname = usePathname();

  // The dock lives on the two feed routes, the chat list, and profiles.
  // Everything else — settings, legal, auth, threads — keeps its own
  // chrome (usually a top-left back button) instead.
  const showDock =
    pathname === "/" ||
    pathname === "/rides" ||
    pathname === "/chat" ||
    isProfilePath(pathname);

  // Dock pages drop #main's bottom reserve (globals.css): the dock
  // is an in-flow sticky footer taking its own height now.
  useEffect(() => {
    document.body.classList.toggle("r4r-has-dock", showDock);
    return () => {
      document.body.classList.remove("r4r-has-dock");
    };
  }, [showDock]);

  if (!showDock) {
    return null;
  }

  return <FeedDock />;
}

/**
 * Bottom chrome: floating pinned black pill on the feeds, the chat
 * list, and the account page — hail | car | chats | profile in equal
 * quarters, with + floating top-right and recenter above it.
 * Everywhere else the page owns a top-left back button instead.
 */
export function BottomNav() {
  return (
    <Suspense fallback={null}>
      <BottomNavInner />
    </Suspense>
  );
}
