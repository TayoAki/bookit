import { useEffect, useState } from "react";
import countries from "./countries.json";
import { postal, twoCodes, typedCode } from "./areas";
import { useSign, useWords } from "./useWords";
// `home` is the store's own country, or "" when Relay does not know it: most of its customers
// live there.
function Country({ home, ...props }) {
  return (
    <label>
      Country
      <select {...props}>
        {!home && <option value="">Not said</option>}
        {countries.map((n) => (
          <option key={n}>{n}</option>
        ))}
      </select>
    </label>
  );
}
export function AddressBook({ person, home = "" }) {
  const [list, update] = useState(person.addresses || []);
  return (
    <>
      <b>Main address</b>
      <Country
        name="country"
        home={home}
        defaultValue={person.country || home}
      />
      <div className="two">
        <label>
          First name
          <input maxLength={80} name="first" defaultValue={person.first} />
        </label>
        <label>
          Last name
          <input maxLength={80} name="last" defaultValue={person.last} />
        </label>
      </div>
      <label>
        Address
        <textarea name="address" defaultValue={person.address} />
      </label>
      <input type="hidden" name="addressBook" value={JSON.stringify(list)} />
      {list.map((a, i) => {
        const change = (delta) =>
          update(list.map((x, j) => (i === j ? { ...a, ...delta } : x)));
        return (
          <article key={i}>
            <label>
              Type of address
              <input
                required
                maxLength={60}
                value={a.label}
                placeholder="Studio or warehouse"
                onChange={(e) => change({ label: e.target.value })}
              />
            </label>
            <Country
              home={home}
              value={a.country || ""}
              onChange={(e) => change({ country: e.target.value })}
            />
            <div className="two">
              {["First name", "Last name"].map((n, j) => {
                const key = j ? "last" : "first";
                return (
                  <label key={key}>
                    {n}
                    <input
                      maxLength={80}
                      value={a[key] || ""}
                      onChange={(e) => change({ [key]: e.target.value })}
                    />
                  </label>
                );
              })}
            </div>
            <label>
              Additional address
              <textarea
                required
                maxLength={400}
                value={a.address}
                onChange={(e) => change({ address: e.target.value })}
              />
            </label>
            <button
              type="button"
              onClick={() => update(list.filter((_, j) => j !== i))}
            >
              Remove address
            </button>
          </article>
        );
      })}
      {list.length < 15 && (
        <button
          type="button"
          onClick={() =>
            update([...list, { label: "", address: "", country: home }])
          }
        >
          Add address
        </button>
      )}
    </>
  );
}
export function CustomerTerms({ person, home }) {
  const our = useWords(),
    sign = useSign(),
    [policy, set] = useState(person.depositPolicy || "Default");
  return (
    <>
      <label>
        {our.Person} type
        <select
          name="customerType"
          defaultValue={person.customerType || "Individual"}
        >
          <option>Individual</option>
          <option>Company</option>
        </select>
      </label>
      <AddressBook {...{ person, home }} />
      <details>
        <summary>{our.Person} tax and security deposit</summary>
        <label>
          Tax rate override (%)
          <input
            name="customerTax"
            placeholder="Use store rate"
            type="number"
            inputMode="decimal"
            step=".001"
            min={0}
            max={100}
            defaultValue={person.customerTax ?? ""}
          />
        </label>
        <label>
          {our.Person} deposit
          <select
            name="depositPolicy"
            value={policy}
            onChange={(e) => set(e.target.value)}
          >
            {[
              "Default",
              "No deposit",
              "Product deposits",
              "Percentage",
              "Fixed amount",
            ].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        {["Percentage", "Fixed amount", "Product deposits"].includes(
          policy,
        ) && (
          <label>
            {policy === "Fixed amount"
              ? `${our.Person} deposit (${sign})`
              : `${our.Person} deposit (%)`}
            <input
              key={policy}
              name="customerAmount"
              required
              type="number"
              inputMode="decimal"
              min="0"
              max={policy === "Fixed amount" ? 100000 : 100}
              step=".01"
              defaultValue={
                policy === person.depositPolicy
                  ? person.customerAmount / 100
                  : policy === "Product deposits"
                    ? 100
                    : 0
              }
            />
          </label>
        )}
      </details>
    </>
  );
}
// Where a storefront order goes. When the store prices delivery by area, the postal code
// is asked for too, and filled in from the address when it ends with one.
// `typed` is what they wrote there before, and `keep` is given what they write now.
export function Destination({ profile, typed: was, keep, zip, setZip }) {
  const [address, set] = useState(was ?? profile?.address ?? "");
  useEffect(() => {
    keep(address);
    const found = typedCode(address);
    if (setZip && found && found !== zip) setZip(found);
    // Only a new address changes the code; a code typed by hand stays.
  }, [address]);
  // "33701-1234" and "33701" are one place. The server has the last word (samePlace).
  const said = postal(typedCode(address)),
    typed = postal(zip),
    clash =
      setZip &&
      said &&
      typed.length >= Math.min(said.length, 5) &&
      !said.startsWith(typed) &&
      !typed.startsWith(said);
  return (
    <>
      {!!profile?.addresses?.length && (
        <label>
          Saved addresses
          <select
            defaultValue=""
            onChange={(e) =>
              set(
                e.target.value === ""
                  ? profile.address
                  : profile.addresses[Number(e.target.value)].address,
              )
            }
          >
            <option value="">Main address</option>
            {profile.addresses.map((v, i) => (
              <option key={i} value={i}>
                {v.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        Delivery address
        <input
          required
          name="address"
          autoComplete="street-address"
          value={address}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      {setZip && (
        <label>
          Postal code
          <input
            required
            maxLength={12}
            autoComplete="postal-code"
            value={zip || ""}
            onChange={(e) => setZip(e.target.value)}
          />
        </label>
      )}
      {clash && <p role="alert">{twoCodes(said, zip)}</p>}
    </>
  );
}
