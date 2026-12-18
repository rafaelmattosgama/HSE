import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { resolveAppHome } from "@/lib/app-home";
import { getRequestSession } from "@/lib/auth/session";
import { LAST_PLANT_COOKIE } from "@/lib/plant-scope";

// "/app" itself (e.g. after leaving demo mode): the same home as the logo link in the layout.
export default async function AppHomePage() {
  const session = await getRequestSession();
  if (!session?.user) redirect("/login");
  const lastPlant = (await cookies()).get(LAST_PLANT_COOKIE)?.value;
  redirect(resolveAppHome(session.user.plantRoles, lastPlant).homeHref);
}
