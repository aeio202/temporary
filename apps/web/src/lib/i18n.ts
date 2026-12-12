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
    loc: {
      explore: "EXPLOREAZĂ",
      details: "Detalii",
      nowOnStage: "Acum pe scenă",
      tonight: "În seara asta",
      photo: "Foto",
      live: "LIVE",
      nothingNow: "Nimic pe scenă acum",
      upNext: "Urmează",
      crowd: "Aglomerație",
      levels: { calm: "Liniștit", moderate: "Moderat", busy: "Aglomerat" } as Record<string, string>,
      crowdHint: "din mesajele fanilor, ultimele 5 min",
      route: "Traseu",
      setLocation: "Setează-ți poziția pentru traseu",
      fromYou: "de tine",
      goThere: "Mergi acolo",
      nearby: { facility_toilet: "Toalete", facility_bar: "Bar", facility_water: "Apă", facility_medical: "Medical" } as Record<string, string>,
      loading: "Se încarcă…",
      error: "Nu am putut încărca informațiile.",
    },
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
    loc: {
      explore: "EXPLORE",
      details: "Details",
      nowOnStage: "Now on stage",
      tonight: "Tonight",
      photo: "Photo",
      live: "LIVE",
      nothingNow: "Nothing on stage right now",
      upNext: "Up next",
      crowd: "Crowd",
      levels: { calm: "Calm", moderate: "Moderate", busy: "Busy" } as Record<string, string>,
      crowdHint: "from fan messages, last 5 min",
      route: "Route",
      setLocation: "Set your location for a route",
      fromYou: "from you",
      goThere: "Take me there",
      nearby: { facility_toilet: "Toilets", facility_bar: "Bar", facility_water: "Water", facility_medical: "Medical" } as Record<string, string>,
      loading: "Loading…",
      error: "Couldn't load the details.",
    },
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
