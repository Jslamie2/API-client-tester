import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cookieName, activeSession } from "../../lib/server";
import Tester from "../components/Tester";

export default async function TesterPage({
  searchParams,
}: {
  searchParams: Promise<{ documentation?: string; endpoint?: string }>;
}) {
  const timing = activeSession((await cookies()).get(cookieName)?.value);
  if (!timing) redirect("/");
  const { documentation, endpoint } = await searchParams;
  return (
    <Tester
      timing={timing}
      docs={
        typeof documentation === "string"
          ? { collection: documentation, index: Number(endpoint) }
          : undefined
      }
    />
  );
}
