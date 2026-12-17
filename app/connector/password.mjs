import { randomInt } from "node:crypto";

// Without characters that are easy to mix up, in case the user ever has to type it.
const SETS = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnopqrstuvwxyz", "23456789", "!@#$%*-_"];
const ALL = SETS.join("");

// Holds at least one of each kind, since many sites ask for that.
export function newPassword(length = 20) {
  for (;;) {
    const password = Array.from({ length }, () => ALL[randomInt(ALL.length)]).join("");
    if (SETS.every((set) => [...set].some((c) => password.includes(c)))) return password;
  }
}
