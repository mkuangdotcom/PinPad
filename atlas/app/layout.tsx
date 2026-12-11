import type { Metadata } from "next";
import "maplibre-gl/dist/maplibre-gl.css";
import "./atlas.css";

export const metadata: Metadata = {
  title: "Pinpad · Kuala Lumpur rentals",
  description:
    "Explore Kuala Lumpur rentals by their walk to transit and commute to your destination.",
  icons: { icon: { url: "/pinpad.svg", type: "image/svg+xml", sizes: "any" } },
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
