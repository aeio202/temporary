import { redirect } from "next/navigation";

// The CCTV planner now lives in the staff dashboard: the "Camere" tab and the CCTV layer of the ops map.
export default function Page() {
  redirect("/staff?tab=cameras");
}
