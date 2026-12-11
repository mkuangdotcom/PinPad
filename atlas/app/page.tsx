import { readPublicSnapshot, readRentalSources } from "../lib/snapshot";
import Atlas from "./Atlas";

export default function Page() {
  const snapshot = readPublicSnapshot();
  const rentals = readRentalSources();
  return (
    <Atlas
      sampleHomes={snapshot.homes}
      cutoff={snapshot.cutoff}
      sourcedHomes={rentals.homes}
      checkedAt={rentals.checkedAt}
    />
  );
}
