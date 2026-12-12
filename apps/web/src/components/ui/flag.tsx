import Image from "next/image";
import { Icon } from "./icon";
import { flagCode } from "@/lib/location";

/**
 * A country flag from public/flags/ (flag-icons, MIT), decorative: the country is always written next to it.
 * About 16×12 with slightly rounded corners and a thin outline, so white flags (Finland, Poland) stay visible
 * on warm white. Renders nothing for a code without a local flag. SVGs are served as they are (unoptimized).
 */
export function Flag({ code, className = "" }: { code: string | null | undefined; className?: string }) {
  const flag = flagCode(code);
  if (!flag) return null;
  return <Image src={`/flags/${flag.toLowerCase()}.svg`} alt="" aria-hidden="true" width={16} height={12} unoptimized
    className={`h-3 w-4 shrink-0 rounded-[2px] object-cover ring-1 ring-border ${className}`} />;
}

/**
 * The mark before a location: the country's flag in place of the pin, or the pin when there is no flag
 * (remote-only, no country). The flag sits centred in the pin's own box (`className`, e.g. "mt-px size-4"),
 * so each line keeps its alignment.
 */
export function PlaceIcon({ flag, className = "size-4" }: { flag: string | null | undefined; className?: string }) {
  if (!flagCode(flag)) return <Icon name="location" className={className} />;
  return <span aria-hidden="true" data-flag={flagCode(flag)} className={`inline-flex min-w-4 shrink-0 items-center justify-center ${className}`}><Flag code={flag} /></span>;
}
