import type { Metadata, Viewport } from "next";
import { Montserrat } from "next/font/google";
import "./globals.css";
import { BottomNav } from "@/components/layout/bottom-nav";
import { MapCredit } from "@/components/rides/map-credit";
import { RouteRailSync } from "@/components/rides/route-rail-sync";
import { LocationProvider } from "@/components/location/location-provider";
import { VisualEditorWrapper } from "@/components/dev/visual-editor-wrapper";

// Geometric sans for the whole site, normal + italic.
const mono = Montserrat({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  style: ["normal", "italic"],
});

export const metadata: Metadata = {
  title: {
    default: "ride4ride",
    template: "%s · ride4ride",
  },
  description: "Ride-sharing for the student community.",
};

// viewport-fit=cover is required for env(safe-area-inset-*) to take effect.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#000000",
  viewportFit: "cover",
  colorScheme: "dark",
  // overlays-content: the keyboard overlays the page instead of
  // resizing the layout viewport, so bottom chrome/board heights
  // stay put while searching/typing (resizes-content made the
  // fixed dock jump above the keyboard).
  interactiveWidget: "overlays-content",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${mono.variable} h-full antialiased`}
    >
      <body className="min-h-full">
        <LocationProvider>
          <div className="app-shell">
            <a
              href="#main"
              className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:text-black"
            >
              Skip to content
            </a>
            <MapCredit />
            <div id="main" className="relative flex flex-1 flex-col">
              {children}
            </div>
            <BottomNav />
          </div>
        </LocationProvider>
        <VisualEditorWrapper />
        <RouteRailSync />
      </body>
    </html>
  );
}
