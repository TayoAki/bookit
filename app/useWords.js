// The store's words (words.js) for any component: `const our = useWords()`. The page that
// loaded the store's settings puts them there with <Words value={our}>. The same for its
// money: `useSign()` is what an amount is typed in, "$" or "£".
import { createContext, useContext } from "react";
import { currencySign } from "./lib";
import { words } from "./words";
export const Words = createContext(words());
export const useWords = () => useContext(Words);
export const Currency = createContext("USD");
export const useSign = () => currencySign(useContext(Currency));
