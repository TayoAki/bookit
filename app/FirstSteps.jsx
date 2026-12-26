// What an owner still has to do before a new store opens, on Overview until it is published.
// The same list stands under the name of the store in the menu (Workspace.jsx).
import * as I from "lucide-react";
import { CardHead, ListRow } from "./parts";

export default function FirstSteps({ d, s, our, visit }) {
  const { kind, privateStore, standing } = d.workspace;
  if (kind !== "Owner" || !privateStore || standing?.over) return null;
  const steps = [
      [
        d.products.some((p) => p.visible),
        `Add your ${our.things}`,
        "Add items",
        { tab: "Inventory" },
      ],
      [
        s.opens && s.closes,
        "Set your opening hours",
        "Set hours",
        { at: "/console#Hours" },
      ],
      [
        s.terms,
        "Write your terms and set taxes",
        "Open Settings",
        { tab: "Settings" },
      ],
      [
        d.workspace.connected || d.workspace.offline,
        `Choose how ${our.people} pay`,
        "Set up payments",
        { tab: "Connections" },
      ],
      [
        false,
        "Look at your store and publish it",
        "Publish",
        { at: "/console#Launch" },
      ],
    ],
    done = steps.filter(([v]) => v).length;
  return (
    <article className="card firstSteps">
      <CardHead
        title="First steps"
        note={`${done} of ${steps.length} done. Nobody can book until you publish.`}
      />
      {steps.map(([ready, text, words, open]) => (
        <ListRow
          key={text}
          icon={ready ? I.Check : I.Circle}
          title={
            <>
              {text}
              {ready && <span className="offscreen">, done</span>}
            </>
          }
        >
          {!ready && (
            <button
              type="button"
              className="small"
              onClick={() => (open.at ? location.assign(open.at) : visit(open))}
            >
              {words}
            </button>
          )}
        </ListRow>
      ))}
    </article>
  );
}
