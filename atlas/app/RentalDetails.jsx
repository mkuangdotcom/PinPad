import Image from "next/image";
import { useRef, useState } from "react";
import { Icon } from "./Icon";
import { isBusRide, money, minutes } from "../lib/model";
import { tidy } from "../lib/places";
import { modeName } from "../lib/map-style";

export function accessTitle(access) {
  const mode = access.line.category === "bus" || access.line.category === "feeder"
    ? access.line.shortName
    : modeName(access.line.category);
  const station = tidy(access.station.name) + " · " + mode;
  return access.entrance ? station + " · Entrance " + access.entrance.ref : station;
}
export function accessMinutes(access) {
  return (access.entrance ? access.min.toFixed(1) : minutes(access.min)) + " min est.";
}
export function Photo({ src, width = 72, height = 72, className = "", alt = "" }) {
  return (
    <Image
      unoptimized
      width={width}
      height={height}
      className={className}
      src={"/" + src}
      alt={alt}
      draggable={false}
    />
  );
}
function RentalPhotos({ home }) {
  const [active, setActive] = useState(0);
  const track = useRef(null);
  const photos = [...new Set([home.photo, ...(home.photos ?? [])])];

  if (photos.length === 1) {
    return <Photo className="sheetPhoto" src={home.photo} width={450} height={230} alt={home.name} />;
  }

  return (
    <div role="group" aria-label="Rental photos">
      <div
        className="sheetPhotoTrack"
        ref={track}
        onScroll={(event) => {
          const { scrollLeft, clientWidth } = event.currentTarget;
          setActive(Math.round(scrollLeft / clientWidth));
        }}
      >
        {photos.map((photo, index) => (
          <div className="sheetSlide" key={photo} aria-hidden={index !== active}>
            <Photo
              className="sheetPhoto"
              src={photo}
              width={450}
              height={230}
              alt={`${home.name}, photo ${index + 1} of ${photos.length}`}
            />
          </div>
        ))}
      </div>
      <div className="sheetPhotoDots">
        {photos.map((photo, index) => (
          <button
            key={photo}
            type="button"
            aria-label={`Photo ${index + 1} of ${photos.length}`}
            aria-current={index === active ? "true" : undefined}
            onClick={() => {
              const gallery = track.current;
              gallery.scrollTo({ left: index * gallery.clientWidth });
            }}
          />
        ))}
      </div>
    </div>
  );
}
export function TripPreview({ result, lines, onTrip, onClose }) {
  const { home, trip } = result;
  const line = lines.get(trip.legs.find((l) => l.type === "ride")?.route);
  return (
    <div id="preview">
      <article className="ticket" aria-label="Selected rental preview">
        <div className="ticketTop">
          <span>Selected rental</span>
          <button aria-label="Close listing preview" onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        <div className="ticketMain">
          <Photo src={home.photo} />
          <div>
            <h3>{home.name}</h3>
            <p>
              {home.area} · {home.type}
            </p>
            <strong>
              {money(home.price)} <small>/ month</small>
            </strong>
          </div>
          <div className="dotBlock">
            <strong className="ticketMinutes">{minutes(trip.totalMin)}</strong>
            <span className="dotTitle">MINUTES</span>
          </div>
        </div>
        <div className="ticketFoot">
          <span>
            <Icon name={line ? (isBusRide(line) ? "bus" : "train") : "walk"} />
            {line?.name || "Walk to destination"}
          </span>
          <button onClick={onTrip}>
            View trip <Icon name="arrow" />
          </button>
        </div>
      </article>
    </div>
  );
}
function tripRows(data, home, trip, destination) {
  const rows = [];
  if (!trip.boardStationId)
    return [
      {
        title: "Walk to " + destination.name,
        description: "Estimated direct walk",
        icon: "walk",
        time: minutes(trip.totalMin),
      },
    ];
  const firstWalk = data.walks.get(home.id)?.find((w) => w.ids.includes(trip.boardStationId));
  for (const [i, leg] of trip.legs.entries()) {
    if (i === 1)
      rows.push({
        title: "Board at " + tidy(trip.boardStationName),
        description: "Estimated boarding wait",
        icon: "clock",
        time:
          data.graph.headwayMin(data.graph.nodes[trip.boardStationId].route) /
          2,
      });
    if (leg.type === "ride") {
      const line = data.lines.get(leg.route);
      rows.push({
        title: line?.name || leg.route,
        description: tidy(leg.from) + " → " + tidy(leg.to),
        icon: isBusRide(line) ? "bus" : "train",
        time: leg.minutes,
      });
    } else if (leg.type === "xfer") {
      rows.push({
        title: "Transfer to " + tidy(leg.to),
        description: "Walk and estimated wait",
        icon: "route",
        time: leg.minutes,
      });
    } else {
      const entrance = i === 0 ? firstWalk?.entrance : null;
      const endpoint = leg.to ? tidy(leg.to) : destination.name;
      const description = i === 0 && trip.walkRouted
        ? (firstWalk?.entranceUnverified ? "Station-centre estimate · Entrance access unverified" : "Street-routed walk")
        : "Estimated walk";
      rows.push({
        title: "Walk to " + endpoint + (entrance ? " MRT Entrance " + entrance.ref : ""),
        description: entrance
          ? accessMinutes(firstWalk) + " · " + formatMetres(firstWalk.metres) +
            " to the entrance. Allow extra time inside the station."
          : description,
        icon: "walk",
        time: leg.minutes,
      });
    }
  }
  // Allocate whole minutes by largest remainder so displayed legs match the total.
  const whole = rows.map((l) => Math.floor(l.time));
  const remaining = minutes(trip.totalMin) - whole.reduce((a, b) => a + b, 0);
  const order = rows
    .map((_, i) => i)
    .sort((a, b) => rows[b].time - whole[b] - (rows[a].time - whole[a]));
  for (const i of order.slice(0, Math.max(0, remaining))) whole[i]++;
  return rows.map((l, i) => ({ ...l, time: whole[i] }));
}
const formatMetres = (metres) => Math.round(metres).toLocaleString("en-MY") + " m";

export function TripSheet({
  data,
  result,
  destination,
  accessOnly,
  browseButton,
  onAccess,
  onBrowse,
  onSearch,
}) {
  const { home, trip, access } = result;
  return (
    <div id="sheet">
      <div className="tripNav">
        <button ref={browseButton} onClick={onBrowse}>
          <Icon name="back" />
          Browse rentals
        </button>
      </div>
      <RentalPhotos key={home.id} home={home} />
      <div className="sheetInner">
        <h1 className="sheetTitle">{home.name}</h1>
        <div className="areaSpecs">
          {home.area} · {home.type}
        </div>
        <div className="sheetPrice">
          {money(home.price)} <small>/ month</small>
        </div>
        {access && (
          <div className="accessPanel">
            <small>STATION ACCESS</small>
            <strong>
              <Icon name="walk" />
              {accessTitle(access)}
            </strong>
            <p>
              {accessMinutes(access)} · {formatMetres(access.metres)} ·{" "}
              {access.entrance
                ? "Street route to entrance"
                : access.entranceUnverified
                  ? "Station-centre estimate"
                  : access.routed ? "Street route" : "Distance estimate"}
            </p>
            {access.entranceUnverified && <p>Entrance access unverified</p>}
            <button aria-pressed={accessOnly} onClick={onAccess}>
              {accessOnly ? "Show full commute" : access.entranceUnverified ? "Show station estimate" : "Show station walk"}{" "}
              <Icon name="arrow" />
            </button>
          </div>
        )}
        <div className="tripTotal">
          <strong className="ticketMinutes">{minutes(trip.totalMin)}</strong>
          <p>
            <strong>minutes door to door</strong>To {destination.name}
          </p>
        </div>
        <small className="tripKicker">ESTIMATED COMMUTE</small>
        <div className="legs">
          {tripRows(data, home, trip, destination).map((l, i) => (
            <div className="sheetLeg" key={i}>
              <span className="legIcon">
                <Icon name={l.icon} />
              </span>
              <span>
                <strong>{l.title}</strong>
                <small>{l.description}</small>
              </span>
              <time>{l.time} min</time>
            </div>
          ))}
        </div>
        <button className="sheetDest" onClick={onSearch}>
          Change destination <Icon name="arrow" />
        </button>
      </div>
    </div>
  );
}
