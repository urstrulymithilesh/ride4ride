"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PersonGlyph } from "@/components/places/search-icons";
import { Avatar } from "@/components/profile/avatar";
import { createClient } from "@/lib/supabase/client";

interface DockAvatar {
  gender: "male" | "female" | null;
  name: string;
}

/**
 * Dock profile slot, linking to /account. Signed out: the person's
 * glyph. Signed in: the viewer's avatar in a hairline ring (brighter
 * ring + scale-up when active, like the active feed tabs). The
 * signed-in state comes from the browser session + the viewer's own
 * profile row (world-readable under RLS), refreshed on auth changes —
 * same client-fetch pattern as ChatBadge, no server fetch in layout.
 */
export function ProfileLink({ active = false }: { active?: boolean }) {
  const [avatar, setAvatar] = useState<DockAvatar | null>(null);

  useEffect(() => {
    let stopped = false;
    const supabase = createClient();

    const loadProfile = async (userId: string) => {
      const { data } = await supabase
        .from("profiles")
        .select("display_name, gender")
        .eq("id", userId)
        .maybeSingle();
      if (!stopped && data) {
        setAvatar({ gender: data.gender, name: data.display_name });
      }
    };

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        void loadProfile(session.user.id);
      } else if (!stopped) {
        setAvatar(null);
      }
    });

    return () => {
      stopped = true;
      subscription.unsubscribe();
    };
  }, []);

  return (
    <Link
      href="/account"
      aria-label="profile"
      aria-current={active ? "page" : undefined}
      className={`flex min-h-16 w-full min-w-0 items-center justify-center pt-2.5 pb-2.5 group transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:bg-white/10 active:text-white active:scale-[0.97] motion-reduce:active:scale-100 touch-manipulation ${
        active ? "text-white" : "text-white/40 hover:text-content"
      }`}
    >
      <span
        className={`flex transition-transform duration-200 ${
          active ? "scale-125 group-active:scale-[1.18]" : "scale-90 group-active:scale-[0.85]"
        }`}
      >
        {avatar ? (
          <span
            className={`flex items-center justify-center rounded-full border p-[2px] transition-colors ${
              active ? "border-white/60" : "border-hairline"
            }`}
          >
            <Avatar gender={avatar.gender} alt={avatar.name} size={34} />
          </span>
        ) : (
          <PersonGlyph height={18} />
        )}
      </span>
    </Link>
  );
}
