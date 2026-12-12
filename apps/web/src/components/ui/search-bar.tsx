import type { FormHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";
import { Icon } from "@/components/ui/icon";

export type SearchBarCountry = {
  id: string; defaultValue: string; options: { value: string; label: string }[];
  label?: string; allLabel?: string; name?: string;
};

export type SearchBarProps = {
  /** GET target; the form works without JavaScript. */
  action: string;
  /** Input id (its label points at it); the form id is derived from it, for controls outside the bar (`form=`). */
  id: string;
  label: string;
  placeholder?: string;
  defaultValue?: string;
  maxLength?: number;
  /** The country zone, only on pages that filter by country. */
  country?: SearchBarCountry;
  /** Hidden inputs that keep the page's other filters. */
  hidden?: ReactNode;
  /** Extra input props (e.g. the Jobs combobox: value, onChange, aria-*). */
  inputProps?: Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "className" | "type">;
  /** Rendered inside the search zone, after the input (e.g. a suggestion list). */
  children?: ReactNode;
  formProps?: Omit<FormHTMLAttributes<HTMLFormElement>, "action" | "className" | "id">;
  className?: string;
};

export const searchBarFormId = (id: string) => id + "-form";

/** Height of the bar from 640px (44px controls, a 4px inset and the 1px border: 54px); controls beside it (Filters, Sort) use the same. */
export const SEARCH_BAR_HEIGHT = "sm:min-h-13.5";

// The bar is the field: its controls drop their own outline and the bar takes the focus border and ring.
const control = "min-h-11 w-full min-w-0 bg-transparent text-base text-foreground outline-none placeholder:text-muted focus-visible:outline-none sm:text-sm";

/**
 * Search bar, variant A of docs/design/search-bar-mockup.dc.html. One pill outline holds a search zone
 * (icon + input) that takes the free space, an optional country zone (pin + fixed-width select) after a thin
 * divider, and the blue Search pill at the end. Below 640px the zones stack inside the same outline and Search
 * spans the width underneath. Focus on any control gives the whole bar the focus border and ring.
 *
 * Layout rule (the bug it replaces): only the search zone grows (`flex-1 min-w-0`); the country zone has a
 * fixed width and does not shrink, and its select is `w-full` of that zone only. A `w-full` control as a direct
 * flex sibling of the search field would take the whole row and squeeze the field to its padding.
 */
export function SearchBar({ action, id, label, placeholder = "Role, company or skill", defaultValue, maxLength = 200,
  country, hidden, inputProps, children, formProps, className = "" }: SearchBarProps) {
  return <form {...formProps} id={searchBarFormId(id)} action={action}
    className={`flex min-w-0 flex-col rounded-[1.625rem] border border-border bg-surface p-1 focus-within:border-focus focus-within:ring-4 focus-within:ring-focus/20 motion-safe:transition-[border-color,box-shadow] motion-safe:duration-150 sm:flex-row sm:items-center sm:rounded-full ${SEARCH_BAR_HEIGHT} ${className}`}>
    <div className="relative flex min-w-0 flex-1 items-center gap-2.5 ps-4 pe-3">
      <label htmlFor={id} className="sr-only">{label}</label>
      <Icon name="search" className="size-4 shrink-0 text-muted" />
      <input {...inputProps} id={id} name={inputProps?.name ?? "q"} type="search" placeholder={placeholder} maxLength={maxLength}
        {...(inputProps?.value === undefined && { defaultValue })} className={control} />
      {children}
    </div>
    {country && <>
      <span aria-hidden="true" className="mx-4 h-px shrink-0 bg-line sm:mx-0 sm:h-6 sm:w-px" />
      <div className="flex min-w-0 shrink-0 items-center gap-2.5 ps-4 pe-3 sm:w-56">
        <label htmlFor={country.id} className="sr-only">{country.label ?? "Country"}</label>
        <Icon name="location" className="size-4 shrink-0 text-muted" />
        <select id={country.id} name={country.name ?? "country"} defaultValue={country.defaultValue} className={`${control} cursor-pointer`}>
          <option value="">{country.allLabel ?? "All countries"}</option>
          {country.options.map(({ value, label: text }) => <option key={value} value={value}>{text}</option>)}
        </select>
      </div>
    </>}
    {hidden}
    <button type="submit"
      className="mt-1 inline-flex min-h-11 w-full shrink-0 items-center justify-center rounded-full bg-primary px-6 text-sm font-semibold text-on-primary hover:bg-primary-hover focus-visible:outline-offset-2 motion-safe:transition-colors sm:mt-0 sm:w-auto">
      Search
    </button>
  </form>;
}
