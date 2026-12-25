// One section of the settings. Closed it is a row: a picture, its name and what is set in it now,
// so that an owner sees how the store stands without opening anything. The name stands straight in
// the summary, because Unsaved.jsx reads it there.
import { createContext, useContext, useState } from "react";
import { ChevronDown } from "lucide-react";

const Open = createContext([{}, () => {}]);
// Saving starts the sections again from what was saved. Those that were open stay open.
export function Parts({ children }) {
  return <Open.Provider value={useState({})}>{children}</Open.Provider>;
}
export default function Part({ icon: Icon, title, now, children, ...rest }) {
  const [open, see] = useContext(Open);
  return (
    <details
      className="setPart"
      open={!!open[title]}
      onToggle={(e) => {
        // One inside another tells this one too.
        if (e.target !== e.currentTarget) return;
        const is = e.currentTarget.open;
        see((v) => (!!v[title] === is ? v : { ...v, [title]: is }));
      }}
      {...rest}
    >
      <summary>
        <span className="iconBox" aria-hidden="true">
          <Icon />
        </span>
        {title}
        {now && <small>{now}</small>}
        <ChevronDown aria-hidden="true" />
      </summary>
      <div className="setBody">{children}</div>
    </details>
  );
}
