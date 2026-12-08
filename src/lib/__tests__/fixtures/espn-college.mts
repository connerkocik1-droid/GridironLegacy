/**
 * College football documents in the shapes ESPN's public JSON uses, for
 * Front Office's college parsers. Hand-built and small: three teams, a few
 * players, one page per stat family. The field names follow the documents
 * espn.com's college pages load; the first live run of
 * scripts/front-office/college.mts is the check that they have not moved.
 */
export const teamsDoc = {
  sports: [{
    leagues: [{
      teams: [
        { team: { id: "333", abbreviation: "ALA", displayName: "Alabama Crimson Tide", groups: { id: "8", parent: { id: "80" } } } },
        { team: { id: "2655", abbreviation: "TULN", displayName: "Tulane Green Wave" } },
        { team: { id: "87", abbreviation: "ND", displayName: "Notre Dame Fighting Irish", groups: { id: "18", parent: { id: "80" } } } },
        { team: { abbreviation: "NOID" } },
      ],
    }],
  }],
};

export const tulaneTeamDoc = { team: { id: "2655", groups: { id: "151", parent: { id: "80" } } } };

export const rosterDoc = {
  athletes: [
    {
      position: "offense",
      items: [
        { id: "4431", fullName: "Jalen Carter-Smith", position: { abbreviation: "QB" }, experience: { years: 3, displayValue: "Senior" },
          height: 74, weight: 218, birthPlace: { city: "Mobile", state: "AL" }, jersey: "2", dateOfBirth: "2003-06-11T07:00Z" },
        { id: "4432", fullName: "Marcus Bell", position: { abbreviation: "OL" }, experience: { displayValue: "Redshirt Sophomore" },
          height: 77, weight: 315, birthPlace: { city: "Houston", state: "Texas" } },
        { id: "4433", fullName: "Dee Young", position: { abbreviation: "WR" }, experience: { abbreviation: "FR" }, height: 71, weight: 180 },
      ],
    },
    {
      position: "defense",
      items: [
        { id: "4434", fullName: "Kobe Ward", position: { abbreviation: "DE" }, experience: { displayValue: "Junior" }, height: 76, weight: 255,
          birthPlace: { city: "Atlanta", state: "GA" } },
        { id: "4435", fullName: "Long Snapper", position: { abbreviation: "LS" }, experience: { displayValue: "Senior" } },
      ],
    },
  ],
};

/** One page of the passing family, the second of two. */
export const passingDoc = {
  pagination: { count: 2, limit: 1, page: 2, pages: 2 },
  categories: [
    { name: "general", names: ["gamesPlayed"] },
    { name: "passing", names: ["completions", "passingAttempts", "passingYards", "passingTouchdowns", "interceptions", "sacks"] },
    { name: "rushing", names: ["rushingAttempts", "rushingYards", "rushingTouchdowns"] },
  ],
  athletes: [
    {
      athlete: { id: "4431", displayName: "Jalen Carter-Smith", teamId: "333", position: { abbreviation: "QB" } },
      categories: [
        { name: "general", values: [13] },
        { name: "passing", values: [262, 391, "3,512", 31, 6, 22] },
        { name: "rushing", values: [98, 512, 9] },
      ],
    },
    { athlete: { displayName: "No id" }, categories: [] },
  ],
};

export const defenseDoc = {
  pagination: { pages: 1 },
  categories: [
    { name: "general", names: ["gamesPlayed"] },
    { name: "defensive", names: ["totalTackles", "defensiveSacks", "tacklesForLoss", "passesDefended", "fumblesForced"] },
    { name: "defensiveInterceptions", names: ["interceptions"] },
  ],
  athletes: [
    {
      athlete: { id: "4434", displayName: "Kobe Ward", team: { id: "333" }, position: { abbreviation: "DE" } },
      categories: [
        { name: "general", totals: ["12"] },
        { name: "defensive", totals: ["48", "11.5", "17", "3", "2"] },
        { name: "defensiveInterceptions", totals: ["0"] },
      ],
    },
    {
      athlete: { id: "4431", displayName: "Jalen Carter-Smith", teamId: "333", position: { abbreviation: "QB" } },
      categories: [{ name: "general", totals: ["99"] }],
    },
  ],
};
