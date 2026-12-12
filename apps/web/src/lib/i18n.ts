import { useCallback, useEffect, useState } from "react";

import { STRINGS, type Lang, type Strings } from "../../../../packages/shared/strings.ts";

export { STRINGS, type Lang, type Strings };

const KEY = "nibiru.lang";
function initial(): Lang {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "ro" || v === "en") return v;
  } catch { /* storage blocked */ }
  return navigator.language?.startsWith("ro") ? "ro" : "ro";
}

export function useLang() {
  const [lang, setLangState] = useState<Lang>(initial);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try { localStorage.setItem(KEY, l); } catch { /* ignore */ }
  }, []);
  return { lang, setLang, t: STRINGS[lang] as Strings };
}
