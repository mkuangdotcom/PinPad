import { surfaceFromSeeds } from "../../lib/travelTime";

self.onmessage = ({ data }) => {
  const { grid, values } = surfaceFromSeeds(data.seeds, data.maxMinutes, true);
  self.postMessage({ grid, values }, { transfer: [values.buffer] });
};
