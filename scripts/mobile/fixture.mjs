/**
 * Enough of a league that every page has something real to lay out.
 *
 * Deliberately hostile data: a twelve-team league rather than four, long
 * franchise names, long player names, and every panel populated. An empty
 * fixture lays out beautifully on a phone and proves nothing.
 */
export const ME = {
  id: "m0", slot: "T01", franchise: "Steel Cartel", league_id: "l1",
  name: "Conner", waiver_priority: 7,
};

const NAMES = [
  ["m0", "T01", "Conner", "Steel Cartel", "North"],
  ["m1", "T02", "Dana Whitfield", "Bay Area Brawlers", "North"],
  ["m2", "T03", "Open", "Open Team", "North"],
  ["m3", "T04", "Kim", "Kim's Very Long Franchise Name", "North"],
  ["m4", "T05", "Dana Kowalczyk", "Thunderbolts", "North"],
  ["m5", "T06", "Sam", "Riverside Rattlesnakes", "North"],
  ["m6", "T07", "Jo", "Nine Lives", "South"],
  ["m7", "T08", "Pat", "Gold Coast Gladiators", "South"],
  ["m8", "T09", "Chris", "Iron Rail", "South"],
  ["m9", "T10", "Morgan", "Dust Devils", "South"],
  ["m10", "T11", "Riley", "Harbour Hounds", "South"],
  ["m11", "T12", "Casey", "Northside Nomads", "South"],
];

export const MANAGERS = NAMES.map(([id, slot, name, franchise, division]) => ({
  id, slot, name, franchise, division,
}));

const ROSTER = [
  ["Jayden Daniels", "QB"], ["Jahmyr Gibbs", "RB"], ["Bijan Robinson", "RB"],
  ["Ja'Marr Chase", "WR"], ["Puka Nacua", "WR"], ["Brock Bowers", "TE"],
  ["James Cook III", "FLEX"], ["Marvin Harrison Jr.", "FLEX"],
  ["Brandon Aubrey", "K"], ["Baltimore Ravens D/ST", "D/ST"],
  ["Rome Odunze", "BENCH"], ["Tank Bigsby", "BENCH"], ["Trey McBride", "BENCH"],
  // Carries the draft pool's questionable flag and is on no injury report.
  // He is here so the audit can see a badge that should not be drawn: the
  // roster used to hold nobody in this state, which is why nothing caught
  // healthOf falling back to that flag for a hundred and thirty-eight players.
  ["Christian McCaffrey", "BENCH"],
  // Stashed on injured reserve and since cleared by the report — the case that
  // puts a roster back over its limit. Nothing held this state before, which
  // is why nothing caught a reserve that filled up and never emptied.
  ["Rashee Rice", "BENCH"],
];

const SETTINGS = {
  starters: { QB: 1, RB: 2, WR: 2, TE: 1, FLEX: 2, "D/ST": 1, K: 1 },
  bench: 10, ir: 2, rounds: 20, cinematicRounds: 3,
  // The clock is a ladder now. pickSeconds is kept beside it because a league
  // that has not been migrated still has only that, and the office has to lay
  // out either one without falling over.
  pickSeconds: 90,
  pickClock: [
    { throughRound: 4, seconds: 90 },
    { throughRound: 10, seconds: 75 },
    { throughRound: null, seconds: 60 },
  ],
  regularWeeks: 16, waiverDays: 1, tradeDeadlineWeek: 14,
};

// A side of a fixture, as api/schedule sends one: the score, where the week is
// expected to finish, how much football is left, and the record under the name.
const side = (m, points, extra = {}) => ({
  ...m,
  claimed: m.name !== "Open",
  points,
  record: { w: 2, l: 1, t: 0 },
  projected: null,
  yetToPlay: null,
  inPlay: null,
  ...extra,
});
/** A side in the week being played, which is the only week with an outlook. */
const livingSide = (m, points, projected, yetToPlay, inPlay = 0) =>
  side(m, points, { projected, yetToPlay, inPlay });
/** An 8x8 gradient, small enough to read in a diff and real enough to quantise. */
const LOGO = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAlklEQVR4nBXKIRXDUAxA0YqokuGI2ImKoKHinAkoDJiAoaAJGAisgkiYjez9i++2yzU3+c5dPvOQ95zympRzLnnOT47ZdiUoQQlKUIISlKArGMEIRjCCEYxgBFvBCU5wghOc4AQn+ApBCEIQghCEIAQhVkhCEpKQhCQkIQm5QhGKUIQiFKEIRagVmtCEJjShCU1oQh/zB74WqMHlwy98AAAAAElFTkSuQmCC";

const ago = (mins) => new Date(Date.now() - mins * 60_000).toISOString();

// The recap's own table. Built rather than typed out: twelve franchises over
// three weeks is thirty-six numbers, and the shape of the season matters more
// than any one of them. m0 wins weeks 1 and 3 and loses week 2, which gives
// the strip a real streak to read and the standings a real move to report.
const RECAP_WEEKS = [1, 2, 3];
const RECAP_SCORES = MANAGERS.map((m, i) =>
  RECAP_WEEKS.map((w) => Math.round((100 + i * 2.4 + w * 3.1) * 10) / 10));
// m0 takes weeks 1 and 3 and drops week 2, whatever the generated numbers say.
RECAP_SCORES[0] = [128.4, 96.2, 131.6];
RECAP_SCORES[1] = [119.7, 140.8, 118.4];
// Somebody else posts the week's best, so the crown beat has a name on it that
// is not the reader's.
RECAP_SCORES[3][2] = 152.9;

const RECAP_GAMES = RECAP_WEEKS.flatMap((w) =>
  // m0 plays m1 every week: a rematch, which is one of the branches.
  MANAGERS.filter((_, i) => i % 2 === 0).map((m, pair) => ({
    week: w,
    home: MANAGERS[pair * 2].id,
    away: MANAGERS[pair * 2 + 1].id,
    homePoints: RECAP_SCORES[pair * 2][w - 1],
    awayPoints: RECAP_SCORES[pair * 2 + 1][w - 1],
    playoff: false,
  })));

export const RECAP = {
  opensAt: Date.now() - 3_600_000,
  recap: {
    week: 3,
    meId: "m0",
    teams: MANAGERS.map((m) => ({ id: m.id, franchise: m.franchise, owner: m.name, slot: m.slot, division: m.division })),
    // Six of twelve make it, over a thirteen-week regular season.
    playoffTeams: 6,
    regularWeeks: 13,
    games: RECAP_GAMES,
    // The frozen best-ball lineup, out of points order the way the snapshot
    // arrives — the MVP has to be derived, not taken off the top.
    myWeek: [
      { name: "Bijan Robinson", position: "RB", team: "ATL", points: 25.1 },
      { name: "Trey McBride", position: "TE", team: "ARI", points: 11.0 },
      { name: "Jayden Daniels", position: "QB", team: "WSH", points: 34.7 },
      { name: "Brock Bowers", position: "TE", team: "LV", points: 12.3 },
      { name: "Ja'Marr Chase", position: "WR", team: "CIN", points: 27.8 },
      { name: "Jahmyr Gibbs", position: "RB", team: "DET", points: 20.7 },
    ],
    next: { week: 4, opponentId: "m1", kickoff: new Date(Date.now() + 3 * 86_400_000).toISOString() },
  },
};

/**
 * The league's scored pool, as /api/rankings answers it.
 *
 * Exported because a check sometimes needs a bigger pool than this one —
 * My Team's position ranks are a claim about the league rather than about a
 * roster, and that claim is only visible when the two differ. Overridden by
 * spreading this rather than by re-fetching: a route handler that fetches
 * goes past the fixture to the real server, and gets a real answer.
 */
export const RANKINGS = {
  points: {
    "Rome Odunze": { total: 61.4, games: 2 },
    "Ja'Marr Chase": { total: 48.2, games: 2 },
    "Puka Nacua": { total: 41.9, games: 2 },
    "Marvin Harrison Jr.": { total: 22.6, games: 2 },
    "Jahmyr Gibbs": { total: 55.8, games: 2 },
    "Tank Bigsby": { total: 18.4, games: 2 },
    "Brock Bowers": { total: 37.1, games: 2 },
    "Trey McBride": { total: 29.5, games: 2 },
    "Jayden Daniels": { total: 52.3, games: 2 },
    // Nobody owns him, and he is the biggest climb in the league by a
    // distance: QB59 off the board, top of the position on points. Best
    // Value is about somebody's draft coming off, so he must not win it.
    "Kyle McCord": { total: 70.2, games: 2 },
  },
  // What they actually did on the field, this season, which is what the
  // rate columns are worked out from. Two games each, and the receivers
  // deliberately not in points order: a board sorted on catches must be
  // visibly a different board from one sorted on points.
  played: {
    "Rome Odunze": {
      line: { receptions: 9, targets: 14, recYards: 148, recTd: 2, carries: 0, rushYards: 0, rushTd: 0 },
      games: { receptions: 2, targets: 2, recYards: 2, recTd: 2, carries: 2, rushYards: 2, rushTd: 2 },
    },
    "Ja'Marr Chase": {
      line: { receptions: 18, targets: 26, recYards: 210, recTd: 1, carries: 0, rushYards: 0, rushTd: 0 },
      games: { receptions: 2, targets: 2, recYards: 2, recTd: 2, carries: 2, rushYards: 2, rushTd: 2 },
    },
    "Puka Nacua": {
      line: { receptions: 14, targets: 19, recYards: 166, recTd: 0, carries: 1, rushYards: 8, rushTd: 0 },
      games: { receptions: 2, targets: 2, recYards: 2, recTd: 2, carries: 1, rushYards: 1, rushTd: 1 },
    },
    "Jayden Daniels": {
      line: { passYards: 512, passTd: 5, attempts: 62, completions: 43 },
      games: { passYards: 2, passTd: 2, attempts: 2, completions: 2 },
    },
  },
  rostered: Object.fromEntries(
    ROSTER.map(([n]) => [n, "Steel Cartel"]),
  ),
  // Twelve franchises to field anybody, which is what turns a rank into a
  // tier. Off the managers rather than off the rosters, the way the route
  // answers it — a league with an open seat still fields that seat's slots.
  teams: MANAGERS.length,
  basis: "league",
};

/**
 * A published Pylon Report, two weeks deep so the arrows have something to be
 * measured against. Taken from the real sheet: the college board's top five
 * and the NFL board's, with the honourable mentions at sixteen to twenty.
 */
const REPORT_TEAMS = {
  college: ["Georgia", "Miami", "Texas", "Ohio State", "Notre Dame"],
  nfl: ["San Francisco 49ers", "Chicago Bears", "Kansas City Chiefs",
        "Jacksonville Jaguars", "Seattle Seahawks"],
};

const REPORT_HM = {
  college: ["Louisville", "SMU", "Utah", "Iowa", "Missouri"],
  nfl: ["New England Patriots", "Carolina Panthers", "Pittsburgh Steelers",
        "Houston Texans", "New York Jets"],
};

const board = (teams, hm, note) => ({
  ranked: teams.map((team, i) => ({
    rank: i + 1,
    team,
    record: i % 2 ? "1-0" : "2-0",
    // Not every team gets a write-up: a row with nothing behind it must not
    // pretend to open.
    note: i === 4 ? "" : `${note} ${team} did something worth a paragraph.`,
  })),
  // Past the end of whatever this board holds. Sixteen was right when both
  // boards ran fifteen deep; the ranks now differ per board, and a mention
  // numbered inside the ranking above it is a fixture describing nothing real.
  honorable: hm.map((team, i) => ({ rank: teams.length + 1 + i, team, record: "1-1", note: "" })),
});

export const REPORT = {
  isCommissioner: true,
  report: {
    week: 2,
    publishedAt: new Date(Date.now() - 3 * 3_600_000).toISOString(),
    against: 1,
    college: board(REPORT_TEAMS.college, REPORT_HM.college, "College:"),
    nfl: board(REPORT_TEAMS.nfl, REPORT_HM.nfl, "NFL:"),
    // Every kind of arrow, so none of them is drawn only in theory: a climb,
    // a fall, a team that held, a newcomer, and an honourable mention that
    // broke into the fifteen.
    moves: {
      college: {
        georgia: { kind: "held" },
        miami: { kind: "up", places: 4 },
        texas: { kind: "down", places: 1 },
        "ohio state": { kind: "new" },
        "notre dame": { kind: "up", places: 12 },
        louisville: { kind: "down", places: 3 },
      },
      nfl: {
        "san francisco 49ers": { kind: "held" },
        "chicago bears": { kind: "up", places: 6 },
        "kansas city chiefs": { kind: "down", places: 2 },
        "jacksonville jaguars": { kind: "new" },
        "seattle seahawks": { kind: "up", places: 1 },
      },
    },
  },
};

/**
 * The four states a player's profile can be in, keyed by name so one check can
 * walk all of them. Anybody not named here is one of this manager's own.
 */
const FREE_AGENT = {
  where: "free", locked: false, irEligible: false, onIr: false,
  irRoom: true, rosterRoom: true, claim: false, clearsAt: null, tradeWith: null,
};

const PROFILE_STATE = {
  // Somebody else's. One thing you can do about that.
  "Held Elsewhere": {
    owner: { id: "m3", slot: "T04", franchise: "Kim's Very Long Franchise Name", mine: false, lineupSlot: "WR" },
    actions: { ...FREE_AGENT, where: "theirs", tradeWith: "m3" },
  },
  // On the wire, so an add is a claim.
  "On The Wire": {
    owner: null,
    actions: { ...FREE_AGENT, claim: true, clearsAt: new Date(Date.now() + 5 * 3_600_000).toISOString() },
  },
  // Free, hurt enough for the reserve, and this manager has no room left on
  // the roster — which is the case the reserve exists for.
  "Hurt And Free": {
    owner: null,
    actions: { ...FREE_AGENT, irEligible: true, rosterRoom: false },
  },
  // One of this manager's own, whose club has kicked off.
  "Already Playing": {
    owner: { slot: "T01", franchise: "Steel Cartel", mine: true, lineupSlot: "WR" },
    actions: { ...FREE_AGENT, where: "mine", locked: true },
  },
  // One of this manager's own, hurt, with room on the reserve.
  "Hurt And Mine": {
    owner: { slot: "T01", franchise: "Steel Cartel", mine: true, lineupSlot: "BENCH" },
    actions: { ...FREE_AGENT, where: "mine", irEligible: true },
  },
  // Already stashed there.
  "On My Reserve": {
    owner: { slot: "T01", franchise: "Steel Cartel", mine: true, lineupSlot: "IR" },
    actions: { ...FREE_AGENT, where: "mine", irEligible: true, onIr: true },
  },
};

export function routes(page, over = {}) {
  const json = (body) => (r) => r.fulfill({ json: body });

  // The email a manager has given, so the settings panel has something to show
  // and the form starts in the state a returning manager actually sees.
  let managerEmail = "conner@example.com";
  let managerWantsMail = true;

  // Who the browser thinks is signed in. The Supabase stand-in has an authed
  // flag of its own, but that only reaches what the server renders — this is
  // what every client component asking useMe() gets, and until it could say
  // "nobody" the signed-out screen was only half signed out. Anything whose
  // visibility depends on being signed in, like the bottom tab bar, was
  // measured in the wrong state.
  page.route("**/api/auth/me", (r) =>
    r.fulfill({ json: {
      manager: over.signedOut
        ? null
        : {
            ...ME, is_commissioner: true, ready: false, logo: null,
            email: managerEmail, email_notices: managerWantsMail,
            // Owing, so the band at the top of the home page is measured
            // rather than merely written. over.duesPaid tries the other side.
            dues_paid: over.duesPaid === true,
          },
      configured: true,
      // Which of the two the fourth tab is. The fixture league is mid-season
      // and its commissioner has given the word, so the tab is Moves — except
      // on the runs that exist to measure the draft room, where the league has
      // plainly not given it yet.
      movesTab: over.draftState == null && !over.myTurn && !over.preseason,
      // The league is collecting. over.noDues is a league that does not.
      duesNote: over.noDues ? null : "$50 to @conner on Venmo by 1 September.",
    } }),
  );

  page.route("**/api/profile", (r) => {
    const body = JSON.parse(r.request().postData() ?? "{}");
    if (body.email !== undefined) managerEmail = body.email || null;
    if (body.emailNotices !== undefined) managerWantsMail = body.emailNotices;
    return r.fulfill({ json: {
      ok: true,
      franchise: body.franchise ?? ME.franchise,
      email: managerEmail,
      emailNotices: managerWantsMail,
    } });
  });
  // One franchise with a real picture, so the retro theme's sprite filter
  // has something to convert. A data URI rather than a file: the canvas
  // path has to be exercised somewhere the network is not, and a crest in
  // this app is a data URI in the league's own database anyway.
  page.route("**/api/logos", json({ logos: { STL: LOGO } }));
  // The injury report, with one of each state that draws a badge — so any
  // screen showing players shows every colour the badge can be.
  page.route("**/api/player-status", json({
    statuses: {
      "puka nacua": { status: "questionable", detail: "Questionable", note: "Knee" },
      "james cook": { status: "out", detail: "Out", note: "Ankle" },
      "trey mcbride": { status: "ir", detail: "Injured Reserve", note: "Back" },
      "tank bigsby": { status: "suspended", detail: "Suspension", note: "" },
    },
    fetchedAt: new Date().toISOString(),
  }));

  page.route("**/api/player/**", (r) => {
    const name = decodeURIComponent((r.request().url().split("/api/player/")[1] ?? "").split("?")[0]);

    // Draftable, but with no 2025 line in the historical pool — which is most
    // of the pool, since it keeps standout seasons rather than every season.
    // The page has to say the season is missing rather than leave a gap.
    if (name === "Blank Slate") {
      return r.fulfill({ json: {
        profile: {
          name, found: true, position: "TE", team: "NYJ", bye: 9,
          headshot: "", teamLogo: "",
          adp: 180, posRank: "TE22", rostered: 4.1,
          archetype: "Depth Piece", insight: "A body at the position.",
          career: [],
        },
        news: [], season: { year: 2026, total: 0, best: 0, statLine: "", weeks: [] },
        owner: null,
        actions: FREE_AGENT,
      } });
    }

    // A player the pool never heard of: claimed off waivers, never draftable.
    // His page has to render anyway, and has to promise nothing.
    if (name === "Nobody At All") {
      return r.fulfill({ json: {
        profile: {
          name, found: false, position: "", team: "", bye: null,
          headshot: "", teamLogo: "",
          adp: null, posRank: null, rostered: null,
          archetype: null, insight: null, career: [],
        },
        news: [], season: null, owner: null, actions: FREE_AGENT,
      } });
    }

    return r.fulfill({ json: {
      profile: {
        name, found: true, position: "WR", team: "LAR", bye: 11,
        headshot: "", teamLogo: "",
        adp: 6.5, posRank: "WR4", rostered: 99.9,
        archetype: "Volume Machine",
        insight: "Carries an injury designation and the market has not moved off him.",
        career: [
          { year: 2025, team: "LAR", position: "WR",
            line: "105 rec · 1,486 yds · 14.2 Y/R · 6 TD",
            line2: "160 tgt · 27.1% share · 274.6 FPTS · 16.2/G", era: "2020s" },
        ],
      },
      news: [],
      season: { year: 2026, total: 48.6, best: 22.4,
        statLine: "25 tgt · 19 rec · 302 rec yds · 1 rec TD",
        weeks: [
        { week: 1, points: 22.4, statLine: "11 tgt \u00b7 9 rec \u00b7 140 rec yds \u00b7 1 rec TD", stats: null },
        { week: 2, points: 14.8, statLine: "8 tgt \u00b7 6 rec \u00b7 88 rec yds", stats: null },
        { week: 3, points: 11.4, statLine: "6 tgt \u00b7 4 rec \u00b7 74 rec yds", stats: null },
      ] },
      ...PROFILE_STATE[name] ?? {
        owner: { slot: "T01", franchise: "Steel Cartel", mine: true, lineupSlot: "WR" },
        actions: {
          where: "mine", locked: false, irEligible: false, onIr: false,
          irRoom: true, rosterRoom: true, claim: false, clearsAt: null, tradeWith: null,
        },
      },
    } });
  });


  // A watchlist with everything on it that a row can be: somebody else's
  // player, one of your own, a free agent, and one sitting on the wire — plus
  // the longest names in the pool, since this page is mostly names.
  page.route("**/api/watchlist**", (r) =>
    r.request().method() === "GET"
      ? r.fulfill({
          json: {
            players: [
              "Marquez Valdes-Scantling", "Jacory Croskey-Merritt",
              "Jaxon Smith-Njigba", "Marvin Harrison Jr.",
            ],
            watching: [
              { name: "Marquez Valdes-Scantling", addedAt: ago(300),
                owner: { id: "m3", slot: "T04", franchise: "Kim's Very Long Franchise Name", mine: false },
                clearsAt: null },
              { name: "Jacory Croskey-Merritt", addedAt: ago(600), owner: null,
                clearsAt: new Date(Date.now() + 36e5).toISOString() },
              { name: "Jaxon Smith-Njigba", addedAt: ago(900), owner: null, clearsAt: null },
              { name: "Marvin Harrison Jr.", addedAt: ago(1200),
                owner: { id: "m0", slot: "T01", franchise: "Steel Cartel", mine: true },
                clearsAt: null },
            ],
          },
        })
      : r.fulfill({ json: { ok: true } }),
  );

  // The commissioner's scoring check. Hostile on purpose in the way that page
  // can actually be hostile: long names, a defense whose name is three words
  // and a suffix, deep breakdowns, and raw ESPN columns that want to run off
  // the side of a phone.
  const term = (stat, rule, points) => ({ stat, rule, points });
  const preseasonPlayer = (name, team, position, workload, points, terms, raw, source = "espn") => ({
    name, team, position, positionSource: source, workload, points,
    statLine: terms.map((t) => t.stat).join(" \u00b7 "),
    terms, raw, gameId: "401671800",
  });

  const psPlayers = [
    preseasonPlayer("Jacory Croskey-Merritt", "WSH", "QB", 43, 20, [
      term("250 pass yds", "\u00f7 25", 10), term("1 pass TD", "\u00d7 4", 4),
      term("2 interceptions", "\u00d7 -2", -4), term("40 rush yds", "\u00f7 10", 4),
      term("1 rush TD", "\u00d7 6", 6),
    ], [
      { group: "passing", stats: { "C/ATT": "22/35", YDS: "250", AVG: "7.1", TD: "1", INT: "2" } },
      { group: "rushing", stats: { CAR: "8", YDS: "40", AVG: "5.0", TD: "1", LONG: "12" } },
    ]),
    preseasonPlayer("Marquez Valdes-Scantling", "NO", "WR", 21, 17.5, [
      term("100 rec yds", "\u00f7 10", 10), term("1 rec TD", "\u00d7 6", 6),
      term("3 catches", "\u00d7 0.5", 1.5),
    ], [
      { group: "receiving", stats: { REC: "3", YDS: "100", AVG: "33.3", TD: "1", LONG: "62", TGTS: "5" } },
    ]),
    preseasonPlayer("Brandon Aubrey", "DAL", "K", 5, 13, [
      term("54 yd FG", "50+", 5), term("52 yd FG", "50+", 5),
      term("22 yd FG", "under 50", 3), term("1 missed FG", "\u00d7 -1", -1),
      term("1 XP", "\u00d7 1", 1),
    ], [{ group: "kicking", stats: { FG: "3/4", PCT: "75.0", LONG: "54", XP: "1/1", PTS: "10" } }]),
    preseasonPlayer("Jacksonville Jaguars D/ST", "JAX", "D/ST", 0, 10, [
      term("3 sacks", "\u00d7 1", 3), term("2 interceptions", "\u00d7 2", 4),
      term("1 fumble recovered", "\u00d7 2", 2), term("15 allowed", "14-20", 1),
    ], []),
    // The two rows that are not ESPN's own answer, so the page has to lay both
    // out: one the draft pool named, and one nobody could. The second is the
    // row that used to carry a guessed position — it now carries an admitted
    // blank, and the check reads it to make sure the guess has not come back.
    preseasonPlayer("Bhayshul Tuten", "JAX", "RB", 12, 8.4, [
      term("58 rush yds", "\u00f7 10", 5.8), term("26 rec yds", "\u00f7 10", 2.6),
    ], [{ group: "rushing", stats: { CAR: "12", YDS: "58", AVG: "4.8", TD: "0", LONG: "9" } }],
      "pool"),
    preseasonPlayer("Tanner Mordecai", "SF", "", 7, 3.1, [
      term("31 rec yds", "\u00f7 10", 3.1),
    ], [{ group: "receiving", stats: { REC: "3", YDS: "31", AVG: "10.3", TD: "0", LONG: "14", TGTS: "5" } }],
      "unknown"),
  ];

  page.route("**/api/admin/preseason**", json({
    week: 3, found: true, format: "ppr",
    games: [{ id: "401671800", label: "BUF 15 @ KC 24", state: "post", detail: "Final" }],
    players: psPlayers,
    // Nobody appears twice, because the real lineup builder will not do that
    // and a fixture that shows it teaches the audit to accept it.
    lineup: [
      { slot: "QB", player: psPlayers[0] },
      { slot: "RB", player: null },
      { slot: "RB", player: null },
      { slot: "WR", player: psPlayers[1] },
      { slot: "WR", player: null },
      { slot: "TE", player: null },
      { slot: "FLEX", player: null },
      { slot: "FLEX", player: null },
      { slot: "D/ST", player: psPlayers[3] },
      { slot: "K", player: psPlayers[2] },
    ],
    total: 60.5,
    failed: [], unattributed: [],
    fetchedAt: new Date().toISOString(),
  }));


  page.route("**/api/notices", (r) =>
    r.request().method() === "POST"
      ? r.fulfill({ json: { ok: true, read: 2 } })
      : r.fulfill({ json: {
          unread: 2,
          notices: [
            { id: "n1", kind: "draft", body: "You are on the clock.", href: "/draft",
              read_at: null, created_at: ago(3) },
            { id: "n2", kind: "waiver",
              body: "Your claim for Ashton Jeanty did not go through: That player is already rostered",
              href: "/free-agents", read_at: null, created_at: ago(300) },
          ],
        } }));

  const story = (id, headline, players) => ({
    id, headline,
    description: `Something happened involving ${players.join(" and ") || "nobody in particular"}.`,
    published: ago(90), byline: "ESPN", link: "https://example.com", image: null, players,
  });
  page.route("**/api/news", json({
    stories: [
      story("s1", "Bijan Robinson carries a heavy load again in a headline long enough to wrap", ["Bijan Robinson"]),
      story("s2", "Marvin Harrison Jr. is limited in practice", ["Marvin Harrison Jr."]),
      story("s3", "A league-wide rule change lands", []),
      story("s4", "Ashton Jeanty impresses", ["Ashton Jeanty"]),
    ],
    // Reached. The route answers 200 either way, so this flag is the only
    // thing separating a quiet wire from an unreachable one.
    ok: true,
  }));
  page.route("**/api/activity**", json({
    me: { id: "m0" }, managers: MANAGERS, total: 4, page: 0, hasMore: false,
    entries: [
      { id: "e1", kind: "trade", player: "Bijan Robinson", at: ago(20), managerId: "m0",
        franchise: "Steel Cartel", who: "Conner", mine: true,
        from: "Kim's Very Long Franchise Name", toWaivers: false, clearsAt: null, isPick: false },
      { id: "e2", kind: "trade", player: "2027 round 2 pick", at: ago(20), managerId: "m3",
        franchise: "Kim's Very Long Franchise Name", who: "Kim", mine: false,
        from: "Steel Cartel", toWaivers: false, clearsAt: null, isPick: true },
      { id: "e3", kind: "waiver", player: "Jayden Reed", at: ago(200), managerId: "m5",
        franchise: "Riverside Rattlesnakes", who: "Sam", mine: false, from: null,
        toWaivers: false, clearsAt: null, isPick: false },
      { id: "e4", kind: "drop", player: "Marvin Harrison Jr.", at: ago(900), managerId: "m0",
        franchise: "Steel Cartel", who: "Conner", mine: true, from: null,
        toWaivers: true, clearsAt: ago(-1400), isPick: false },
    ],
  }));

  // A league that has not drafted yet: no schedule, no scores, nothing graded,
  // and draft night still to come. It is the state every league is in on the
  // day the other eleven managers first sign in, and the home page looks
  // completely different in it.
  const preseasonHome = {
    meId: "m0",
    league: {
      name: "Pylon Fantasy", season: 2026,
      draftAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
      draftState: "pending",
    },
    week: null, games: [], byes: [], trades: [],
    live: false, started: false, weekPhase: "upcoming",
    leaders: [], leaderBasis: "projected", power: [], played: false,
  };

  page.route("**/api/home", over.preseason ? json(preseasonHome) : json({
    meId: "m0",
    // draftState "complete" is the ordinary case for a league playing a week,
    // and it is what keeps the draft band off the home page here. The band's
    // own states are driven from a copy of this feed in its own check.
    league: {
      name: "Pylon Fantasy", season: 2026,
      draftAt: "2026-08-22T23:00:00Z", draftState: "complete",
    },
    week: 3,
    live: true, started: true, weekPhase: "live",
    games: MANAGERS.filter((_, i) => i % 2 === 0).map((m, i) => ({
      final: i > 0, mine: i === 0,
      home: { ...m, total: 104.6 - i * 9 },
      away: { ...MANAGERS[i * 2 + 1], total: 98.2 - i * 7 },
    })),
    byes: [],
    // Two offers, one of them a counter, with the longest names in the league
    // on both sides: this card sits under the score on the first screen
    // anybody sees, so it is the one that must not push the page sideways.
    trades: [
      { id: "t1", from: "Kim's Very Long Franchise Name", countered: false,
        get: ["Marvin Harrison Jr."], give: ["Jahmyr Gibbs", "Rome Odunze"],
        getPicks: 1, givePicks: 0 },
      { id: "t2", from: "Gold Coast Gladiators", countered: true,
        get: ["Brock Bowers", "Tank Bigsby", "Trey McBride"], give: [],
        getPicks: 0, givePicks: 2 },
    ],
    // Two other managers' deals, out for a vote this one has not cast. The
    // longest franchise names in the league again, on both halves of the same
    // card, because a ballot names two teams where an offer names one.
    ballots: [
      { id: "b1", from: "Kim's Very Long Franchise Name", to: "Gold Coast Gladiators",
        fromGives: ["Jahmyr Gibbs"], toGives: ["Brock Bowers", "Tank Bigsby"],
        fromGivesPicks: 2, toGivesPicks: 1,
        vetoes: 3, approvals: 1, bar: 4,
        // Half past the hour, so the card's rounding has an unambiguous
        // answer and the check is not racing the page's own render.
        closesAt: new Date(Date.now() + 14.5 * 3_600_000).toISOString() },
      // One side sending nothing at all: the shape a league actually vetoes,
      // and the one that reads as a broken card if an empty half goes blank.
      { id: "b2", from: "Rust Belt Rhinos", to: "Bayou Bengals",
        fromGives: [], toGives: ["Rome Odunze"],
        fromGivesPicks: 0, toGivesPicks: 0,
        vetoes: 0, approvals: 0, bar: 4,
        closesAt: new Date(Date.now() + 40 * 60_000).toISOString() },
    ],
    leaders: ["QB", "RB", "WR", "TE", "K", "D/ST"].map((position) => ({
      position,
      player: { name: "Marvin Harrison Jr.", team: "ARI", points: 88.4,
        franchise: "Kim's Very Long Franchise Name", managerSlot: "T04" },
    })),
    leaderBasis: "scored",
    power: MANAGERS.map((m, i) => ({
      id: m.id, slot: m.slot, franchise: m.franchise, name: m.name,
      rank: i + 1, rating: 90 - i * 6, wins: 12 - i, losses: i, ties: 0,
      pointsFor: 340 - i * 12, mine: i === 0,
      // The same four as the League tab, so the two pages agree about who is
      // about rather than each having its own opinion. Never the open seat:
      // an unclaimed franchise has nobody to be here, and the home strip
      // would otherwise print a manager called "Open".
      online: i < 5 && m.name !== "Open",
      // Up, down, and unmoved: all three chips have to be measured.
      movement: i === 0 ? 2 : i === 1 ? -3 : i === 2 ? null : (i % 3) - 1,
      avgAge: 24.6 + (i % 5) * 0.9,
    })),
    // The next five weeks, which is what the hero pages through.
    upcoming: [0, 1, 2, 3, 4].map((n) => ({
      week: 3 + n,
      atHome: n % 2 === 0,
      live: n === 0,
      opponent: {
        id: MANAGERS[n + 1].id,
        franchise: MANAGERS[n + 1].franchise,
        name: MANAGERS[n + 1].name,
        record: { w: 2 - (n % 3), l: n % 3, t: 0 },
      },
      mine: { total: 118.4 - n * 2.1, record: { w: 2, l: 1, t: 0 } },
      theirs: { total: 111.2 + n * 3.4 },
      pointsForGap: 64.8 - n * 24,
      margin: 7.2 - n * 3.1,
      winProbability: 0.57 - n * 0.05,
    })),
    played: true,
  }));

  // Week one, in play, nothing settled — the state the league is actually in
  // on the first Sunday, and the one that had the Overview showing "nothing
  // has been graded yet" all week. Reached with ?ungraded=1.
  page.route("**/api/schedule", (r) => {
    if (page.url().includes("ungraded=1")) {
      return r.fulfill({ json: {
        meId: "m0", league: { name: "Pylon Fantasy", season: 2026 },
        weeks: [1], liveWeek: 1,
        games: [
          { week: 1, final: false, divisional: false, live: true, mine: true,
            home: livingSide(MANAGERS[0], 44.1, 113.7, 5, 2),
            away: livingSide(MANAGERS[7], 30.0, 125.1, 6, 1),
            winProbability: 0.44 },
        ],
      } });
    }
    return r.fulfill({ json: SEASON_SO_FAR });
  });

  const SEASON_SO_FAR = {
    meId: "m0", league: { name: "Pylon Fantasy", season: 2026 },
    weeks: [1, 2, 3], liveWeek: 3,
    games: [
      { week: 1, final: true, divisional: true, live: false, mine: true,
        home: side(MANAGERS[0], 120.4), away: side(MANAGERS[3], 98.0),
        winProbability: 1 },
      { week: 1, final: true, divisional: false, live: false, mine: false,
        home: side(MANAGERS[2], 61.2), away: side(MANAGERS[5], 88.0),
        winProbability: 0 },
      // A second graded week, so somebody is on a run of two. With one week
      // played every streak is one, and the Overview's streak card has
      // nothing to say — which is how it went untested.
      { week: 2, final: true, divisional: false, live: false, mine: true,
        home: side(MANAGERS[0], 131.6), away: side(MANAGERS[2], 92.4),
        winProbability: 1 },
      { week: 2, final: true, divisional: false, live: false, mine: false,
        home: side(MANAGERS[5], 104.9), away: side(MANAGERS[3], 77.1),
        winProbability: 1 },
      { week: 3, final: false, divisional: false, live: true, mine: true,
        home: livingSide(MANAGERS[0], 44.1, 113.7, 5, 2),
        away: livingSide(MANAGERS[7], 30.0, 125.1, 6, 1),
        winProbability: 0.44 },
      // Two other franchises, which is the case the card exists for: pressing
      // it must open their game and not the reader's own.
      { week: 3, final: false, divisional: true, live: true, mine: false,
        home: livingSide(MANAGERS[4], 51.8, 108.2, 4, 1),
        away: livingSide(MANAGERS[9], 66.3, 118.9, 3, 2),
        winProbability: 0.37 },
      // The rest of the reader's season, so the Season view has weeks to come
      // to show: an opponent and a record each, no score yet.
      ...Array.from({ length: 11 }, (_, i) => ({
        week: i + 4, final: false, divisional: i % 3 === 0, live: false, mine: true,
        home: side(MANAGERS[0], null), away: side(MANAGERS[(i % 11) + 1], null),
        winProbability: null,
      })),
    ],
    regularWeeks: 14, playoffTeams: 6,
  };

  page.route("**/api/league", json({
    meId: "m0", league: { name: "Pylon Fantasy", season: 2026, settings: SETTINGS },
    weeksScored: 3, played: true,
    franchises: MANAGERS.map((m, i) => ({
      ...m, id: m.id, claimed: m.name !== "Open", isCommissioner: i === 0,
      // Four of them are here, which is what the header counts and what the
      // dots beside the franchise names have to line up with.
      online: i < 5 && m.name !== "Open",
      lastSeen: i < 4 ? new Date().toISOString() : null,
      pointsFor: 340 - i * 12,
      record: { wins: 12 - i, losses: i, ties: 0, divWins: 4, divLosses: 1,
        pointsFor: 340 - i * 12, pointsAgainst: 250 + i * 8 },
      // Every shape the strip can take, including a tie and a short run: a
      // franchise with two results must not be drawn as one with five.
      form: ["W", "L", "W", "T", "W"].slice(0, Math.max(2, 5 - (i % 4))),
      roster: ROSTER.map(([n, s]) => ({ name: n, slot: s, acquired: "draft" })),
    })),
  }));

  // The postseason, in either of its two shapes. By default a live one, in its
  // second week: the wild card played, the semi-finals on, and the placement
  // and consolation games beside them. With `over.playoffs: "picture"`, the
  // regular season still running and the picture of who would make it.
  const seat = (id, seed, points) => ({
    id, franchise: MANAGERS.find((m) => m.id === id).franchise,
    who: null, seed, mine: id === "m0", points,
  });
  const PICTURE_ORDER = ["m0", "m7", "m3", "m8", "m5", "m10", "m1", "m9", "m4", "m6", "m11", "m2"];
  const MARKS = { m0: "z", m7: "y", m3: "x", m6: "e", m11: "e", m2: "e" };
  page.route("**/api/playoffs", json(over.playoffs === "picture" ? {
    seeded: false, season: 2026, me: { id: "m0" },
    champions: [{ season: 2025, manager_id: "m8", franchise: "Iron Rail", decided_at: "2026-01-05" }],
    picture: {
      field: 6, rounds: 3, byes: 2, regularWeeks: 14, weeksLeft: 2,
      rows: PICTURE_ORDER.map((id, i) => {
        const m = MANAGERS.find((x) => x.id === id);
        const mark = MARKS[id] ?? null;
        return {
          ...seat(id, i + 1), seed: i + 1, inField: i < 6, bye: i < 2, divisionLeader: i < 2,
          status: { z: "bye", y: "division", x: "clinched", e: "eliminated" }[mark] ?? (i < 6 ? "in" : "out"),
          mark, behind: i < 6 ? null : Math.min(i - 5, 3), division: m.division,
          record: { wins: 11 - i, losses: 1 + i, ties: 0 },
        };
      }),
      firstRound: [
        { week: 15, home: seat("m3", 3), away: seat("m10", 6) },
        { week: 15, home: seat("m8", 4), away: seat("m5", 5) },
      ],
      consolation: [
        { home: seat("m1", 7), away: seat("m2", 12) },
        { home: seat("m9", 8), away: seat("m11", 11) },
        { home: seat("m4", 9), away: seat("m6", 10) },
      ],
    },
  } : {
    seeded: true, season: 2026, me: { id: "m0" }, field: 6, rounds: 3, byes: 2,
    roundWeeks: [15, 16, 17],
    champions: [{ season: 2025, manager_id: "m8", franchise: "Iron Rail",
      decided_at: "2026-01-05" }],
    seeds: [
      { seed: 1, ...seat("m0", 1), bye: true, status: "alive", outIn: null },
      { seed: 2, ...seat("m3", 2), bye: true, status: "alive", outIn: null },
      { seed: 3, ...seat("m5", 3), bye: false, status: "alive", outIn: null },
      { seed: 4, ...seat("m7", 4), bye: false, status: "out", outIn: 1 },
      { seed: 5, ...seat("m8", 5), bye: false, status: "alive", outIn: null },
      { seed: 6, ...seat("m10", 6), bye: false, status: "out", outIn: 1 },
    ],
    drawn: [
      { round: 1, games: [
        { id: "g1", week: 15, final: true, winner: "m5", onSeed: false,
          home: seat("m5", 3, 121.4), away: seat("m10", 6, 98.2) },
        { id: "g2", week: 15, final: true, winner: "m8", onSeed: true,
          home: seat("m7", 4, 110.0), away: seat("m8", 5, 110.0) },
      ] },
      { round: 2, games: [
        { id: "g3", week: 16, final: false, winner: null, onSeed: false,
          home: seat("m0", 1, 44.2), away: seat("m8", 5, 51.8) },
        { id: "g4", week: 16, final: false, winner: null, onSeed: false,
          home: seat("m3", 2, 39.0), away: seat("m5", 3, 30.1) },
      ] },
    ],
    // The handoff's postseason: no placement games. The wild-card losers (4
    // and 6) have dropped into the consolation semi-finals against week one's
    // winners, best seed left v lowest, and week one's losers are a week into
    // the two-week toilet bowl.
    placement: [],
    consolationSeeds: [["m1", 7], ["m9", 8], ["m11", 9], ["m2", 10]].map(([id, seed]) => ({ ...seat(id, seed), seed })),
    consolation: [
      { id: "c1", week: 15, round: 1, forPlace: null, final: true, winner: "m1",
        home: seat("m1", 7, 102.3), away: seat("m2", 10, 88.0) },
      { id: "c2", week: 15, round: 1, forPlace: null, final: true, winner: "m11",
        home: seat("m9", 8, 91.1), away: seat("m11", 9, 97.4) },
      { id: "c3", week: 16, round: 2, forPlace: null, final: false, winner: null,
        home: seat("m7", 4, 40.2), away: seat("m11", 9, 33.9) },
      { id: "c4", week: 16, round: 2, forPlace: null, final: false, winner: null,
        home: seat("m10", 6, 28.4), away: seat("m1", 7, 31.0) },
    ],
    toilet: {
      id: "tb", weeks: [16], week: 16, final: false, winner: null, forPlace: null,
      home: seat("m9", 8, 36.6), away: seat("m2", 10, 41.2),
    },
    finish: [],
  }));

  // The longest line each position can produce, because a stat line that fits
  // is not the one that breaks a phone. A quarterback who also ran and also
  // threw a pick is six parts long and lands in a column half a screen wide.
  const LINES = {
    QB: "24/38 · 312 pass yds · 41 rush yds · 3 pass TD · 1 rush TD · 1 INT",
    RB: "18 car · 104 rush yds · 22 rec yds · 1 rush TD · 1 rec TD",
    WR: "11 tgt · 9 rec · 140 rec yds · 1 rec TD",
    TE: "8 tgt · 6 rec · 71 rec yds · 1 rec TD",
    K: "3/4 FG · 2/2 XP",
    "D/ST": "3.5 sack · 1 FR · 2 INT · 288 yds allowed · 1 KORTD · 1 PRTD",
  };
  const lineFor = (slot) => LINES[slot] ?? LINES.RB;

  // Best ball: the roster, not a lineup. Two men are stashed on injured
  // reserve, because the reserve is the one part of this page with a control
  // on it and an empty panel proves nothing about its layout — and because
  // the two cases differ. One is genuinely on IR and stays there; the other
  // has been cleared by the report and is therefore back on the books, which
  // is what puts the roster over the limit and raises the demand to drop
  // somebody. Both states have to be drawable.
  const STASHED = ["Trey McBride", "Rashee Rice"];
  // Who the injury report puts on IR or under suspension. Trey McBride is on
  // it; Rashee Rice is not, which is exactly why he is the returning player.
  // Tyler Warren is a free agent on it, so the wire can offer the reserve.
  const IR_ELIGIBLE = ["Trey McBride", "Tyler Warren"];
  const SCORES = Object.fromEntries(
    ROSTER.map(([n, slot], i) => [
      n,
      { points: 27.4 - i, statLine: lineFor(slot === "FLEX" || slot === "BENCH" ? "RB" : slot) },
    ]),
  );

  // Anybody's roster: ?manager= names whose, and somebody else's comes back
  // with mine:false so the board has nothing to press.
  page.route("**/api/lineup**", (r) => {
    const asked = new URL(r.request().url()).searchParams.get("manager");
    const theirs = asked && asked !== ME.id;
    // The hour before the first kickoff: the week is flagged as begun and not
    // a single score exists yet. Keyed off the page's own address rather than
    // the request's, because the app asks for /api/lineup with no parameters
    // and a route nobody can reach tests nothing. Nothing held this state
    // before, which is how "0.0 SCORED" over a full roster shipped.
    const nothingPlayed = page.url().includes("nothingplayed=1");
    // Thursday night: exactly one man on the roster has played, and he is the
    // worst projected player on it — so he is nowhere near the lineup
    // projection would pick. Best ball fills the slots with whoever is
    // actually scoring, so the roster is worth his six points and not nought.
    // Reached with ?thursday=1.
    const thursday = page.url().includes("thursday=1");
    return r.fulfill({ json: {
      week: 3,
      me: theirs
        ? { id: asked, slot: "T05", name: "Priya Raghunathan", franchise: "Thunderbolts" }
        : ME,
      mine: !theirs,
      settings: SETTINGS,
      roster: ROSTER.map(([n]) => n).filter((n) => !STASHED.includes(n)),
      injuredReserve: STASHED,
      irEligible: Object.fromEntries(
        [...ROSTER.map(([n]) => n), ...STASHED].map((n) => [n, IR_ELIGIBLE.includes(n)]),
      ),
      irReturns: STASHED.filter((n) => !IR_ELIGIBLE.includes(n)),
      irLimit: SETTINGS.ir,
      // Exactly full before the cleared player counts, and one over after —
      // which is the only state in which the demand to drop somebody appears,
      // and therefore the only state worth fixing here. The limit is stated
      // rather than derived from SETTINGS so the fixture stays full without
      // needing eighteen names typed into it.
      rosterCount: ROSTER.length - STASHED.length
        + STASHED.filter((n) => !IR_ELIGIBLE.includes(n)).length,
      rosterLimit: ROSTER.length - STASHED.length,
      live: !nothingPlayed, started: true, weekPhase: "live", final: false,
      scores: nothingPlayed
        ? {}
        : thursday
          ? { "Rome Odunze": { points: 6, statLine: "4 rec · 61 rec yds" } }
          : SCORES,
    } });
  });

  page.route("**/api/scores", json({ week: 3, scores: Object.fromEntries(
    ROSTER.map(([n, slot], i) => [
      n,
      { points: 27.4 - i, statLine: lineFor(slot === "FLEX" || slot === "BENCH" ? "RB" : slot),
        updatedAt: "" },
    ]),
  ) }));
  // Any two franchises, not only yours: ?home= names the left-hand side, so a
  // fixture between two other managers opened from the band comes back with
  // mine:false and the header stops saying YOU over somebody else's team.
  page.route("**/api/matchup**", (r) => {
    const asHome = new URL(r.request().url()).searchParams.get("home");
    return r.fulfill({ json: asHome && asHome !== "m0"
      ? { week: 3, scheduled: true, final: false, live: true, started: true, weekPhase: "live",
          mine: false,
          winProbability: 0.42,
          home: { id: "m4", slot: "T05", name: "Priya Raghunathan", franchise: "Thunderbolts",
            total: 88.4, projected: 108.2, yetToPlay: 4, inPlay: 1, record: { w: 2, l: 1, t: 0 } },
          away: { id: "m7", slot: "T08", name: "Bartholomew Winterbottom",
            franchise: "Gold Coast Gladiators", total: 91.2, projected: 118.9,
            yetToPlay: 3, inPlay: 2, record: { w: 1, l: 2, t: 0 } },
          rows: ROSTER.filter(([, slot]) => slot !== "BENCH").map(([n, slot]) => ({ slot,
            home: { name: n, position: slot, team: "WSH", points: 12.1, projected: 12,
              live: true, statLine: lineFor(slot === "FLEX" ? "RB" : slot),
              game: { state: "in", opponent: "PHI", away: false, startsAt: ago(60) } },
            away: { name: "Marvin Harrison Jr.", position: "WR", team: "ARI", points: 13.4,
              projected: 13, live: true, statLine: LINES.WR,
              game: { state: "post", opponent: "SEA", away: true, startsAt: ago(240) } } })),
          managers: MANAGERS }
      : MATCHUP });
  });

  const MATCHUP = {
    week: 3, scheduled: true, final: false, live: true, started: true, weekPhase: "live",
    mine: true,
    winProbability: 0.56,
    home: { id: "m0", slot: "T01", name: "Conner Kocik", franchise: "Steel Cartel",
      total: 104.6, projected: 125.1, yetToPlay: 3, inPlay: 2, record: { w: 2, l: 1, t: 0 } },
    away: { id: "m3", slot: "T04", name: "Kimberley Vandenberghe-Whitlock",
      franchise: "Kim's Very Long Franchise Name", total: 98.2, projected: 113.7,
      yetToPlay: 4, inPlay: 1, record: { w: 1, l: 2, t: 0 } },
    rows: ROSTER.filter(([, slot]) => slot !== "BENCH").map(([n, slot]) => ({ slot,
      home: { name: n, position: slot, team: "WSH", points: 18.2, projected: 17,
        live: true, statLine: lineFor(slot === "FLEX" ? "RB" : slot),
        game: { state: "in", opponent: "PHI", away: false, startsAt: ago(60) } },
      // Not kicked off: no stat line, so the row has to say who he plays and
      // when instead — which is the whole reason the game is hung on him.
      away: { name: "Marvin Harrison Jr.", position: "WR", team: "ARI", points: 0,
        projected: 22, live: false, statLine: "",
        game: { state: "pre", opponent: "LV", away: true, startsAt: ago(-180) } } })),
    managers: MANAGERS,
  };
  // The slate the ticker rides on. Without it the strip renders nothing, so
  // every audit run measured a home page with the top rail missing — and the
  // link into the gamecast lives inside that rail.
  //
  // The kickoff times differ so the games page has something to sort and
  // something to group: one slate with every game at the same minute is one
  // heading, which proves nothing about either.
  const SLATE = [
    ["401671801", "PHI", "Eagles", 17, "WSH", "Commanders", 21, "in", "3rd Quarter · 4:12", 60],
    ["401671802", "KC", "Chiefs", 28, "BUF", "Bills", 24, "post", "Final", 60 * 26],
    ["401671803", "SF", "49ers", 0, "SEA", "Seahawks", 0, "pre", "Sun 1:00 PM", -180],
  ];
  page.route("**/api/scoreboard**", json({
    games: SLATE.map(([id, aa, an, as_, ha, hn, hs, state, detail, when]) => ({
      id, date: ago(when), week: 3, seasonType: 2, state,
      completed: state === "post", statusDetail: detail,
      away: { abbrev: aa, name: an, score: as_, homeAway: "away", winner: as_ > hs, logo: "" },
      home: { abbrev: ha, name: hn, score: hs, homeAway: "home", winner: hs > as_, logo: "" },
    })),
    week: 3, seasonType: 2, played: true, fetchedAt: new Date().toISOString(),
  }));

  // One live game with this league all over it. Enough owned players to make
  // the list scroll, one unowned name doing damage, and a play feed long
  // enough that the drive log has to lay out more than a sentence.
  page.route("**/api/game/**", json({
    game: {
      id: "401671801", date: ago(96), week: 3, seasonType: 2, state: "in",
      completed: false, statusDetail: "3rd Quarter · 4:12",
      home: { abbrev: "WSH", name: "Commanders", score: 21, homeAway: "home", winner: false, logo: "",
        linescores: [7, 7, 7] },
      away: { abbrev: "PHI", name: "Eagles", score: 17, homeAway: "away", winner: false, logo: "",
        linescores: [3, 7, 7] },
      // Where the ball is, which is what the pitch graphic draws. Only ever
      // sent on a game in play.
      situation: { possession: "PHI", downDistanceText: "2nd & 6 at WSH 34",
        down: 2, distance: 6, yardLine: 66, lineToGain: 72 },
    },
    owned: [
      { name: "Jayden Daniels", team: "WSH", position: "QB", points: 22.4,
        statLine: "241 yd, 2 TD", franchise: "Steel Cartel", managerId: "m0" },
      { name: "Marvin Harrison Jr.", team: "PHI", position: "WR", points: 14.1,
        statLine: "6 rec, 81 yd", franchise: "Steel Cartel", managerId: "m0" },
      { name: "Saquon Barkley", team: "PHI", position: "RB", points: 19.8,
        statLine: "17 car, 96 yd, 1 TD", franchise: "Kim's Very Long Franchise Name",
        managerId: "m3" },
      { name: "Terry McLaurin", team: "WSH", position: "WR", points: 9.4,
        statLine: "4 rec, 54 yd", franchise: "Northside Nomads", managerId: "m11" },
    ],
    notable: [
      { name: "Dallas Goedert", team: "PHI", position: "TE", points: 11.2,
        statLine: "5 rec, 62 yd, 1 TD", franchise: null, managerId: null },
    ],
    scoring: [
      { type: "TD", team: "WSH", text: "Jayden Daniels 12 Yd Run (Zane Gonzalez Kick)",
        points: 7, period: 3, clock: "8:41" },
      { type: "FG", team: "PHI", text: "Jake Elliott 47 Yd Field Goal",
        points: 3, period: 2, clock: "0:04" },
    ],
    plays: Array.from({ length: 9 }, (_, i) => ({
      id: `p${i}`, period: 3, clock: `${12 - i}:0${i}`,
      text: i === 0
        ? "Jayden Daniels pass complete short right to Terry McLaurin for 14 yards, tackled by Cooper DeJean at the PHI 31."
        : "Saquon Barkley rush up the middle for 3 yards.",
      scoring: i === 4, homeScore: 21, awayScore: 17,
    })),
    // The real football box score, in ESPN's own groups and columns. Wide on
    // purpose: passing is eight columns, which is what the table has to scroll
    // sideways inside itself rather than pushing the page.
    box: [
      {
        team: "PHI",
        groups: [
          { group: "passing", labels: ["C/ATT", "YDS", "AVG", "TD", "INT", "SACKS", "QBR", "RTG"],
            rows: [{ name: "Jalen Hurts", values: ["18/27", "212", "7.9", "1", "0", "2-14", "71.4", "104.2"] }] },
          { group: "rushing", labels: ["CAR", "YDS", "AVG", "TD", "LONG"],
            rows: [
              { name: "Saquon Barkley", values: ["17", "96", "5.6", "1", "23"] },
              { name: "Jalen Hurts", values: ["6", "31", "5.2", "0", "11"] },
            ] },
          { group: "receiving", labels: ["REC", "YDS", "AVG", "TD", "LONG", "TGTS"],
            rows: [
              { name: "Marvin Harrison Jr.", values: ["6", "81", "13.5", "0", "24", "9"] },
              { name: "Dallas Goedert", values: ["5", "62", "12.4", "1", "19", "6"] },
            ] },
        ],
      },
      {
        team: "WSH",
        groups: [
          { group: "passing", labels: ["C/ATT", "YDS", "AVG", "TD", "INT", "SACKS", "QBR", "RTG"],
            rows: [{ name: "Jayden Daniels", values: ["22/30", "241", "8.0", "2", "0", "1-7", "88.1", "119.6"] }] },
          { group: "rushing", labels: ["CAR", "YDS", "AVG", "TD", "LONG"],
            rows: [{ name: "Jayden Daniels", values: ["8", "54", "6.8", "1", "12"] }] },
          { group: "receiving", labels: ["REC", "YDS", "AVG", "TD", "LONG", "TGTS"],
            rows: [{ name: "Terry McLaurin", values: ["4", "54", "13.5", "0", "21", "7"] }] },
        ],
      },
    ],
    teamTotals: {
      PHI: { firstDowns: "17", thirdDownEff: "5-13", totalYards: "309", netPassingYards: "198",
        rushingYards: "111", turnovers: "1", totalPenaltiesYards: "6-45",
        sacksYardsLost: "2-14", possessionTime: "28:12" },
      WSH: { firstDowns: "21", thirdDownEff: "8-14", totalYards: "372", netPassingYards: "234",
        rushingYards: "138", turnovers: "0", totalPenaltiesYards: "4-30",
        sacksYardsLost: "1-7", possessionTime: "31:48" },
    },
    fetchedAt: new Date().toISOString(),
  }));

  // What the league has scored each player this season. Rome Odunze is the
  // point of it: drafted WR28 and now the highest-scoring receiver in the
  // league, which is the largest climb against a draft slot and therefore the
  // Overview's Best Value card. Without real numbers here every generated
  // sentence on that screen has nothing to be generated from.
  page.route("**/api/rankings", json(over.rankings ?? RANKINGS));

  // A function rather than a fixed answer: the sort and the position filter are
  // both server-side now, so a fixture that ignores the query string would let
  // a sort chip that does nothing pass.
  const FREE_AGENTS = {
    me: ME, mode: "waivers", waiverDays: 1, capacity: 25, held: 13,
    // The reserve holds two and one is taken, so a free agent on IR can still
    // be signed to it — which is what puts an IR button beside Tyler Warren
    // below and beside nobody else.
    irLimit: SETTINGS.ir, irHeld: 1, irEligible: ["Tyler Warren"],
    // One of them is on the field, so his drop button must be shut. Without a
    // locked player on the fixture the audit measures a page where the rule
    // never fires.
    roster: ROSTER.map(([n, s]) => ({
      player_name: n, lineup_slot: s, locked: n === "Jahmyr Gibbs",
    })),
    // Three pending, because one claim cannot show an order and the order is
    // the point: the run tries them top first and stops when the roster fills.
    claims: [
      { id: "c1", add_player: "Ashton Jeanty", drop_player: "Tank Bigsby",
        claim_order: 1, status: "pending", reason: null, created_at: ago(900) },
      { id: "c2", add_player: "Jaylen Warren", drop_player: null,
        claim_order: 2, status: "pending", reason: null, created_at: ago(800) },
      { id: "c3", add_player: "Rome Odunze", drop_player: null,
        claim_order: 3, status: "pending", reason: null, created_at: ago(700) },
    ],
    wire: [
      { name: "Marvin Harrison Jr.", clearsAt: ago(-300), position: "WR", team: "ARI", mine: true },
      { name: "Jayden Reed", clearsAt: ago(-1800), position: "WR", team: "GB", mine: false },
    ],
    total: 5, page: 0, hasMore: false,
    // What the position filter is showing. ALL fields points alone; a position
    // adds the statistics that position is judged on, and the sort control
    // follows the same list.
    columns: [
      { key: "total", label: "PTS", dp: 1, title: "Total fantasy points" },
      { key: "ppg", label: "PPG", dp: 1, title: "Fantasy points per game" },
    ],
    sort: "adp",
    players: [
      { name: "Ashton Jeanty", position: "RB", team: "LV", adp: 10, posRank: "RB6",
        bye: 10, clearsAt: null,
        points: 41.2, ppg: 20.6, games: 2,
        stats: { attpg: 17.5, ypg: 82.5, tdpg: 0.5, recpg: 2.5, tgtpg: 3, scrimpg: 96 } },
      // His club kicked off an hour ago: not a pickup this week.
      { name: "Chris Godwin", position: "WR", team: "TB", adp: 44, posRank: "WR20",
        bye: 9, clearsAt: null, locked: true,
        points: 28.4, ppg: 14.2, games: 2,
        stats: { recpg: 6.5, tgtpg: 9, ypg: 71, tdpg: 0.5, ypr: 10.9 } },
      { name: "Marvin Harrison Jr.", position: "WR", team: "ARI", adp: 22, posRank: "WR9",
        bye: 8, clearsAt: ago(-300),
        points: 22.6, ppg: 11.3, games: 2,
        stats: { recpg: 4, tgtpg: 7.5, ypg: 58, tdpg: 0, ypr: 14.5 } },
      { name: "Seattle Seahawks D/ST", position: "D/ST", team: "SEA", adp: 240,
        posRank: "DST1", bye: 8, clearsAt: null,
        points: 18, ppg: 9, games: 2, stats: {} },
      // Nothing recorded at all, which has to read as nothing rather than as a
      // row of noughts and dashes.
      { name: "Tyler Warren", position: "TE", team: "IND", adp: 96, posRank: "TE11",
        bye: 11, clearsAt: null, points: 0, ppg: 0, games: 0, stats: {} },
    ],
  };

  const WR_COLUMNS = [
    { key: "total", label: "PTS", dp: 1, title: "Total fantasy points" },
    { key: "ppg", label: "PPG", dp: 1, title: "Fantasy points per game" },
    { key: "recpg", label: "REC/G", dp: 1, title: "Receptions per game" },
    { key: "tgtpg", label: "TGT/G", dp: 1, title: "Targets per game" },
    { key: "ypg", label: "YDS/G", dp: 1, title: "Receiving yards per game" },
    { key: "tdpg", label: "TD/G", dp: 2, title: "Receiving touchdowns per game" },
  ];

  page.route("**/api/players**", (r) => {
    const url = new URL(r.request().url());
    const sort = url.searchParams.get("sort") ?? "adp";
    const position = url.searchParams.get("position") ?? "ALL";

    let players = FREE_AGENTS.players.filter(
      (p) => position === "ALL" || p.position === position,
    );

    const key = (p) =>
      sort === "adp" ? p.adp
      : sort === "position" ? p.position
      : sort === "total" ? -(p.points ?? 0)
      : sort === "ppg" ? -(p.ppg ?? 0)
      : -(p.stats?.[sort] ?? -Infinity);

    players = [...players].sort((a, b) => {
      const x = key(a);
      const y = key(b);
      return typeof x === "string" ? x.localeCompare(y) : x - y;
    });

    return r.fulfill({
      json: {
        ...FREE_AGENTS,
        sort,
        columns: position === "WR" ? WR_COLUMNS : FREE_AGENTS.columns,
        players,
        total: players.length,
      },
    });
  });

  page.route("**/api/trades", json({
    // The commissioner, so the league's own deals offer Force as well as a vote.
    me: { ...ME, is_commissioner: true }, managers: MANAGERS, block: [], picks: [], inauguralSeason: 2026,
    // Two other franchises' deals: one out for the league's vote that this
    // manager has not voted on, and one agreed and waiting on approval.
    league: [
      { id: "l1", from_manager: "m4", to_manager: "m9",
        offer: { give: ["Brock Bowers"], get: ["Puka Nacua"], givePicks: [], getPicks: [] },
        status: "voting", created_at: ago(300), vetoes: 1, approvals: 2, voteBar: 4,
        closesAt: new Date(Date.now() + 14 * 3_600_000).toISOString(), myVote: null },
      { id: "l2", from_manager: "m2", to_manager: "m5",
        offer: { give: ["Rome Odunze"], get: ["Tank Bigsby"], givePicks: [], getPicks: [] },
        status: "agreed", created_at: ago(90), vetoes: 0, approvals: 0, voteBar: 4,
        closesAt: null, myVote: null },
    ],
    trades: [
      { id: "t1", from_manager: "m0", to_manager: "m3",
        offer: { give: ["Bijan Robinson"], get: ["Marvin Harrison Jr."], givePicks: [], getPicks: [] },
        status: "open", from_accepted: true, to_accepted: false, thread: [],
        created_at: ago(60), incoming: false, awaitingMe: false, canRescind: true,
        vetoes: 0, approvals: 0, voteBar: 4, closesAt: null },
      // One coming the other way and waiting on an answer, which is the only
      // state a Counter button appears in. Two players out and one in, so a
      // counter loading it into the builder is visibly the deal and not a
      // blank form.
      { id: "t2", from_manager: "m3", to_manager: "m0",
        offer: { give: ["Trey McBride"], get: ["Ja'Marr Chase", "Tank Bigsby"], givePicks: [], getPicks: [] },
        status: "open", from_accepted: true, to_accepted: false, thread: [],
        created_at: ago(20), incoming: true, awaitingMe: true, canRescind: false,
        vetoes: 0, approvals: 0, voteBar: 4, closesAt: null },
    ],
  }));
  // The chat, with state, so the room can actually be talked in: a route that
  // always answers the same thing would show a message appear and then vanish
  // on the next poll.
  let chat = [
    { id: "c1", managerId: "m3", body: "That trade was daylight robbery.",
      at: ago(42), mine: false },
    { id: "c2", managerId: "m0", body: "You accepted it.", at: ago(38), mine: true },
  ];

  page.route("**/api/chat**", (r) => {
    const method = r.request().method();

    if (method === "POST") {
      const body = JSON.parse(r.request().postData() ?? "{}");
      const message = {
        id: `c${chat.length + 1}`, managerId: "m0", body: body.body,
        at: new Date().toISOString(), mine: true,
      };
      chat = [...chat, message];
      return r.fulfill({ json: { ok: true, message } });
    }

    if (method === "DELETE") {
      const id = new URL(r.request().url()).searchParams.get("id");
      chat = chat.filter((m) => m.id !== id);
      return r.fulfill({ json: { ok: true } });
    }

    // `since` is honoured the way the real route honours it, because the
    // unread badge is built on it: a fixture that answers "everything" to a
    // question of "anything new?" makes an empty conversation look busy.
    const since = new URL(r.request().url()).searchParams.get("since");
    const messages = since
      ? chat.filter((m) => Date.parse(m.at) > Date.parse(since))
      : chat;

    return r.fulfill({ json: {
      me: { id: "m0", isCommissioner: true },
      managers: MANAGERS,
      messages,
    } });
  });

  page.route("**/api/rosters**", json({ players: ROSTER.map(([n]) => n) }));

  // Notifications. Configured, this device not signed up, nothing chosen —
  // which is the state a manager opening the panel for the first time is in,
  // and the one whose copy has to make sense.
  let pushPrefs = { scores: false, recap: false, injuries: false, projections: false };
  page.route("**/api/push**", (r) => {
    const method = r.request().method();

    if (method === "PATCH") {
      pushPrefs = { ...pushPrefs, ...JSON.parse(r.request().postData() ?? "{}") };
      return r.fulfill({ json: { ok: true } });
    }
    if (method === "POST" || method === "DELETE") {
      return r.fulfill({ json: { ok: true } });
    }

    return r.fulfill({
      json: {
        configured: true,
        publicKey: "BC9fkm3t34BiNNcRL8Zm5tGoVQMV0HmkzJ-y8VDDAnI3ac4NOv7BdfWrQbprpuR_yrM4DwWA_sCT4r5fVl_haNA",
        subscribed: false,
        devices: 0,
        prefs: pushPrefs,
      },
    });
  });

  const PICKS = MANAGERS.map((m, i) => ({
    overall: i + 1, round: 1, manager_id: m.id,
    player_name: i < 2 ? ROSTER[i][0] : null,
    picked_at: i < 2 ? "2026-08-01T00:00:00Z" : null,
  }));
  // The clock is the round's, so the room is given the whole ladder as well as
  // the rung it is on. A queue with somebody already in it, because an empty
  // panel proves the empty state and nothing else.
  const PICK_CLOCK = [
    { throughRound: 4, seconds: 90 },
    { throughRound: 10, seconds: 75 },
    { throughRound: null, seconds: 60 },
  ];

  // The queue and the autodraft switch are state, not fixtures: the room polls
  // every five seconds and writes back what it holds, so a route that always
  // answers the same thing would quietly undo every edit a second after it was
  // made — and a check written against it would pass on a page that does not
  // work. These two remember.
  let queue = ["Marquez Valdes-Scantling", "Jacory Croskey-Merritt"];
  let autodraft = false;


  // Draft night is a sequence now, so the room can be asked for any point in
  // it. A draft in progress is the default; the lobby and the lottery are
  // asked for by name, because they are screens the audit would otherwise
  // never see and they are the two with the most on them.
  const draftState = over.draftState ?? process.env.AUDIT_DRAFT_STATE ?? "running";
  // How far into the pick the clock is, so the three states it can be in —
  // calm, amber, and the last five seconds — can each be looked at. A clock
  // only ever seen at ninety seconds is a clock whose urgent state is
  // never measured.
  const secondsGone = Number(over.secondsGone ?? process.env.AUDIT_SECONDS_GONE ?? 0);
  const lotteryAt =
    over.lotteryAt ?? process.env.AUDIT_LOTTERY_AT ?? new Date().toISOString();

  page.route("**/api/draft", (r) =>
    r.fulfill({ json: {
      me: { ...ME, is_commissioner: true, ready: true, autodraft },
      league: { state: draftState, currentPick: 3,
        pickStartedAt: new Date(Date.now() - secondsGone * 1000).toISOString(),
        pickSeconds: 90, pickClock: PICK_CLOCK, serverNow: new Date().toISOString(),
        // The hour, and the film. over.draftAt puts the countdown in the past
        // and over.introVideo gives the room something to play — together they
        // are the case that used to start itself: the clock crossing zero on a
        // pending draft nobody had opened.
        draftAt: over.draftAt ?? null,
        cinematicRounds: 3, introVideo: over.introVideo ?? null,
        starters: { QB: 1, RB: 2, WR: 2, TE: 1, FLEX: 2, "D/ST": 1, K: 1 },
        lotteryOrder: MANAGERS.map((m) => m.slot), lotteryAt },
      onTheClock: over.myTurn ? { ...PICKS[2], manager_id: ME.id } : PICKS[2],
      myTurn: Boolean(over.myTurn),
      picks: PICKS,
      // The route sends a name only for a franchise somebody has claimed, so
      // the fixture does too — otherwise the lottery reads "Open Team · Open"
      // here and nowhere else.
      managers: MANAGERS.map((m) => ({
        ...m,
        name: m.name === "Open" ? null : m.name,
        // over.everyoneReady is the second trigger that used to start the film
        // without the commissioner: eleven people saying "I am here".
        ready: over.everyoneReady === true ? true : m.ready,
      })),
      available: [
        { name: "Ashton Jeanty", position: "RB", team: "LV", adp: 10, posRank: "RB6", bye: 10 },
        { name: "Marvin Harrison Jr.", position: "WR", team: "ARI", adp: 22, posRank: "WR9", bye: 8 },
      ],
      queue,
    } }),
  );

  page.route("**/api/draft/queue", async (r) => {
    if (r.request().method() === "GET") return r.fulfill({ json: { queue } });
    const body = JSON.parse(r.request().postData() ?? "{}");
    queue = Array.isArray(body.players) ? body.players : queue;
    return r.fulfill({ json: { ok: true, count: queue.length, queue } });
  });

  page.route("**/api/draft/autodraft", async (r) => {
    const body = JSON.parse(r.request().postData() ?? "{}");
    autodraft = body.on === true;
    return r.fulfill({ json: { ok: true, autodraft } });
  });

  page.route("**/api/pickem**", json({
    week: 5, me: ME,
    games: [{ id: "e1", week: 5, starts_at: "2026-10-04T17:00:00Z", home_team: "CAR",
      away_team: "BUF", home_score: 24, away_score: 17, state: "post", winner: "CAR",
      completed: true }],
    picks: {},
    // managerId, because that is the field the route sends and the field the
    // board keys its rows on. Spreading the manager gave every row an `id` and
    // no `managerId`, so React drew twelve standings rows with no key at all
    // and said so in the console on every load.
    standings: MANAGERS.map((m, i) => ({
      ...m, managerId: m.id, correct: 40 - i, played: 60,
      pct: Math.round(((40 - i) / 60) * 1000) / 10, mine: i === 0,
    })),
  }));

  // The week the office would close, and whether there is anything in it. The
  // check overrides `over.season` to put the card in its other states: a week
  // nobody has been scored in, and a season with nothing left.
  let season = over.season ?? { week: 2, openFixtures: 6, scored: 148, weeks: 13, settled: 1 };

  page.route("**/api/admin/league**", (r) => {
    if (r.request().method() === "PATCH") {
      const body = JSON.parse(r.request().postData() ?? "{}");
      if (body.advanceWeek === true) {
        if (!season.week) return r.fulfill({ status: 409, json: { error: "Every week has been settled." } });
        if (!season.scored) {
          return r.fulfill({
            status: 409,
            json: { error: `Nobody has been scored in week ${season.week} yet.` },
          });
        }
        const locked = season.week;
        season = { ...season, week: locked + 1, settled: season.settled + 1, scored: 0 };
        return r.fulfill({ json: { ok: true, locked, week: season.week } });
      }
      if (body.injuryOverride) {
        const o = body.injuryOverride;
        if (!String(o.player ?? "").trim()) return r.fulfill({ status: 400, json: { error: "Name the player" } });
        return r.fulfill({ json: { ok: true, player: String(o.player).trim(), status: o.status ?? null } });
      }
      return r.fulfill({ json: { ok: true } });
    }

    return r.fulfill({ json: {
      isCommissioner: true,
      injuries: {
        overrides: [{ player_name: "Puka Nacua", status: "out", note: "Ankle, left Sunday's game",
          set_at: "2026-11-24T18:00:00Z", espn: null }],
        rostered: ROSTER.map(([n]) => n),
      },
      league: { id: "l1", name: "Pylon Fantasy", season: 2026, settings: SETTINGS,
        draft_state: "pending", current_pick: 1, draft_at: null, lottery_order: null },
      managers: MANAGERS.map((m, i) => ({ ...m, claimed: m.name !== "Open",
        isCommissioner: i === 0,
        // Mid-collection: two still owing, so the office shows both states of
        // the row and the "everybody has paid" button is live.
        duesPaid: i > 1 })),
      board: { picks: 288, made: 0 }, canResize: true,
      season,
    } });
  });
  page.route("**/api/report", (r) => {
    if (r.request().method() === "POST") return r.fulfill({ json: { ok: true, week: 2 } });
    return r.fulfill({ json: over.noReport ? { isCommissioner: true, report: null } : REPORT });
  });

  page.route("**/api/admin/roster", json({
    managers: MANAGERS,
    players: ROSTER.map(([n]) => ({ name: n, managerId: "m0",
      franchise: "Steel Cartel", slot: "BENCH" })),
  }));
  page.route("**/api/admin/season", json({
    season: 2026, champion: "Iron Rail", isCommissioner: true,
  }));

  // ------------------------------------------------------------- the recap ---
  // Three weeks played out across twelve franchises, so the recap has a real
  // table to read: a result, a league-wide board, a standings move, and a
  // fixture to come. Seen by default — the recap is a full-screen takeover and
  // every other assertion about Home is made behind it — and recap-check turns
  // it on by overriding this route with a manager who has not seen it.
  page.route("**/api/recap", (r) => {
    if (r.request().method() === "POST") return r.fulfill({ json: { seenWeek: 3, stored: true } });
    return r.fulfill({ json: { ...RECAP, seenWeek: over.recapUnseen ? null : RECAP.recap.week } });
  });
}
