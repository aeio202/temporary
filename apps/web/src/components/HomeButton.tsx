import Link from "next/link";

/** Round "←" button back to the main menu (/). */
export function HomeButton({ title = "Meniu principal", className = "" }: { title?: string; className?: string }) {
  return (
    <Link href="/" title={title} aria-label={title}
      className={`grid h-9 w-9 shrink-0 place-items-center rounded-full bg-night-3 text-lg leading-none text-white hover:bg-night-3/70 ${className}`}>
      ←
    </Link>
  );
}
