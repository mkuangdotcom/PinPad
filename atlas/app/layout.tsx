import type { Metadata } from "next";
import "maplibre-gl/dist/maplibre-gl.css";
import "./atlas.css";

export const metadata: Metadata = {
  title: "StayKL · Rental atlas",
  description:
    "Explore Kuala Lumpur rentals by their walk to transit and commute to your destination.",
  icons: { icon: "/mark.svg" },
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
