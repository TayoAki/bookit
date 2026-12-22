import { list } from "../../server/email-pages.mjs";
export const dynamic = "force-dynamic";
export const POST = (req) => list(req);
// Some mail apps open the unsubscribe address instead of posting to it.
export const GET = (req) =>
  new Response(null, {
    status: 303,
    headers: {
      Location:
        "/unsubscribe?k=" +
        encodeURIComponent(req.nextUrl.searchParams.get("k") || ""),
    },
  });
