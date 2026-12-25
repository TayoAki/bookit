import { brand } from "../../../server/commercial.mjs";
import { lookOf, storeAt } from "../../../server/icon.mjs";
import { groundOf, iconUrl, shortName } from "../../look";
export const dynamic = "force-dynamic";
// What a phone needs to keep a store on its home screen and to open it like an app. The names
// are the owner's text, and as JSON they are text and nothing else.
export async function GET(req) {
  const found = await storeAt(
    req.headers.get("host"),
    req.nextUrl.searchParams.get("shop"),
  );
  if (!found)
    return new Response(null, {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });
  const { w, own } = found,
    { name } = w.data.settings,
    { theme, description } = brand(w),
    ground = groundOf(theme),
    look = lookOf(w),
    front = own ? "/" : "/store?shop=" + encodeURIComponent(w.slug),
    icon = (size, more = "") => ({
      src: iconUrl(w.slug, own, size, look) + more,
      sizes: `${size}x${size}`,
      type: "image/png",
    });
  return Response.json(
    {
      // One phone can have several stores of Relay's address, each as an app of its own.
      id: front,
      name,
      short_name: shortName(name),
      ...(description && { description }),
      start_url: front,
      // All that a customer opens from here: the policies, the balance page, and the way back
      // from the card page.
      scope: "/",
      display: "standalone",
      background_color: ground,
      theme_color: ground,
      icons: [
        icon(192),
        icon(512),
        { ...icon(512, "&mask"), purpose: "maskable" },
      ],
    },
    {
      headers: {
        "Content-Type": "application/manifest+json",
        "Cache-Control": "public, max-age=3600",
      },
    },
  );
}
