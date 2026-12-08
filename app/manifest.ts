import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    // Matches the id Chrome already derives from start_url, so existing
    // installs keep their identity instead of being treated as a new app.
    id: "/",
    name: "Sama",
    short_name: "Sama",
    description: "Find and book outdoor trips in the Philippines, and keep all your bookings in one place.",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#1a5c38",
    icons: [
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/sama-badge.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        // Full-bleed copy of the badge: the transparent rounded corners are
        // filled with the badge green so Android's mask shapes show no gaps.
        // The mark already sits inside the central 80% safe zone.
        src: "/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
