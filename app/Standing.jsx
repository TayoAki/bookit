// The end of the trial or the plan (server/standing.mjs): owners read it all along on
// Overview, and everybody on every page once nothing can be saved any more. What still goes
// out then can be stopped beside it.
import dynamic from "next/dynamic";
import * as I from "lucide-react";
import { outdated } from "./Outdated";
const Going = dynamic(() => import("./Going").catch(outdated), { ssr: false });
export default function Standing({ d: { workspace } }) {
  const v = workspace.standing,
    owner = workspace.kind === "Owner";
  if (!v) return null;
  return (
    <>
      <p className={v.over ? "danger" : v.soon ? "payNote warnNote" : ""}>
        <b>{v.title}.</b> {v.text}{" "}
        {owner ? (
          <a href={"/console#" + v.tab}>Open {v.tab}</a>
        ) : (
          "An owner can do that under Business."
        )}
      </p>
      {v.over && owner && <Going space={workspace.space} />}
    </>
  );
}
// What visitors read instead of a store whose plan ended.
export function Closed({ name, email, phone }) {
  return (
    <div className="closedStore">
      <h1>{name}</h1>
      <p role="status">
        We are not taking bookings here right now.
        {(email || phone) &&
          " Have you booked with us already, or would you like to? Contact us."}
      </p>
      {phone && (
        <a
          className="button primary"
          href={"tel:" + phone.replace(/[^\d+]/g, "")}
        >
          <I.Phone aria-hidden="true" /> {phone}
        </a>
      )}
      {email && (
        <a
          className={"button" + (phone ? "" : " primary")}
          href={"mailto:" + email}
        >
          <I.Mail aria-hidden="true" /> {email}
        </a>
      )}
    </div>
  );
}
