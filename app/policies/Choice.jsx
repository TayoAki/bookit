"use client";
import { useState, useEffect } from "react";
export default function Choice({ slug }) {
  const key = "consent-" + slug;
  const [value, set] = useState(null);
  useEffect(() => set(localStorage.getItem(key) === "yes"), [key]);
  return (
    <>
      <p>
        Session cookies keep you signed in. Optional analytics are off by
        default.
      </p>
      <label className="check">
        <input
          type="checkbox"
          disabled={value === null}
          checked={!!value}
          onChange={(e) => {
            set(e.target.checked);
            localStorage.setItem(key, e.target.checked ? "yes" : "no");
          }}
        />
        Allow optional analytics on this device
      </label>
    </>
  );
}
