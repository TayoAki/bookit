// A phone field and, once there is a number in it, the box to agree to texts about bookings.
// `texts` is what stands beside the box: nothing when the store sends none. `mine` is what
// somebody signed in said before about the number in `value`. Never ticked beforehand.
import { Fragment, useId, useState } from "react";
export default function PhoneAndTexts({
  value,
  texts,
  mine,
  slug,
  booking,
  ...input
}) {
  const [phone, set] = useState(value || ""),
    id = useId(),
    same = phone.trim() === (value || "").trim(),
    stopped = same && mine?.stopped,
    // At checkout there is nothing left to ask of someone who said yes.
    ask = texts && phone.trim() && !stopped && !(booking && same && mine?.on);
  return (
    <>
      <label>
        Phone
        <input
          type="tel"
          name="phone"
          {...input}
          value={phone}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      {texts && stopped && (
        <p className="agree">
          You replied STOP to our texts. Text START to {stopped} to get them
          again.
        </p>
      )}
      {ask && (
        <div className="agree">
          {/* A number that changed needs a yes of its own. */}
          <label className="check" key={same}>
            <input
              type="checkbox"
              name="texts"
              aria-describedby={texts.note && id}
              defaultChecked={!!(same && mine?.on)}
            />
            {texts.label}
          </label>
          {texts.note && (
            <small id={id}>
              {texts.note} {booking && texts.free}
              {["Terms", "Privacy"].map((name) => (
                <Fragment key={name}>
                  {" "}
                  <a
                    href={"/policies?store=" + slug + "#" + name.toLowerCase()}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {name}
                  </a>
                </Fragment>
              ))}
            </small>
          )}
        </div>
      )}
    </>
  );
}
