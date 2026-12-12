import { Fragment, type ReactNode } from "react";

/** Minimal, safe markdown: **bold**, "- " bullets, line breaks. No HTML injection. */
export function RichText({ text }: { text: string }) {
  const lines = text.split("\n");
  const out: ReactNode[] = [];
  let bullets: string[] = [];
  const flush = () => {
    if (bullets.length) {
      out.push(
        <ul key={`ul${out.length}`} className="my-1 list-disc space-y-0.5 pl-5">
          {bullets.map((b, i) => <li key={i}>{inline(b)}</li>)}
        </ul>,
      );
      bullets = [];
    }
  };
  lines.forEach((line, i) => {
    const m = line.match(/^\s*(?:[-*•]|\d+\.)\s+(.*)$/);
    if (m) return void bullets.push(m[1]);
    flush();
    if (line.trim() === "") out.push(<div key={`br${i}`} className="h-2" />);
    else out.push(<p key={`p${i}`}>{inline(line.replace(/^#+\s*/, ""))}</p>);
  });
  flush();
  return <>{out}</>;
}

function inline(s: string): ReactNode {
  const parts = s.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((p, i) =>
    p.startsWith("**") && p.endsWith("**") ? <strong key={i} className="font-semibold text-pink-soft">{p.slice(2, -2)}</strong> : <Fragment key={i}>{p}</Fragment>,
  );
}
