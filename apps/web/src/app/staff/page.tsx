import { redirect } from "next/navigation";

// The dashboard moved to "/": keep old links (and their ?tab= / ?demo=1) working.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(await searchParams)) for (const x of [v].flat()) if (x !== undefined) qs.append(k, x);
  redirect(qs.size ? `/?${qs}` : "/");
}
