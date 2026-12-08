/**
 * Names for players the game invents (draft classes past the real data, until
 * Phase 5 brings real college classes in). Common American given names and
 * surnames, combined at random; any match to a real player is chance.
 */
import type { Rng } from "../rng";

const FIRST = [
  "Aaron", "Adrian", "Alex", "Andre", "Anthony", "Austin", "Brandon", "Brian", "Bryce", "Caleb",
  "Cameron", "Carter", "Chase", "Chris", "Cole", "Colin", "Connor", "Corey", "Darius", "David",
  "Derek", "Devin", "Dominic", "Drew", "Dylan", "Eli", "Elijah", "Eric", "Ethan", "Evan",
  "Gabriel", "Grant", "Hunter", "Isaiah", "Jack", "Jackson", "Jalen", "Jamal", "James", "Jared",
  "Jason", "Jaylen", "Jordan", "Joseph", "Josh", "Julian", "Justin", "Kevin", "Kyle", "Landon",
  "Logan", "Lucas", "Malik", "Marcus", "Mason", "Matt", "Micah", "Miles", "Nathan", "Nick",
  "Noah", "Owen", "Parker", "Quinn", "Reggie", "Ryan", "Sam", "Sean", "Seth", "Terrell",
  "Travis", "Trey", "Tyler", "Victor", "Wesley", "Xavier", "Zach",
];
const LAST = [
  "Adams", "Allen", "Bailey", "Baker", "Barnes", "Bell", "Brooks", "Brown", "Bryant", "Butler",
  "Campbell", "Carter", "Clark", "Coleman", "Collins", "Cook", "Cooper", "Davis", "Dixon", "Edwards",
  "Ellis", "Evans", "Fields", "Fisher", "Ford", "Foster", "Gibson", "Graham", "Grant", "Gray",
  "Green", "Hall", "Harris", "Hayes", "Henderson", "Hill", "Holmes", "Howard", "Hughes", "Jackson",
  "James", "Jenkins", "Johnson", "Jones", "Kelly", "King", "Lewis", "Long", "Marshall", "Martin",
  "Mason", "Miller", "Mitchell", "Moore", "Morgan", "Morris", "Murphy", "Nelson", "Owens", "Parker",
  "Patterson", "Payne", "Perry", "Peterson", "Porter", "Powell", "Price", "Reed", "Reynolds", "Richardson",
  "Roberts", "Robinson", "Ross", "Russell", "Sanders", "Scott", "Simmons", "Smith", "Stewart", "Sullivan",
  "Taylor", "Thomas", "Thompson", "Turner", "Walker", "Wallace", "Ward", "Washington", "Watson", "Webb",
  "White", "Williams", "Wilson", "Wood", "Wright", "Young",
];

export function inventName(rng: Rng): string {
  return `${FIRST[Math.floor(rng() * FIRST.length)]} ${LAST[Math.floor(rng() * LAST.length)]}`;
}
