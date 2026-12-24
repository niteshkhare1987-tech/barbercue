import Link from "next/link";
import type { ReactNode } from "react";

const LINKS = /(support@fastque\.com|(?:fastque\.com\/[a-z/-]+|[a-z-]+\.gov\.in))/g;

/** Plain text with its email and web addresses made clickable. */
export function Linked({ text }: { text: string }): ReactNode {
  return text.split(LINKS).map((part, i) => {
    if (i % 2 === 0) return part;
    if (part.includes("@")) return <a key={i} href={`mailto:${part}`}>{part}</a>;
    if (part.startsWith("fastque.com/")) return <Link key={i} href={part.slice("fastque.com".length)}>{part}</Link>;
    return <a key={i} href={`https://${part}`} target="_blank" rel="noopener noreferrer">{part}</a>;
  });
}
