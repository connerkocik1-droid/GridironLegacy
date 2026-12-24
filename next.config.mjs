/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    remotePatterns: [{ protocol: "https", hostname: "a.espncdn.com" }],
  },

  async rewrites() {
    return [
      // The league types and shares /Daily7. Routes are case-sensitive and two
      // folders differing only in case cannot both exist on a Mac, so the page
      // lives at /daily7 and the capital is served from it, address bar intact.
      { source: "/Daily7", destination: "/daily7" },
      // The GM is a self-contained page in public/assets/the-gm. Being under
      // /assets keeps its files out of the session proxy.
      { source: "/TheGM", destination: "/assets/the-gm/index.html" },
    ];
  },

  async headers() {
    return [
      {
        // The one file that must never be cached. A service worker held in a
        // CDN or a browser cache is a worker that cannot be replaced — the
        // fix for a bad one ships in the next sw.js, and only if the browser
        // is willing to go and look. Scope is the whole app, said explicitly
        // because the file sits in /public and could otherwise be read as
        // being scoped to it.
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
};

export default nextConfig;
