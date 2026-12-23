import { words, worded } from "./words.js";

// The emails about a customer's account: subject and message of each, in the store's words.
export const defaultsFor = worded((our) => ({
  Registration: [
    "Confirm your account at {store}",
    "Hi {name},\nConfirm your email and choose a password.\n{link}",
  ],
  Invitation: [
    "Your invitation to {store}",
    `Hi {name},\nSet your password to join your ${our.booking} account.\n{link}`,
  ],
  "Password reset": [
    "Reset your password at {store}",
    "Hi {name},\nChoose a new password.\n{link}",
  ],
  "Password updated": [
    "Password updated at {store}",
    "Hi {name},\nYour password changed. Contact the store if this was unexpected.",
  ],
  "Email address updated": [
    "Confirm your new email at {store}",
    "Hi {name},\nConfirm this email address and set your password.\n{link}",
  ],
}));
export const defaults = defaultsFor(words());

const same = (a, b) =>
  a.every((v, i) => v.replaceAll("\r\n", "\n").trim() === b[i]);
// Whether an owner wrote this text. Saving the settings used to keep all five texts, in
// Relay's words, whether or not anything in them was changed.
export const ownText = (kind, text, our) =>
  !!text && !same(text, defaults[kind]) && !same(text, defaultsFor(our)[kind]);
// What a store sends: its own text, or the standard one in its words.
export const accountText = (mail, kind, our) =>
  ownText(kind, mail?.[kind], our) ? mail[kind] : defaultsFor(our)[kind];
