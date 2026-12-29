/**
 * Every page the audit drives, and what to call it in the table.
 *
 * Its own file because two things read it now: the audit, which measures the
 * geometry with the API answered from a fixture, and the console check, which
 * loads the same list against the real routes and listens instead of looking.
 * A page added to one and not the other is a page half checked.
 */
export const PAGES = [
  ["/", "home"],
  ["/activity", "activity"],
  ["/my-team", "my-team"],
  ["/the-league", "the-league"],
  ["/rules", "rules"],
  ["/chat", "chat"],
  ["/my-team/edit", "edit-team"],
  ["/watchlist", "watchlist"],
  ["/player/Puka%20Nacua", "player-profile"],
  ["/lineup", "lineup"],
  // Somebody else's team, read-only. Measured as its own page because it is a
  // different layout from your own: no buttons in the rows, a manager's name
  // where the format usually goes.
  ["/team/m1", "team-theirs"],
  ["/matchups", "matchups"],
  ["/standings", "standings"],
  ["/rankings", "rankings"],
  ["/league-power", "league-power"],
  ["/draft-class", "draft-class"],
  ["/draft-order", "draft-order"],
  ["/draft", "draft"],
  ["/draft/rehearsal", "rehearsal"],
  ["/draft/mock", "mock-draft"],
  ["/moves", "moves"],
  ["/free-agents", "free-agents"],
  ["/trade-builder", "trade-builder"],
  ["/league", "league"],
  ["/news", "news"],
  ["/player-news", "player-news"],
  ["/pickem", "pickem"],
  ["/games", "games"],
  ["/game/401671801", "gamecast"],
  ["/20-0", "twenty-zero"],
  ["/minigames", "minigames"],
  ["/Daily7", "daily7"],
  ["/commissioner", "commissioner"],
  ["/commissioner/preseason", "preseason-check"],
];
