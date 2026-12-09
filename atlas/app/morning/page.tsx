import type { Metadata } from "next";
import Link from "next/link";
import MorningComparison from "./MorningComparison";
import "./morning.css";

export const metadata: Metadata = { title: "Morning commutes · StayKL" };

export default function Morning() {
  return (
    <main className="morning">
      <header className="morning-nav">
        <Link href="/" aria-label="StayKL rental atlas">
          <span className="morning-mark" aria-hidden="true" /> <strong>Stay<span>KL</span></strong>
        </Link>
        <Link href="/">← Rental atlas</Link>
      </header>
      <div className="morning-body">
        <p className="morning-date">KUALA LUMPUR · WED 9 DEC 2026 · MYT</p>
        <h1>Morning commutes</h1>
        <p className="morning-intro">See how leaving a few minutes earlier changes which rentals fit your commute.</p>
        <MorningComparison />
        <footer>
          The homes are fictional. Times use published service and modelled departures on frequency-based lines.
          Walking data © OpenStreetMap contributors.{" "}
          <a href="https://developer.data.gov.my/realtime-api/gtfs-static">Prasarana schedules</a>{" · "}
          <a href="https://www.openstreetmap.org/copyright">Street data</a>{" · "}
          <a href="/credits.html">Credits and source downloads</a>
        </footer>
      </div>
    </main>
  );
}
