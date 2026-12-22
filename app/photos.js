// Photos and files as every screen names and addresses them.
export const KINDS = {
  setup: "Setup photo",
  damage: "Damage photo",
  certificate: "Certificate of insurance",
  permit: "Permit",
  other: "Other",
  answer: "From the customer",
};
// Where a file is, or the small copy of a picture.
export const photoUrl = (id, small) =>
  "/files?id=" + id + (small ? "&s=1" : "");
// The pictures of an item, the cover first. An older item has one inside its own record.
export const pictures = (p) =>
  p.photos?.length
    ? p.photos.map(({ id, alt }) => ({
        id,
        src: photoUrl(id),
        small: photoUrl(id, true),
        alt: alt || "",
      }))
    : p.photo
      ? [{ src: p.photo, small: p.photo, alt: "" }]
      : [];
