import { redirect } from "next/navigation";
import { routes } from "@/lib/routes.ts";
import { currentUser } from "@/server/access.ts";

export default async function Home() {
  redirect((await currentUser()) ? routes.results : routes.signIn);
}
