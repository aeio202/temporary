import { useCallback, useEffect, useState } from "react";

export type Lang = "ro" | "en";

const STRINGS = {
  ro: {
    greeting: "Salut! Sunt ghidul tău NIBIRU 🪐 Întreabă-mă ce cântă acum, unde e cea mai apropiată toaletă sau cum ajungi la autobuz.",
    placeholder: "Scrie un mesaj…",
    send: "Trimite",
    imHere: "Sunt aici",
    setLocation: "Setează-ți poziția",
    tapMap: "Atinge harta unde ești sau alege un loc:",
    locationSet: "Poziție setată",
    noLocation: "Poziție nesetată",
    map: "Hartă",
    close: "Închide",
    openMap: "Atinge pentru harta mare",
    walk: "min pe jos",
    you: "Tu",
    thinking: "Mă gândesc…",
    reportTitle: "Raportează o problemă",
    reportHint: "Alege tipul. Dacă e o urgență, sună întâi la 112.",
    reported: "Raport trimis echipei NIBIRU",
    newChat: "Conversație nouă",
    home: "Meniu principal",
    offline: "Nu mă pot conecta la server.",
    tools: {
      search_events: "Caut în program…",
      whats_on_now: "Verific ce e acum…",
      get_poi: "Caut locul pe hartă…",
      find_nearest: "Caut cel mai apropiat…",
      search_pois: "Caut locuri…",
      search_kb: "Caut informații…",
      show_on_map: "Deschid harta…",
      report_incident: "Anunț echipa…",
    } as Record<string, string>,
    chips: [
      { label: "🎶 Ce e acum?", text: "Ce e acum?" },
      { label: "🚻 Toaletă aproape", text: "Unde e cea mai apropiată toaletă?" },
      { label: "🍕 Mâncare", text: "Mi-e foame, ce îmi recomanzi pe aproape?" },
      { label: "🚌 Autobuz", text: "Când e ultimul autobuz spre Constanța și cum ajung la stație?" },
      { label: "⚠️ Raportează o problemă", text: "__report__" },
    ],
    reports: [
      { label: "🚑 Urgență medicală", text: "Raportez o urgență medicală: cineva are nevoie de ajutor lângă mine." },
      { label: "🛡️ Problemă de siguranță", text: "Raportez o problemă de siguranță lângă mine (ceartă / bătaie)." },
      { label: "👥 Aglomerație periculoasă", text: "Raportez aglomerație periculoasă lângă mine, se împinge lumea." },
      { label: "🧒 Copil pierdut", text: "Raportez un copil pierdut lângă mine." },
      { label: "🧻 Curățenie / toalete", text: "Raportez o problemă de curățenie: toaletele de lângă mine sunt murdare." },
      { label: "✍️ Altceva", text: "" },
    ],
    presets: { arena: "la Arena", promenada: "pe promenadă", food: "la Food Corner", parcare: "la parcare" } as Record<string, string>,
    explore: {
      search: "Caută un loc…",
      empty: "Niciun rezultat.",
      clear: "Șterge filtrele",
      count: (n: number) => `${n} locuri`,
      countOf: (n: number, total: number) => `${n} din ${total}`,
      myLocation: "Locația mea",
      gpsOff: "GPS-ul nu e disponibil aici. Atinge harta unde ești.",
      gpsOutside: "Nu te afli în Nibiru. Atinge harta unde ești.",
      gpsLocating: "Te caut…",
      reset: "Toată harta",
      zoomIn: "Mărește",
      zoomOut: "Micșorează",
      route: "Mergi la",
      onFoot: "pe jos",
      fromYou: (to: string) => `de la poziția ta → ${to}`,
      fromGate: (gate: string, to: string) => `de la ${gate} → ${to}`,
      useMyLocation: "📍 Folosește locația mea",
      locating: "Caut poziția…",
      closeRoute: "Închide traseul",
      alreadyThere: "Ești deja acolo.",
      noRoute: "Nu găsesc un traseu pe jos până acolo.",
      offsite: "Nu te afli în Nibiru",
      needLocationShort: "Setează-ți poziția mai întâi.",
      backToMap: "Înapoi pe hartă",
      upcoming: "Urmează aici",
      program: "Programul NIBIRU",
      legend: "Nr. pe hartă",
    },
  },
  en: {
    greeting: "Hi! I'm your NIBIRU guide 🪐 Ask me what's on now, where the nearest toilet is, or how to get to the bus.",
    placeholder: "Type a message…",
    send: "Send",
    imHere: "I'm here",
    setLocation: "Set your location",
    tapMap: "Tap the map where you are, or pick a spot:",
    locationSet: "Location set",
    noLocation: "Location not set",
    map: "Map",
    close: "Close",
    openMap: "Tap for the big map",
    walk: "min walk",
    you: "You",
    thinking: "Thinking…",
    reportTitle: "Report a problem",
    reportHint: "Pick a type. If it's an emergency, call 112 first.",
    reported: "Report sent to the NIBIRU team",
    newChat: "New chat",
    home: "Main menu",
    offline: "Can't reach the server.",
    tools: {
      search_events: "Checking the line-up…",
      whats_on_now: "Checking what's on…",
      get_poi: "Finding the place…",
      find_nearest: "Finding the nearest…",
      search_pois: "Searching places…",
      search_kb: "Looking it up…",
      show_on_map: "Opening the map…",
      report_incident: "Alerting the team…",
    } as Record<string, string>,
    chips: [
      { label: "🎶 What's on now?", text: "What's on now?" },
      { label: "🚻 Nearest toilet", text: "Where is the nearest toilet?" },
      { label: "🍕 Food", text: "I'm hungry, what do you recommend nearby?" },
      { label: "🚌 Bus", text: "When is the last bus to Constanța and how do I get to the stop?" },
      { label: "⚠️ Report a problem", text: "__report__" },
    ],
    reports: [
      { label: "🚑 Medical emergency", text: "I'm reporting a medical emergency: someone near me needs help." },
      { label: "🛡️ Safety issue", text: "I'm reporting a safety issue near me (a fight)." },
      { label: "👥 Dangerous crowding", text: "I'm reporting dangerous crowding near me, people are pushing." },
      { label: "🧒 Lost child", text: "I'm reporting a lost child near me." },
      { label: "🧻 Cleanliness / toilets", text: "I'm reporting a cleanliness problem: the toilets near me are dirty." },
      { label: "✍️ Something else", text: "" },
    ],
    presets: { arena: "at the Arena", promenada: "on the promenade", food: "at the Food Corner", parcare: "at the parking" } as Record<string, string>,
    explore: {
      search: "Search a place…",
      empty: "No results.",
      clear: "Clear filters",
      count: (n: number) => `${n} places`,
      countOf: (n: number, total: number) => `${n} of ${total}`,
      myLocation: "My location",
      gpsOff: "GPS isn't available here. Tap the map where you are.",
      gpsOutside: "You don't seem to be at NIBIRU. Tap the map where you are.",
      gpsLocating: "Locating you…",
      reset: "Whole map",
      zoomIn: "Zoom in",
      zoomOut: "Zoom out",
      route: "Go to",
      onFoot: "on foot",
      fromYou: (to: string) => `from your position → ${to}`,
      fromGate: (gate: string, to: string) => `from ${gate} → ${to}`,
      useMyLocation: "📍 Use my location",
      locating: "Locating you…",
      closeRoute: "Close route",
      alreadyThere: "You're already there.",
      noRoute: "I can't find a walking route there.",
      offsite: "You're not at NIBIRU",
      needLocationShort: "Set your location first.",
      backToMap: "Back to the map",
      upcoming: "Coming up here",
      program: "NIBIRU programme",
      legend: "Map no.",
    },
  },
};

export type Strings = (typeof STRINGS)["ro"];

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
