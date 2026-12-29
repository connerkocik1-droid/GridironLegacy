import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { Saira } from "next/font/google";
import { currentManager } from "@/lib/session";
import { playoffModeOn } from "@/lib/playoff-mode";
import AddToHomeScreen from "@/components/AddToHomeScreen";
import AmbientGlow from "@/components/AmbientGlow";
import BigMomentLayer from "@/components/BigMomentLayer";
import LaunchScreen from "@/components/LaunchScreen";
import OfflineBar from "@/components/OfflineBar";
import PullToRefresh from "@/components/PullToRefresh";
import ServiceWorker from "@/components/ServiceWorker";
import RetroLayer from "@/components/RetroLayer";
import PlayerSheet from "@/components/PlayerSheet";
import { PlayoffMode } from "@/components/PlayoffMode";
import TabBar from "@/components/TabBar";
import ViceBackdrop from "@/components/ViceBackdrop";
import ViceLayer from "@/components/ViceLayer";
import RecapReplay from "@/components/RecapReplay";
import { VICE_PREPAINT } from "@/lib/vice-window";
import "./nocturne.css";
// The palette, before anything that names it.
import "./theme.css";
import "./globals.css";
import "./look.css";

/**
 * Self-hosted at build time, so the page does not depend on the Google Fonts
 * CDN being reachable.
 *
 * As a variable rather than a class: nocturne.css sets a font-family on the
 * body, which would override a class on <html>.
 */
const saira = Saira({
  subsets: ["latin"],
  // The width axis is what lets a name, a position and a score share one line.
  axes: ["wdth"],
  display: "swap",
  variable: "--font-saira",
});

export const metadata: Metadata = {
  title: "Pylon Fantasy",
  description: "A dynasty fantasy football league.",

  /**
   * The half of the home-screen app that the manifest cannot do.
   *
   * iOS reads the manifest for the icon and the name but still decides whether
   * to hide Safari's chrome from these tags, so both halves are needed:
   * without them, adding the site to a home screen gives a bookmark that opens
   * in Safari with the address bar exactly where it was.
   */
  appleWebApp: {
    capable: true,
    title: "Pylon",
    // The status bar becomes part of the page rather than a black strip above
    // it, which is why the layout below pads for the notch.
    statusBarStyle: "black-translucent",
  },

  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    // iOS does not read the manifest for this. With no apple-touch-icon it
    // puts a screenshot of the page on the home screen instead.
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
};

/**
 * The window the app is drawn into.
 *
 * `viewportFit: "cover"` lets the page reach under the notch and the home
 * indicator — which is what makes a standalone launch look like an app rather
 * than a page in a smaller box — and is only safe because the layout pads
 * itself back out with the safe-area insets.
 */
/**
 * Every iPhone still in use, portrait: [css width, css height, pixel ratio].
 *
 * The same list as scripts/icons/build-launch.mjs, which writes a file for
 * each — they have to agree, and the script's comments say which handset each
 * row is. Landscape is left out on purpose: this app is used one-handed, and a
 * landscape launch is rare enough not to be worth doubling the file count for.
 */
const LAUNCH_SCREENS: [number, number, number][] = [
  [320, 568, 2],
  [375, 667, 2],
  [414, 736, 3],
  [375, 812, 3],
  [414, 896, 2],
  [414, 896, 3],
  [390, 844, 3],
  [428, 926, 3],
  [393, 852, 3],
  [430, 932, 3],
  [402, 874, 3],
  [440, 956, 3],
];

export const viewport: Viewport = {
  // Written out: a meta tag is read by the OS and cannot resolve a token.
  themeColor: "#0b2a33",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Who is signed in, decided here from the cookie rather than by a request
  // the browser has to make and might not get an answer to. The bottom
  // navigation is the one piece of chrome that must never be missing, and
  // asking the server that already read the session costs nothing this render
  // was not already paying — see TabBar for what it cost not to.
  const manager = await currentManager();
  // And whether the league is in its playoffs, for the same reason: which tabs
  // there are must be right on the first frame.
  const playoffs = await playoffModeOn(manager?.league_id);
  return (
    // suppressHydrationWarning because the script below sets the 16-bit skin on
    // this element before React hydrates. This element only, not the tree.
    <html lang="en" className={saira.variable} suppressHydrationWarning>
      <head>
        {/* Which skin, before the first pixel, so a reload does not flash the
            other one. next/script rather than a bare <script>: React hoists and
            drops an inline script written into the head of a layout. */}
        <Script id="pylon-skin" strategy="beforeInteractive">
          {"(function(){var d=document.documentElement;" +
            // Sixteen-bit mode. Session-only, so a reload keeps it and a cold
            // launch is modern.
            // See retro.ts. Its fonts are self-hosted @font-face rules, which
            // the browser fetches only once something is drawn in them.
            'try{if(sessionStorage.getItem("pylon:retro")==="1")d.dataset.retro="1";}catch(e){}' +
            // Vice City Fantasy, on for everybody until its window closes,
            // under sixteen-bit. See vice.ts.
            VICE_PREPAINT +
            "})()"}
        </Script>

        {/* What iOS shows while a home-screen launch is starting.
            
            Not part of the Metadata API, which has no field for these, so they
            are rendered here and React hoists them into the head.
            
            iOS matches on the exact screen and ignores anything that is not
            it — no scaling, no nearest fit — so there is one file per handset
            rather than one file. scripts/icons/build-launch.mjs writes them
            and lists which phone each one is for. */}
        {LAUNCH_SCREENS.map(([w, h, dpr]) => (
          <link
            key={`${w}x${h}@${dpr}`}
            rel="apple-touch-startup-image"
            media={`(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${dpr}) and (orientation: portrait)`}
            href={`/icons/launch/launch-${w}x${h}@${dpr}x.png`}
          />
        ))}
      </head>
      <body>
        {/* The three blurred glows every liquid-glass panel sits over.
            First in the body (so later siblings paint over it in normal
            flow) and fixed, so it never scrolls or re-mounts with the
            route. Pages that have adopted the glass look drop their own
            single-glow background and let this show through; pages that
            have not keep their own opaque background on top of it,
            unchanged. */}
        <AmbientGlow />
        {/* Vice City Fantasy's sky, sun, grid and palms, in the glows' place.
            Markup with no script, shown only by the stylesheet while the root
            carries data-vice, so it is there on the first frame and inert
            once the window has closed. */}
        <ViceBackdrop />
        {/* Next, so it is still painted before anything else and there is no
            frame of empty page between the OS splash and this. */}
        <LaunchScreen />
        {/* Above the page rather than inside it, because the gesture belongs
            to the app and not to whichever board happens to be on screen.
            Renders nothing on a pointer that cannot touch. */}
        <PullToRefresh />
        <PlayoffMode on={playoffs}>
        {children}
        {/* The three places, within a thumb's reach. Phones only — a desktop
            has the same links across the top of the page, and two navigations
            are worse than one wherever they are. */}
        <TabBar signedIn={manager != null} />
        {/* Touchdowns and score marks, over any of The League's screens. */}
        <BigMomentLayer />
        </PlayoffMode>
        {/* Renders nothing at all except in mobile Safari, to somebody who has
            not already installed it and has not said no. */}
        <AddToHomeScreen />
        {/* Says so when the numbers on screen came out of the worker's cache
            rather than off the wire. Nothing at all when online. */}
        <OfflineBar />

        {/* Sixteen-bit mode's overlays and its pixel filter. Above the router
            rather than inside a page, so the scanlines and the cues belong to
            the screen and do not remount with every tab. */}
        <RetroLayer />
        {/* The Vice skin's tab tear and its two banners. */}
        <ViceLayer />
        {/* The week recap, replayed from the avatar menu over any page. */}
        <RecapReplay />
        {/* The player card a name opens on any screen. One for the app, above
            the router, so it slides over whatever page is there. */}
        <PlayerSheet />
        {/* Installs the offline worker, in production builds only. */}
        <ServiceWorker />
      </body>
    </html>
  );
}
