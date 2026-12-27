import { redirect } from "next/navigation";

/** The Desk's Edit screen became Desk settings; the old address still works. */
export default function Page() {
  redirect("/desk/settings");
}
