// Status 400 lets it reach whoever pressed the button.
const broken = (message) => Object.assign(Error(message), { status: 400 });
export function book(b) {
  const list = JSON.parse(b.addressBook || "[]");
  if (!Array.isArray(list) || list.length > 15)
    throw broken("Save up to 15 additional addresses.");
  const clean = (s, n) =>
    String(s || "")
      .trim()
      .slice(0, n);
  const addresses = list.map((a) => {
    const label = clean(a.label, 60),
      address = clean(a.address, 400);
    if (!label || !address)
      throw broken("Give each saved address a label and address.");
    return {
      label,
      address,
      country: clean(a.country, 100),
      first: clean(a.first, 80),
      last: clean(a.last, 80),
    };
  });
  return {
    country: clean(b.country, 100),
    first: clean(b.first, 80),
    last: clean(b.last, 80),
    addresses,
  };
}
