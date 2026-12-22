// Files a store keeps: pictures of its items, files of its orders and photos customers add
// to an answer. They are rows of the table media.
import { need } from "./db.mjs";

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
// Ties the photos a customer sent with an answer to their booking, called `name` there. Runs
// as the store page's role, before the booking is saved: the database looks for the booking
// when all of it is. Someone who knows a photo's id is the one who sent it, and a photo that
// belongs to a booking already cannot be taken for another.
export async function claim(c, space, ids, order, name) {
  if (!ids?.length) return;
  const known =
      ids.length <= 3 &&
      new Set(ids).size === ids.length &&
      ids.every((id) => uuid.test(id)),
    { rowCount } = known
      ? await c.query(
          "update media set booking=$1,name=$2,shared=true where space=$3 and purpose='answer' and booking is null and id=any($4::uuid[])",
          [
            order,
            String(name || "")
              .trim()
              .slice(0, 120),
            space,
            ids,
          ],
        )
      : {};
  need(
    rowCount === ids.length,
    "One of your photos is no longer here. Add it again.",
    409,
  );
}
