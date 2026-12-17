import Image from "next/image";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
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
export function WalkSummary({ access, className = "rowStation" }) {
  if (!access) return null;
  return (
    <span className={className}>
      <Icon name="walk" />
      <span>
        {accessMinutes(access)} to {accessTitle(access)}
        {access.entranceUnverified && " · Entrance unverified"}
      </span>
    </span>
  );
}
export function StationWalkToggle({ homeName, pressed, onToggle }) {
  return (
    <button
      type="button"
      className="walkToggle"
      aria-pressed={pressed}
      aria-label={"Walk to station from " + homeName}
      onClick={onToggle}
    >
      <Icon name="walk" />
    </button>
  );
}
const pinLabels = {
  development: "Development pin",
  publisher: "Publisher map pin",
  area: "Approximate neighbourhood pin",
};
const photoLabels = {
  "room-type": "Room-type photo",
  building: "Property photo",
  notice: "Notice photo",
  listing: "Listing photo",
};
function Photo({ src, alternatives = [], width = 72, height = 72, className = "", alt = "", title }) {
  const [failed, setFailed] = useState([]);
  const image = [src, ...alternatives].find((url) => url && !failed.includes(url));
  if (!image) return (
    <span className={className + " homePlaceholder"} aria-hidden="true">
      <Icon name="home" />
    </span>
  );
  const external = image.startsWith("https://");
  return (
    <Image
      unoptimized
      width={width}
      height={height}
      className={className}
      src={external ? image : "/" + image}
      alt={alt}
      title={title}
      referrerPolicy={external ? "no-referrer" : undefined}
      onError={external ? () => setFailed((previous) => previous.includes(image) ? previous : [...previous, image]) : undefined}
      draggable={false}
    />
  );
}
export function RentalThumbnail({ home }) {
  const title = photoLabels[home.photoScope];
  return <Photo className="rentalThumbnail" src={home.photo} alternatives={home.photos}
    alt={title ? title + " from " + home.source.name : ""} title={title} />;
}

const sourceDate = new Intl.DateTimeFormat("en-MY", {
  dateStyle: "medium",
  timeZone: "Asia/Kuala_Lumpur",
});
const sourceTime = new Intl.DateTimeFormat("en-MY", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kuala_Lumpur",
});

export function SourceCheckDate({ checkedAt, showTimezone = true, dateStyle = "date" }) {
  return (
    <time dateTime={checkedAt}>
      {(dateStyle === "time" ? sourceTime : sourceDate).format(new Date(checkedAt))}{showTimezone && " (MYT)"}
    </time>
  );
}

function listenForMinuteChange(notify) {
  const timer = window.setInterval(notify, 60_000);
  window.addEventListener("focus", notify);
  return () => {
    window.clearInterval(timer);
    window.removeEventListener("focus", notify);
  };
}
const currentMinute = () => Math.floor(Date.now() / 60_000);
const noMinute = () => null;

export function UpdatedAt({ checkedAt }) {
  const minute = useSyncExternalStore(listenForMinuteChange, currentMinute, noMinute);
  const date = new Date(checkedAt);
  const age = Math.max(0, minute - Math.floor(date.getTime() / 60_000));
  let label = "Updated";
  if (minute !== null) {
    if (age < 1) label += " just now";
    else if (age < 60) label += " " + age + " min ago";
    else if (age < 1440) label += " " + Math.floor(age / 60) + " hr ago";
    else {
      const days = Math.floor(age / 1440);
      label += " " + days + (days === 1 ? " day ago" : " days ago");
    }
  }
  return <time dateTime={checkedAt} title={"Atlas refresh · " + sourceDate.format(date) + " (MYT)"}>{label}</time>;
}

export function rentalPrice(home, compact = false) {
  const amount = money(home.price);
  if (home.source?.name === "BeLive") return "From " + amount;
  if (home.source?.name === "MPSepang") return (compact ? "Min. bid " : "Minimum bid ") + amount;
  return amount;
}

function RentalSource({ home, checkedAt }) {
  const programme = home.kind === "programme";
  const details = [
    programme ? `Programme rent (${home.priceBasis})` : home.priceBasis,
    pinLabels[home.locationPrecision],
    programme && "Vacancy unknown",
  ];
  return (
    <div className="rentalSource">
      <p>{details.filter(Boolean).join(" · ")}</p>
      <p>{home.source.name} · <UpdatedAt checkedAt={home.checkedAt ?? checkedAt} /></p>
      {home.closesOn && <p>Bids close <SourceCheckDate checkedAt={home.closesOn} /></p>}
      {home.availableFrom && <p>Available from <SourceCheckDate checkedAt={home.availableFrom} showTimezone={false} /></p>}
      <a href={home.source.url} target="_blank" rel="noopener noreferrer">
        {programme ? "View project source" : "View original listing"}
        <Icon name="rightUp" />
        <span className="sr"> (opens in a new tab)</span>
      </a>
    </div>
  );
}

export function AllRentals({ label, homes, checkedAt, onClose }) {
  const [min, setMin] = useState("");
  const [max, setMax] = useState("");
  const [type, setType] = useState("");
  const [sort, setSort] = useState("listed");
  const types = useMemo(
    () => [...new Set(homes.map((home) => home.type))].sort(),
    [homes],
  );
  const shown = useMemo(() => {
    const minimum = min === "" ? null : Number(min);
    const maximum = max === "" ? null : Number(max);
    const list = homes.filter((home) => {
      if (type && home.type !== type) return false;
      if (minimum !== null && home.price < minimum) return false;
      if (maximum !== null && home.price > maximum) return false;
      return true;
    });
    if (sort === "listed") return list;
    return [...list].sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name);
      const byPrice = sort === "price" ? a.price - b.price : b.price - a.price;
      return byPrice || a.name.localeCompare(b.name);
    });
  }, [homes, min, max, type, sort]);
  useEffect(() => {
    function onKey(event) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <section id="catalogue" aria-label={label}>
      <header className="catalogueBar">
        <button type="button" onClick={onClose}>
          <Icon name="back" />
          Back to map
        </button>
        <h2>{label}</h2>
        <p>{shown.length} of {homes.length}</p>
      </header>
      <form className="catalogueFilters" onSubmit={(event) => event.preventDefault()}>
        <label>
          Minimum rent
          <input
            type="number"
            min="0"
            step="1"
            placeholder="Any"
            aria-label="Minimum rent"
            value={min}
            onChange={(event) => setMin(event.target.value)}
          />
        </label>
        <label>
          Maximum rent
          <input
            type="number"
            min="0"
            step="1"
            placeholder="Any"
            aria-label="Maximum rent"
            value={max}
            onChange={(event) => setMax(event.target.value)}
          />
        </label>
        <label>
          Type
          <select aria-label="Rental type" value={type} onChange={(event) => setType(event.target.value)}>
            <option value="">Any type</option>
            {types.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
        <label>
          Sort by
          <select aria-label="Sort by" value={sort} onChange={(event) => setSort(event.target.value)}>
            <option value="listed">As listed</option>
            <option value="price">Lowest rent</option>
            <option value="price-desc">Highest rent</option>
            <option value="name">Name</option>
          </select>
        </label>
      </form>
      {shown.length ? (
        <ul className="rentalCatalogue">
          {shown.map((home) => (
            <li key={home.id}>
              <div className="catalogueSummary">
                {home.photos?.length > 0 && <RentalThumbnail home={home} />}
                <div>
                  <h3>{home.name}</h3>
                  <p className="catalogueArea">{home.area} · {home.type}</p>
                  <strong>{rentalPrice(home)} <small>/ month</small></strong>
                </div>
              </div>
              <RentalSource home={home} checkedAt={checkedAt} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="catalogueEmpty">No rentals match these filters</p>
      )}
    </section>
  );
}

function RentalPhotos({ home }) {
  const [active, setActive] = useState(0);
  const track = useRef(null);
  const photos = [...new Set([home.photo, ...(home.photos ?? [])].filter(Boolean))];
  const subject = photoLabels[home.photoScope] ?? home.name;

  if (photos.length === 1) {
    return <Photo className="sheetPhoto" src={photos[0]} width={450} height={230} alt={subject} />;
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
              alt={`${subject}, photo ${index + 1} of ${photos.length}`}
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
export function TripPreview({ result, checkedAt, lines, onTrip, onClose, stationWalk, onStationWalk }) {
  const { home, trip, access } = result;
  const line = trip && lines.get(trip.legs.find((l) => l.type === "ride")?.route);
  return (
    <div id="preview">
      <article className="ticket" aria-label="Selected rental preview">
        <div className="ticketTop">
          <span>{home.kind === "programme" ? "Rental programme" : "Selected rental"}</span>
          <button aria-label="Close listing preview" onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        <div className="ticketMain">
          <RentalThumbnail home={home} />
          <div>
            <h3>{home.name}</h3>
            <p>
              {home.area} · {home.type}
            </p>
            <strong>
              {rentalPrice(home)} <small>/ month</small>
            </strong>
          </div>
          <div className="dotBlock">
            {trip ? (
              <>
                <strong className="ticketMinutes">{minutes(trip.totalMin)}</strong>
                <span className="dotTitle">MINUTES</span>
              </>
            ) : (
              <>
                <strong className="ticketMinutes">Area</strong>
                <span className="dotTitle">PIN</span>
              </>
            )}
          </div>
        </div>
        <WalkSummary access={access} className="ticketAccess" />
        {access && (
          <StationWalkToggle homeName={home.name} pressed={stationWalk} onToggle={onStationWalk} />
        )}
        {home.source && <RentalSource home={home} checkedAt={checkedAt} />}
        {trip && (
          <div className="ticketFoot">
            {line && (
              <span>
                <Icon name={isBusRide(line) ? "bus" : "train"} />
                {line.name}
              </span>
            )}
            <button onClick={onTrip}>
              View trip <Icon name="arrow" />
            </button>
          </div>
        )}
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
  checkedAt,
  destination,
  stationWalk,
  browseButton,
  onStationWalk,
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
      {(home.photo || home.photos?.length > 0) && <RentalPhotos key={home.id} home={home} />}
      {home.photoScope && <p className="photoCredit">{photoLabels[home.photoScope]} · {home.source.name}</p>}
      <div className="sheetInner">
        <div className={home.source ? "sheetIdentity" : undefined}>
          {home.source && !home.photos?.length && (
            <span className="sheetHomeIcon homePlaceholder" aria-hidden="true">
              <Icon name="home" />
            </span>
          )}
          <div>
            <h1 className="sheetTitle">{home.name}</h1>
            <div className="areaSpecs">
              {home.area} · {home.type}
            </div>
          </div>
        </div>
        <div className="sheetPrice">
          {rentalPrice(home)} <small>/ month</small>
        </div>
        {home.source && <RentalSource home={home} checkedAt={checkedAt} />}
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
            <StationWalkToggle homeName={home.name} pressed={stationWalk} onToggle={onStationWalk} />
          </div>
        )}
        <div className="tripTotal">
          <strong className="ticketMinutes">{minutes(trip.totalMin)}</strong>
          <p>
            <strong>
              {pinLabels[home.locationPrecision] ? "minutes from " + pinLabels[home.locationPrecision].toLowerCase() : "minutes door to door"}
            </strong>To {destination.name}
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
