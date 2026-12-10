import Image from "next/image";
import { Icon } from "./Icon";
import { isBusRide, money, minutes } from "../lib/model";
import { durationText, departureLabel } from "../lib/morning";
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
export function Photo({ home, width = 72, height = 72, className = "" }) {
  return (
    <Image
      unoptimized
      width={width}
      height={height}
      className={className}
      src={"/" + home.photo}
      alt=""
    />
  );
}
function withinLimit(morning, limit) {
  const fits = morning.seconds.filter(s => s !== null && s <= limit * 60).length;
  return fits + " of " + morning.seconds.length + " within " + limit + " min";
}

export function TripPreview({ result, lines, limit, onTrip, onClose }) {
  const { home, trip, morning } = result;
  const line = lines.get(trip?.legs.find((l) => l.type === "ride")?.route);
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
          <Photo home={home} />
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
            <strong className={morning ? "timed-duration" : "ticketMinutes"}>{morning ? durationText(morning.medianSeconds) : minutes(trip.totalMin)}</strong>
            <span className="dotTitle">{morning ? "MEDIAN" : "MINUTES"}</span>
          </div>
        </div>
        <div className="ticketFoot">
          <span>
            <Icon name={morning ? "clock" : line ? (isBusRide(line) ? "bus" : "train") : "walk"} />
            {morning ? withinLimit(morning, limit) : line?.name || "Walk to destination"}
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

function MorningJourney({ morning, stops, lines, destination, limit }) {
  const e = morning.example;
  const rows = [];
  if (e) {
    let clock = (7 * 60 + 30 + e.minute) * 60 + e.firstWalk;
    rows.push(["walk", "Walk to " + (e.legs.length ? tidy(stops[e.legs[0].from].name) : destination.name), e.firstWalk]);
    for (const leg of e.legs) {
      if (leg.transferSeconds) rows.push(["walk", "Walk to the next stop", leg.transferSeconds]);
      rows.push(["clock", "Wait at " + tidy(stops[leg.from].name), leg.boardTime - clock - leg.transferSeconds]);
      const service = lines.find(line => line.shortName === leg.line);
      const ride = service?.category === "bus" || service?.category === "feeder" ? "Bus " + leg.line : service?.name ?? leg.line;
      rows.push(["route", ride + " · " + tidy(stops[leg.from].name) + " → " + tidy(stops[leg.to].name), leg.rideSeconds]);
      clock = leg.boardTime + leg.rideSeconds;
    }
    if (e.finalWalk) rows.push(["walk", "Walk to " + destination.name, e.finalWalk]);
  }
  return <>
    <div className="tripTotal"><strong className="timed-duration">{durationText(morning.medianSeconds)}</strong>
      <p><strong>Median commute</strong>{withinLimit(morning, limit)}</p></div>
    {e && <><small className="tripKicker">EXAMPLE AT {departureLabel("07:30", e.minute)} · {durationText(e.seconds)}</small>
      <div className="legs">{rows.map(([icon, title, seconds], i) => <div className="sheetLeg" key={i}>
        <span className="legIcon"><Icon name={icon} /></span><span><strong>{title}</strong></span><time>{durationText(seconds)}</time>
      </div>)}</div><p className="morning-path-note">Map lines connect the stops in this example.</p></>}
  </>;
}
export function TripSheet({
  data,
  result,
  morningStops, limit,
  destination,
  accessOnly,
  onAccess,
  onBrowse,
  onSearch,
}) {
  const { home, trip, access, morning } = result;
  return (
    <div id="sheet">
      <div className="tripNav">
        <button onClick={onBrowse}>
          <Icon name="back" />
          Browse rentals
        </button>
      </div>
      <Photo className="sheetPhoto" home={home} width={450} height={230} />
      <div className="sheetInner">
        <span className="sheetOver">SELECTED RENTAL</span>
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
        {morning ? <MorningJourney morning={morning} stops={morningStops} lines={data.network.lines} destination={destination} limit={limit} /> : <>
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
        </>}
        <button className="sheetDest" onClick={onSearch}>
          Change destination <Icon name="arrow" />
        </button>
      </div>
    </div>
  );
}
