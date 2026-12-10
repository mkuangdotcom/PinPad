import { DEFAULT_OFFICE } from "../../lib/office";
import { destinations } from "./places";

export const morningPlaces = [
  { ...destinations.find(p => p.name === "Petronas Twin Towers")!, id: "klcc", name: "KLCC · Petronas Twin Towers" },
  { ...destinations.find(p => p.name === "KL Sentral")!, id: "kl-sentral", name: "KL Sentral" },
  { ...DEFAULT_OFFICE, id: "bandar-utama", name: "Bandar Utama · First Avenue" },
];
