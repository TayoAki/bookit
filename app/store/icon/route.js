import { iconOf, lookOf, SIZES, storeAt } from "../../../server/icon.mjs";
export const dynamic = "force-dynamic";
// The icon of a store on a phone's home screen: the owner's icon or logo, or the first letter
// of the store's name. `size` is one of three, and `mask` leaves its edge free.
export async function GET(req) {
  const q = req.nextUrl.searchParams,
    size = Number(q.get("size")),
    found =
      SIZES.includes(size) &&
      (await storeAt(req.headers.get("host"), q.get("shop")));
  if (!found)
    return new Response(null, {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });
  return new Response(await iconOf(found.w, size, q.has("mask")), {
    headers: {
      "Content-Type": "image/png",
      // An address with `v` is of this look alone. The others notice a change in an hour.
      "Cache-Control":
        q.get("v") === lookOf(found.w)
          ? "public, max-age=604800, immutable"
          : "public, max-age=3600",
    },
  });
}
