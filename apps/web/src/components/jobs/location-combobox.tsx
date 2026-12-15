"use client";

import { useId, useState, type KeyboardEvent } from "react";
import { Field, fieldControl } from "@/components/ui/field";
import { matchLocationSuggestions, type LocationSuggestion } from "@/lib/location";

/**
 * Location field for the Jobs filters: an ARIA combobox whose listbox offers only cities and countries that
 * occur in the catalog, in English, with their number of postings. The list comes with the page (built once on
 * the server), so typing makes no request. The parent keeps the text; on Apply it sends locationValue(), which
 * turns a chosen label into the text the API's location filter really matches.
 * TODO(api): replace with a select of countries once /opportunities/recommended accepts a `country` parameter.
 */
export function LocationCombobox({ suggestions, value, onChange }: {
  suggestions: readonly LocationSuggestion[]; value: string; onChange: (text: string) => void;
}) {
  const id = useId();
  const listId = id + "-list";
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const matches = matchLocationSuggestions(suggestions, value);
  const visible = open && matches.length > 0;

  function choose(suggestion: LocationSuggestion) {
    onChange(suggestion.label);
    setOpen(false);
    setActive(-1);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!matches.length) return;
      event.preventDefault();
      setOpen(true);
      setActive((index) => {
        if (!visible || index < 0) return event.key === "ArrowDown" ? 0 : matches.length - 1;
        return (index + (event.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length;
      });
    } else if (event.key === "Enter" && visible && matches[active]) {
      // Picks the highlighted place instead of submitting the filters.
      event.preventDefault();
      choose(matches[active]);
    } else if (event.key === "Escape" && visible) {
      // Closes the list only; the Filters drawer stays open.
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      setActive(-1);
    }
  }

  return <Field id={id} label="Location" hint="Cities and countries with open postings">
    <div className="relative">
    <input id={id} role="combobox" autoComplete="off" maxLength={255} value={value}
      aria-autocomplete="list" aria-expanded={visible} aria-controls={listId} aria-describedby={id + "-hint"}
      aria-activedescendant={visible && active >= 0 ? `${listId}-${active}` : undefined}
      className={fieldControl}
      onFocus={() => setOpen(true)}
      onBlur={() => { setOpen(false); setActive(-1); }}
      onChange={(event) => { onChange(event.target.value); setOpen(true); setActive(-1); }}
      onKeyDown={onKeyDown} />
    <ul id={listId} role="listbox" aria-label="Locations in the catalog" hidden={!visible}
      className="absolute inset-x-0 z-20 mt-1 max-h-72 overflow-y-auto rounded-control border border-border bg-surface p-1 text-sm">
      {matches.map((suggestion, index) => <li key={suggestion.kind + suggestion.value} id={`${listId}-${index}`} role="option"
        aria-selected={active === index} onPointerDown={(event) => event.preventDefault()} onClick={() => choose(suggestion)}
        className={`flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-control px-3 py-2 hover:bg-elevated ${active === index ? "bg-elevated" : ""}`}>
        <span className="min-w-0 [overflow-wrap:anywhere]">{suggestion.label}<span className="sr-only">, {suggestion.kind}</span></span>
        <span className="shrink-0 text-xs text-muted tabular-nums">{suggestion.n}<span className="sr-only"> {suggestion.n === 1 ? "posting" : "postings"}</span></span>
      </li>)}
    </ul>
    </div>
  </Field>;
}
