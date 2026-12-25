// How a store looks, as its owner chooses it under "Storefront". The names are classes of the
// store page (style.css), and the first of each is what a store has that never chose.
export const themes = ["Studio", "Ink", "Meadow", "Party"];
export const fonts = ["Modern", "Editorial", "Playful"];

// The color at the top of the store page, which is --ground in style.css for "Party" and white
// for the others. The bar of a phone above the page takes it, and so does the icon on its home
// screen behind the logo.
export const groundOf = (theme) => (theme === "Party" ? "#fff6e9" : "#ffffff");
