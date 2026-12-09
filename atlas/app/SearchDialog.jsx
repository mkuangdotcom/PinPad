import { useEffect, useMemo, useRef, useState } from "react";
import {
  coordText,
  entry,
  parseDestination,
  search,
  stationIndex,
} from "../lib/destinations";
import { Icon } from "./Icon";
import { Modal } from "./Modal";

let placesPromise;
function localPlaces() {
  if (!placesPromise)
    placesPromise = fetch("/assets/place-index.json")
      .then((response) => {
        if (!response.ok) throw Error();
        return response.json();
      })
      .then((rows) =>
        rows.map(([name, type, area, lng, lat, alias]) =>
          entry(
            name,
            [type, area].filter(Boolean).join(" · "),
            lng,
            lat,
            "pin",
            alias,
          ),
        ),
      )
      .catch((error) => {
        placesPromise = null;
        throw error;
      });
  return placesPromise;
}

export function SearchDialog({ network, centre, onSelect, onPick, onClose }) {
  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState([]);
  const [loadState, setLoadState] = useState("loading");
  const [active, setActive] = useState(0);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef(null);
  const resultsList = useRef(null);
  const stations = useMemo(() => stationIndex(network), [network]);
  const index = useMemo(() => stations.concat(places), [stations, places]);
  useEffect(() => {
    let open = true;
    localPlaces()
      .then((rows) => {
        if (open) {
          setPlaces(rows);
          setLoadState("ready");
        }
      })
      .catch(() => {
        if (open) setLoadState("failed");
      });
    return () => {
      open = false;
      request.current?.abort();
      request.current = null;
    };
  }, []);
  const result = useMemo(() => {
    try {
      const value = parseDestination(query);
      if (value.pin)
        return {
          rows: [{ ...value.pin, detail: coordText(value.pin), kind: "cross" }],
        };
      if (value.short)
        return {
          rows: [
            {
              name: "Use Google Maps pin",
              short: value.short,
              detail: "Expand shared link",
              kind: "link",
            },
          ],
        };
      if (!value.query) return { rows: [] };
      const rows = search(index, value.query, centre);
      return {
        rows,
        error: rows.length
          ? ""
          : loadState === "loading"
            ? "Searching local places…"
            : loadState === "failed"
              ? "Place index unavailable. Search a station or paste coordinates."
              : "No local match. Try a station, street or pin.",
      };
    } catch (error) {
      return { rows: [], error: error.message };
    }
  }, [query, index, centre, loadState]);
  const chosen = Math.min(active, result.rows.length - 1);
  useEffect(() => {
    resultsList.current?.children[chosen]?.scrollIntoView({ block: "nearest" });
  }, [chosen, result]);
  function change(text) {
    request.current?.abort();
    request.current = null;
    setBusy(false);
    setMessage("");
    setQuery(text);
    setActive(0);
  }
  async function choose(row) {
    if (!row || busy) return;
    if (!row.short) {
      onSelect({ name: row.name, lng: row.lng, lat: row.lat });
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setMessage("Opening Google Maps pin…");
    try {
      const response = await fetch(
        "/resolve?url=" + encodeURIComponent(row.short),
        { signal: controller.signal },
      );
      if (!response.ok) throw Error();
      const parsed = parseDestination((await response.json()).url);
      if (request.current !== controller) return;
      if (parsed.pin) onSelect(parsed.pin);
      else if (parsed.query) change(parsed.query);
      else throw Error();
    } catch {
      if (request.current === controller)
        setMessage(
          "Could not open this shared link. Paste the full Maps link or coordinates.",
        );
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <Modal id="destDialog" titleId="searchTitle" onClose={onClose}>
      <header className="destinationHeader">
        <h2 id="searchTitle">Commute destination</h2>
        <button
          className="escapeKey"
          onClick={onClose}
          aria-label="Close destination search"
        >
          esc
        </button>
      </header>
      <div className="destinationField">
        <Icon name="search" />
        <input
          id="destinationInput"
          role="combobox"
          aria-label="Search commute destination"
          aria-autocomplete="list"
          aria-controls="destinationResults"
          aria-describedby="searchHelp"
          aria-expanded={!!result.rows.length}
          aria-activedescendant={chosen < 0 ? undefined : "option-" + chosen}
          aria-busy={busy}
          autoFocus
          autoComplete="off"
          placeholder="Search places and stations"
          value={query}
          onChange={(e) => change(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || !result.rows.length) return;
            if (e.key === "Enter") {
              e.preventDefault();
              choose(result.rows[chosen]);
            }
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              const n = result.rows.length;
              setActive((chosen + (e.key === "ArrowDown" ? 1 : -1) + n) % n);
            }
          }}
        />
      </div>
      <p id="searchHelp">
        You can also paste a Google Maps link or a latitude/longitude pair.
      </p>
      {(message || result.error) && (
        <p id="searchMessage" role="status">
          {message || result.error}
        </p>
      )}
      <ul
        ref={resultsList}
        id="destinationResults"
        role="listbox"
        aria-label="Matching destinations"
        hidden={!result.rows.length}
      >
        {result.rows.map((row, i) => (
          <li
            key={[row.name, row.detail, i].join("/")}
            id={"option-" + i}
            role="option"
            aria-selected={chosen === i}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => choose(row)}
          >
            <span className="resultIcon">
              <Icon name={row.kind} />
            </span>
            <span className="resultText">
              <strong>{row.name}</strong>
              <small>{row.detail}</small>
            </span>
            <span className="resultReturn">↵</span>
          </li>
        ))}
      </ul>
      <footer className="destinationFooter">
        <button onClick={onPick}>
          <Icon name="cross" /> Pick on map
        </button>
        {result.rows.length > 0 && (
          <span>
            <kbd>↑</kbd> <kbd>↓</kbd> Navigate <kbd>↵</kbd> Use pin
          </span>
        )}
      </footer>
    </Modal>
  );
}
