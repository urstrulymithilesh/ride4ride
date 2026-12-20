"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { CHAT_BUCKET } from "@/lib/chat";

/**
 * Renders a chat image from a PRIVATE storage path by minting a short-lived
 * signed URL. Storage RLS only lets participants create the URL, so images
 * stay as private as the conversation.
 *
 * Tap opens a full-screen lightbox (native <dialog>: Escape/backdrop by
 * default, focus trapped by the platform). The large view reuses the same
 * signed URL — no second mint, no wider exposure.
 */
export function ChatImage({ path }: { path: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const mintedAtRef = useRef(0);

  useEffect(() => {
    let active = true;
    const supabase = createClient();
    const mint = () => {
      supabase.storage
        .from(CHAT_BUCKET)
        .createSignedUrl(path, 3600)
        .then(({ data, error }) => {
          if (!active) return;
          if (error || !data) setFailed(true);
          else {
            setFailed(false);
            mintedAtRef.current = Date.now();
            setUrl(data.signedUrl);
          }
        });
    };
    mint();
    // Signed URLs live 1h: a thread left open past that would show
    // broken images on scroll-back. Re-mint when the tab returns to
    // view with a nearly-expired URL.
    const onVisible = () => {
      if (
        document.visibilityState === "visible" &&
        mintedAtRef.current > 0 &&
        Date.now() - mintedAtRef.current > 50 * 60 * 1000
      ) {
        mint();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [path]);

  if (failed) {
    return (
      <div className="flex h-40 w-full items-center justify-center rounded-xl border border-hairline bg-app text-xs text-faint">
        Image unavailable
      </div>
    );
  }

  if (!url) {
    return (
      <div className="skeleton h-40 w-full rounded-xl border border-hairline" aria-hidden="true" />
    );
  }

  const open = () => dialogRef.current?.showModal();
  const close = () => dialogRef.current?.close();

  return (
    <>
      <button
        type="button"
        onClick={open}
        aria-label="View image full screen"
        className="block cursor-zoom-in"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={url}
          alt="Shared image"
          className="h-auto w-full max-w-[240px] rounded-xl"
        />
      </button>
      <dialog
        ref={dialogRef}
        onClick={(e) => {
          if (e.target === e.currentTarget) close();
        }}
        className="m-auto max-h-[100dvh] w-full max-w-[480px] border-0 bg-transparent p-0 backdrop:bg-black/90"
        aria-label="Shared image, full screen"
      >
        <div className="flex flex-col items-center gap-3 p-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={url}
            alt="Shared image"
            className="max-h-[85dvh] w-auto max-w-full rounded-xl object-contain"
          />
          <button
            type="button"
            onClick={close}
            className="btn btn-secondary px-5"
            autoFocus
          >
            Close
          </button>
        </div>
      </dialog>
    </>
  );
}
