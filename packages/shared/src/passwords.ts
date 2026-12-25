/**
 * Password rules for email sign-up and reset, shared by the browser and the server (schemas.ts).
 * Length is the main rule (NIST 800-63B): at least 10 characters, no forced symbols or mixed case.
 * On top of that, refuse the passwords attackers try first: a short list of the most common ones
 * that are 10+ characters long (shorter ones already fail the length rule), plus a few patterns.
 */
export const PASSWORD_MIN = 10;
/** argon2 hashes any length, but an upper bound keeps one request from costing seconds of CPU. */
export const PASSWORD_MAX = 128;

const COMMON = new Set([
  "1234567890",
  "0123456789",
  "0987654321",
  "12345678910",
  "123456789a",
  "a123456789",
  "1234567890a",
  "123456789q",
  "1q2w3e4r5t",
  "1q2w3e4r5t6y",
  "q1w2e3r4t5",
  "qwertyuiop",
  "qwerty1234",
  "qwerty12345",
  "qwerty123456",
  "asdfghjkl1",
  "asdfghjkl;",
  "zxcvbnm123",
  "1qaz2wsx3edc",
  "qazwsxedc123",
  "password12",
  "password123",
  "password1234",
  "password12345",
  "password!1",
  "passw0rd123",
  "p@ssw0rd123",
  "p@ssword123",
  "iloveyou12",
  "iloveyou123",
  "abcdefghij",
  "abcd123456",
  "abc1234567",
  "abcdefg123",
  "football123",
  "baseball123",
  "princess123",
  "sunshine123",
  "starwars123",
  "superman123",
  "welcome123",
  "welcome1234",
  "letmein123",
  "monkey12345",
  "dragon12345",
  "trustno1234",
  "changeme123",
  "administrator",
  "admin12345",
  "admin123456",
  "nigeria123",
  "nigeria1234",
  "lagos12345",
  "jesus12345",
  "godisgood1",
  "godisgood123",
  "blessed123",
  "vywal12345",
  "vywal123456",
  "vywalvywal",
  "vyral12345",
]);

/** Ten of the same character, or one run of consecutive digits/letters, e.g. "aaaaaaaaaa", "3456789012". */
function isTrivialPattern(p: string): boolean {
  if (/^(.)\1+$/.test(p)) return true;
  const runs = ["01234567890123456789", "98765432109876543210", "abcdefghijklmnopqrstuvwxyz"];
  return runs.some((r) => r.includes(p));
}

/** True for a password attackers would guess first. Case-insensitive and ignores surrounding spaces. */
export function isCommonPassword(password: string): boolean {
  const p = password.trim().toLowerCase();
  return COMMON.has(p) || isTrivialPattern(p);
}
