export const modes = ["MRT", "LRT", "MRL", "BRT", "bus", "feeder"];
export const captions = {
  MRL: "Monorail",
  bus: "City buses",
  feeder: "Feeder buses",
};
export function LineOptions({ lines }) {
  return (
    <>
      <option value="">All transit lines</option>
      {modes.map((mode) => (
        <optgroup key={mode} label={captions[mode] || mode}>
          {lines
            .filter((l) => l.category === mode)
            .map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
        </optgroup>
      ))}
    </>
  );
}
