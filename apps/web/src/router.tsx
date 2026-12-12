import { useEffect, useState, type ReactNode } from "react";
import { Home } from "./pages/Home.tsx";
import { AdminPois } from "./pages/AdminPois.tsx";
import { FanApp } from "./pages/FanApp.tsx";
import { Staff } from "./pages/Staff.tsx";

// Tiny path router (no react-router dependency).
const routes: Record<string, () => ReactNode> = {
  "/": () => <Home />,
  "/admin/pois": () => <AdminPois />,
  "/app": () => <FanApp />,
  "/staff": () => <Staff />,
};

export function navigate(to: string) {
  window.history.pushState({}, "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export function Router() {
  const [path, setPath] = useState(window.location.pathname.replace(/\/+$/, "") || "/");
  useEffect(() => {
    const on = () => setPath(window.location.pathname.replace(/\/+$/, "") || "/");
    window.addEventListener("popstate", on);
    return () => window.removeEventListener("popstate", on);
  }, []);
  const page = routes[path];
  return page ? <>{page()}</> : <div className="p-8">404 · <a className="underline" href="/">acasă</a></div>;
}
