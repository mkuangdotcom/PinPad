import { useState } from "react";
import { defaults } from "../lib/model";
import { Modal } from "./Modal";
import { Icon } from "./Icon";
import { LineOptions } from "./LineOptions";

export function RentalFilters({
  filters,
  lines,
  types,
  count,
  onApply,
  onClose,
}) {
  const [draft, setDraft] = useState(filters);
  function set(key, value) {
    setDraft((previous) => ({ ...previous, [key]: value }));
  }
  const invalid =
    draft.min !== null && draft.max !== null && draft.min > draft.max;
  const n = count(draft);
  return (
    <Modal id="filterDialog" titleId="filterTitle" onClose={onClose}>
      <div className="dlgHead">
        <h2 id="filterTitle">Rental filters</h2>
        <button
          aria-label="Close rental filters"
          className="iconButton"
          onClick={onClose}
        >
          <Icon name="x" />
        </button>
      </div>
      <form
        id="filterForm"
        onSubmit={(event) => {
          event.preventDefault();
          if (!invalid) onApply(draft);
        }}
      >
        <fieldset>
          <legend>Monthly rent (RM)</legend>
          <div className="rentRange">
            {["min", "max"].map((key) => (
              <label key={key}>
                {key === "min" ? "Minimum" : "Maximum"}
                <input
                  type="number"
                  min="0"
                  step="1"
                  placeholder={key === "min" ? "No minimum" : "No maximum"}
                  value={draft[key] ?? ""}
                  onChange={(e) =>
                    set(
                      key,
                      e.target.value === "" ? null : e.target.valueAsNumber,
                    )
                  }
                />
              </label>
            ))}
          </div>
        </fieldset>
        <label className="fieldLabel">
          Rental type
          <select
            value={draft.type}
            onChange={(e) => set("type", e.target.value)}
          >
            <option value="">Any type</option>
            {types.map((type) => (
              <option key={type}>{type}</option>
            ))}
          </select>
        </label>
        <fieldset>
          <legend>Walk from home to transit</legend>
          <label className="fieldLabel">
            Transit line
            <select
              value={draft.line}
              onChange={(e) => set("line", e.target.value)}
            >
              <LineOptions lines={lines} />
            </select>
          </label>
          {!draft.line && (
            <label className="fieldLabel">
              Station network
              <select
                value={draft.mode}
                onChange={(e) => set("mode", e.target.value)}
              >
                <option value="rail">All rail and BRT</option>
                <option value="mrt">MRT only</option>
              </select>
            </label>
          )}
          <label className="fieldLabel">
            Maximum walk
            <select
              value={draft.walk ?? ""}
              onChange={(e) =>
                set(
                  "walk",
                  e.target.value === "" ? null : Number(e.target.value),
                )
              }
            >
              <option value="">
                {draft.line ? "15 minutes (default)" : "Any time"}
              </option>
              {[5, 10, 15, 20].map((n) => (
                <option key={n} value={n}>
                  {n} minutes
                </option>
              ))}
            </select>
          </label>
        </fieldset>
        {invalid && (
          <p role="alert">Minimum rent must be at or below maximum rent.</p>
        )}
        <div className="filterFoot">
          <button type="button" onClick={() => setDraft(defaults)}>
            Reset filters
          </button>
          <button className="primary" disabled={invalid} type="submit">
            Show {n} rental{n === 1 ? "" : "s"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
