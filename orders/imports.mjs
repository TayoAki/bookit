// Lets Node load the app's own files as the build does: without their ending, and with the
// stand-ins for Stripe (stripe.mjs) in place of its library and for Square (square.mjs) in place
// of the file that asks it.
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = new URL("..", import.meta.url).href;
registerHooks({
  resolve(name, from, next) {
    if (name === "stripe")
      return {
        url: new URL("stripe.mjs", import.meta.url).href,
        shortCircuit: true,
      };
    if (name.endsWith("/square-pay.mjs"))
      return {
        url: new URL("square.mjs", import.meta.url).href,
        shortCircuit: true,
      };
    const own =
      from.parentURL?.startsWith(root) &&
      !from.parentURL.includes("node_modules");
    if (own && /^\.\.?\//.test(name)) {
      const path = fileURLToPath(new URL(name, from.parentURL));
      if (!/\.m?js$/.test(path) && existsSync(path + ".js"))
        return { url: pathToFileURL(path + ".js").href, shortCircuit: true };
    }
    return next(name, from);
  },
});
