"use client";

import { graduationYearOptions } from "@/lib/graduation-years";
import { Select, type SelectProps } from "./select";

export type GraduationYearSelectProps = Omit<SelectProps, "children" | "value"> & { value: string };

/**
 * The graduation year as a list, never a number field whose arrows start at 1900. The years are worked out from the
 * current year at render; a value outside them stays selectable. @example <GraduationYearSelect label="Graduation year" name="graduation_year" value={year} onChange={...} />
 */
export function GraduationYearSelect({ value, ...props }: GraduationYearSelectProps) {
  const years = graduationYearOptions(new Date().getFullYear(), value);
  return <Select {...props} value={value.trim()}>
    <option value="">Select year</option>
    {years.map((year) => <option key={year} value={year}>{year}</option>)}
  </Select>;
}
