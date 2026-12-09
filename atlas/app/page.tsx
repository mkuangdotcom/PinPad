import { readPublicSnapshot } from "../lib/snapshot";
import Atlas from "./Atlas";

export default function Page() {
  const snapshot = readPublicSnapshot();
  return <Atlas homes={snapshot.homes} cutoff={snapshot.cutoff} />;
}
