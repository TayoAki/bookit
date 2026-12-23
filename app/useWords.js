// The store's words (words.js) for any component: `const our = useWords()`. The page that
// loaded the store's settings puts them there with <Words value={our}>.
import { createContext, useContext } from "react";
import { words } from "./words";
export const Words = createContext(words());
export const useWords = () => useContext(Words);
