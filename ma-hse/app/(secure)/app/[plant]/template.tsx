import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getRequestSession } from "@/lib/auth/session";
import { MODULE_REQUEST_PATH_HEADER } from "@/lib/role-modules";
import { isRoleModuleRequestAllowed } from "@/lib/services/role-module-service";

export default async function PlantModuleTemplate({ children }: { children: React.ReactNode }) {
  const session = await getRequestSession();
  if (!session?.user) redirect("/login");
  const pathname = (await headers()).get(MODULE_REQUEST_PATH_HEADER) ?? "";
  if (!await isRoleModuleRequestAllowed(pathname, session.user.plantRoles)) redirect("/app/corporate");
  return children;
}
