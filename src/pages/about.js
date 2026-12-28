// Public pages: the home page (/) and the Methods page (/methods). They
// describe the method and cite the research behind each part of it. Every
// link in SOURCES was checked to resolve to the paper (or its record) when
// it was added; keep it that way when adding one.
import { homeBanner } from "./private-bits.js";
import { nextUp } from "./next-up.js";
import { html, raw } from "../lib/html.js";
import { GRADE_ICONS } from "../icons.js";
import { goalItem, goalKey, goalPanel } from "./goal-bits.js";
import { cueLine, gradeTag, ifParts, streakDots } from "./cue-bits.js";
import { originTag } from "./origin-bits.js";
import { gamesTable } from "./games.js";
import { stackName } from "./log.js";
import { focusGoal } from "./example.js";
import { heroFace, mapImage, mapThumb, modeIcon, page, portrait } from "./layout.js";
import { GRADES } from "../data/practice/cues.js";
import { gradeChip, rgWhat, score } from "./review.js";
import { moodGrid } from "./mood.js";
import { goalScopeSql, withGoalScope } from "../data/practice/scope.js";

// key -> citation. url is a DOI or a stable record (PubMed, publisher,
// university repository). A source without a url is cited, not linked.
const SOURCES = {
  driskell1992: {
    cite: "Driskell, J. E., Willis, R. P., & Copper, C. (1992). Effect of overlearning on retention. Journal of Applied Psychology, 77(5), 615–622.",
    url: "https://doi.org/10.1037/0021-9010.77.5.615",
  },
  rohrer2005: {
    cite: "Rohrer, D., Taylor, K., Pashler, H., Wixted, J. T., & Cepeda, N. J. (2005). The effect of overlearning on long-term retention. Applied Cognitive Psychology, 19(3), 361–374.",
    url: "https://digitalcommons.usf.edu/psy_facpub/1772/",
  },
  shibata2017: {
    cite: "Shibata, K., Sasaki, Y., Bang, J. W., Walsh, E. G., Machizawa, M. G., Tamaki, M., Chang, L.-H., & Watanabe, T. (2017). Overlearning hyperstabilizes a skill by rapidly making neurochemical processing inhibitory-dominant. Nature Neuroscience, 20(3), 470–475.",
    url: "https://www.nature.com/articles/nn.4490",
  },
  gollwitzer1999: {
    cite: "Gollwitzer, P. M. (1999). Implementation intentions: Strong effects of simple plans. American Psychologist, 54(7), 493–503.",
    url: "https://www.socmot.uni-konstanz.de/publications/implementation-intentions-strong-effects-simple-plans",
  },
  gollwitzer2006: {
    cite: "Gollwitzer, P. M., & Sheeran, P. (2006). Implementation intentions and goal achievement: A meta-analysis of effects and processes. Advances in Experimental Social Psychology, 38, 69–119.",
    url: "https://www.socmot.uni-konstanz.de/publications/implementation-intentions-and-goal-achievement-meta-analysis-effects-and-processes",
  },
  achtziger2008: {
    cite: "Achtziger, A., Gollwitzer, P. M., & Sheeran, P. (2008). Implementation intentions and shielding goal striving from unwanted thoughts and feelings. Personality and Social Psychology Bulletin, 34(3), 381–393.",
    url: "https://pubmed.ncbi.nlm.nih.gov/18272806/",
  },
  cepeda2006: {
    cite: "Cepeda, N. J., Pashler, H., Vul, E., Wixted, J. T., & Rohrer, D. (2006). Distributed practice in verbal recall tasks: A review and quantitative synthesis. Psychological Bulletin, 132(3), 354–380.",
    url: "https://pubmed.ncbi.nlm.nih.gov/16719566/",
  },
  roediger2006: {
    cite: "Roediger, H. L., & Karpicke, J. D. (2006). Test-enhanced learning: Taking memory tests improves long-term retention. Psychological Science, 17(3), 249–255.",
    url: "https://pubmed.ncbi.nlm.nih.gov/16507066/",
  },
  wozniak1990: {
    cite: "Woźniak, P. A. (1990). Application of a computer to improve the results obtained in working with the SuperMemo method (the SM-2 algorithm).",
    url: "https://www-v1.supermemo.com/archives1990-2015/english/ol/sm2",
  },
  ericsson1993: {
    cite: "Ericsson, K. A., Krampe, R. T., & Tesch-Römer, C. (1993). The role of deliberate practice in the acquisition of expert performance. Psychological Review, 100(3), 363–406.",
    url: "https://doi.org/10.1037/0033-295X.100.3.363",
  },
  macnamara2014: {
    cite: "Macnamara, B. N., Hambrick, D. Z., & Oswald, F. L. (2014). Deliberate practice and performance in music, games, sports, education, and professions: A meta-analysis. Psychological Science, 25(8), 1608–1618.",
    url: "https://pubmed.ncbi.nlm.nih.gov/24986855/",
  },
  zimmerman1997: {
    cite: "Zimmerman, B. J., & Kitsantas, A. (1997). Developmental phases in self-regulation: Shifting from process goals to outcome goals. Journal of Educational Psychology, 89(1), 29–36.",
    url: "https://doi.org/10.1037/0022-0663.89.1.29",
  },
  fitts1967: {
    cite: "Fitts, P. M., & Posner, M. I. (1967). Human performance. Brooks/Cole.",
    url: "https://catalog.hathitrust.org/Record/009804692",
  },
  anderson1982: {
    cite: "Anderson, J. R. (1982). Acquisition of cognitive skill. Psychological Review, 89(4), 369–406.",
    url: "https://doi.org/10.1037/0033-295X.89.4.369",
  },
  beilock2002: {
    cite: "Beilock, S. L., Carr, T. H., MacMahon, C., & Starkes, J. L. (2002). When paying attention becomes counterproductive: Impact of divided versus skill-focused attention on novice and experienced performance of sensorimotor skills. Journal of Experimental Psychology: Applied, 8(1), 6–16.",
    url: "https://pubmed.ncbi.nlm.nih.gov/12009178/",
  },
  christensen2016: {
    cite: "Christensen, W., Sutton, J., & McIlwain, D. J. F. (2016). Cognition in skilled action: Meshed control and the varieties of skill experience. Mind & Language, 31(1), 37–66.",
    url: "https://wrap.warwick.ac.uk/id/eprint/87524",
  },
  chase1973: {
    cite: "Chase, W. G., & Simon, H. A. (1973). Perception in chess. Cognitive Psychology, 4(1), 55–81.",
    url: "https://doi.org/10.1016/0010-0285(73)90004-2",
  },
  thompson2013: {
    cite: "Thompson, J. J., Blair, M. R., Chen, L., & Henrey, A. J. (2013). Video game telemetry as a critical tool in the study of complex skill learning. PLoS ONE, 8(9), e75129.",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC3776738/",
  },
  tannenbaum2013: {
    cite: "Tannenbaum, S. I., & Cerasoli, C. P. (2013). Do team and individual debriefs enhance performance? A meta-analysis. Human Factors, 55(1), 231–245.",
    url: "https://pubmed.ncbi.nlm.nih.gov/23516804/",
  },
  tversky1974: {
    cite: "Tversky, A., & Kahneman, D. (1974). Judgment under uncertainty: Heuristics and biases. Science, 185(4157), 1124–1131.",
    url: "https://pubmed.ncbi.nlm.nih.gov/17835457/",
  },
  russell1980: {
    cite: "Russell, J. A. (1980). A circumplex model of affect. Journal of Personality and Social Psychology, 39(6), 1161–1178.",
    url: "https://doi.org/10.1037/h0077714",
  },
  russell1989: {
    cite: "Russell, J. A., Weiss, A., & Mendelsohn, G. A. (1989). Affect Grid: A single-item scale of pleasure and arousal. Journal of Personality and Social Psychology, 57(3), 493–502.",
    url: "https://doi.org/10.1037/0022-3514.57.3.493",
  },
  lieberman2007: {
    cite: "Lieberman, M. D., Eisenberger, N. I., Crockett, M. J., Tom, S. M., Pfeifer, J. H., & Way, B. M. (2007). Putting feelings into words: Affect labeling disrupts amygdala activity in response to affective stimuli. Psychological Science, 18(5), 421–428.",
    url: "https://pubmed.ncbi.nlm.nih.gov/17576282/",
  },
};

// Short in-text citation, linked to the source: "Gollwitzer & Sheeran, 2006".
function cite(key, label) {
  const s = SOURCES[key];
  return s.url ? html`<a class="cite" href="${s.url}" rel="noopener">${label}</a>` : html`<span class="cite">${label}</span>`;
}

const refList = (keys) => html`<ol class="refs">${keys.map((k) => {
  const s = SOURCES[k];
  return html`<li>${s.cite}${s.url && html` <a href="${s.url}" rel="noopener">${new URL(s.url).hostname.replace(/^www\./, "")}</a>`}</li>`;
})}</ol>`;

// ---------- home ----------
// Kept light on purpose: one idea per section, short copy in the second
// person, and the details (grades, schedules, citations) left to /methods.

const STEPS = [
  ["From your coach or review", "Pick one measurable thing to work on", "Take it from your coach, a guide or your own VOD review. Write it as something you can count in a replay, so progress is easy to see."],
  ["After the game", "Log it in a minute", "Map, heroes, stack size, mode, who you played, played with and against. Wins and losses stay out unless you want them."],
  ["Watching the replay", "Count your successes", "Count how often you did the thing you're practicing. Every game is a little more evidence that it's sticking."],
  ["Still in the replay", "Review your cues, write new ones", "A cue is a small if-then reminder, like a callout in a VOD. Be honest about how each one went, then keep what you learned as a new one."],
];

const TOPICS = [
  ["process-goals", "Process goals"],
  ["if-then-cues", "If-then plans"],
  ["overlearning", "Overlearning"],
  ["automaticity", "Automatic skill"],
  ["spacing", "Spaced review"],
  ["self-review", "Structured review"],
  ["affect", "Mood check-ins"],
];

// Signed in and before the first full loop: three steps instead of the
// pitch (accounts and first-run plan, screen 5). Gone after the first review.
async function firstRun(ctx) {
  if (!ctx.signedIn || ctx.flags.first_loop || !ctx.game) return null;
  const db = ctx.db;
  const ids = [ctx.user.id, ctx.game.id];
  const [goal, counts, toReview] = await Promise.all([
    db.prepare(`SELECT g.*, ${goalScopeSql("g")} FROM goals g WHERE user_id = ? AND game_id = ? AND status = 'live' AND archived_at IS NULL ORDER BY position IS NULL, position, created_at LIMIT 1`).bind(...ids).first().then(withGoalScope),
    db.prepare(`SELECT (SELECT COUNT(*) FROM matches WHERE user_id = ?1 AND game_id = ?2) AS games,
      (SELECT COUNT(*) FROM goals WHERE user_id = ?1 AND game_id = ?2 AND archived_at IS NULL) AS goals,
      (SELECT COUNT(*) FROM cues WHERE user_id = ?1 AND game_id = ?2 AND archived_at IS NULL) AS cues`).bind(...ids).first(),
    db.prepare("SELECT id FROM matches WHERE user_id = ? AND game_id = ? AND reviewed_at IS NULL ORDER BY played_at DESC LIMIT 1").bind(...ids).first(),
  ]);
  const ref = await ctx.ref();
  const step = (done, current, title, detail, action) => html`<li class="fr-step${done ? " done" : current ? " now" : ""}">
    <span class="fr-mark" aria-hidden="true">${done ? raw(GRADE_ICONS.applied) : ""}</span>
    <span class="fr-body"><b>${title}</b><span class="small">${detail}</span>${current && action}</span>
  </li>`;
  const logged = counts.games > 0;
  return html`<section class="first-run">
  <div class="fr-main">
    <h1>Your first game</h1>
    <p class="sub lg">Three steps to the first full loop. This list goes away after your first review; Play then shows the goal and what's waiting.</p>
    <ol class="fr-steps">
      ${step(!!goal, !goal, "Pick one goal", goal ? `${goal.title} · ${goalKey(ref, goal).replace(/^Current goal /, "")}` : "Something you do every game and can count in the replay.", html`<a class="btn" href="/start">Pick a goal</a>`)}
      ${step(logged, !!goal && !logged, "Play a game, then quick log it", "Map, the heroes you played, and the replay code if you have it. In Overwatch the code is under Career Profile, History, Replays.", html`<a class="btn" href="/log">Log a game</a>`)}
      ${step(false, logged, "Review it in the replay", "Count your goal and write one lesson. About 10 minutes the first time.", toReview && html`<a class="btn" href="/games/${toReview.id}/review">Review it</a>`)}
    </ol>
    <h2>Your profile so far</h2>
    <div class="fr-counts">
      <a href="/games"><span class="num">${counts.games}</span><b>Games</b><span class="small muted">Logged games and their review status land here.</span></a>
      <a href="/plan"><span class="num goal">${counts.goals}</span><b>Goals</b><span class="small muted">${counts.goals ? "One active. Add another once this one is mostly automatic." : "None yet."}</span></a>
      <a href="/plan"><span class="num cue">${counts.cues}</span><b>Cues</b><span class="small muted">Cues come out of reviews. Your first review writes the first one.</span></a>
    </div>
  </div>
  <aside class="hero-card">${goalPanel(ref, { goals: goal ? [{ ...goal, games: 0, correct: 0, total: 0 }] : [] }, { demo: true, emptyHref: "/start" })}</aside>
</section>`;
}

// Game art for the examples, through the same helpers the app uses. With no
// game seeded (or a slug missing) each helper returns "" and the example
// still reads as text.
function homeArt(ref) {
  const id = (list, slug) => list?.find((x) => x.slug === slug)?.id;
  const face = (slug, cls = "") => (ref ? portrait(ref, id(ref.heroes, slug), cls) : "");
  const map = (slug, cls = "") => (ref ? mapThumb(ref, id(ref.maps, slug), cls) : "");
  const mode = (slug) => (ref ? modeIcon(ref, id(ref.modes, slug)) : "");
  return { ref, id, face, map, mode };
}

// The hero card for signed-out visitors: the same player a while later.
// Goals come from the shared focus-goal renderer, cues from cueLine, so the
// card can't drift from the app.
const SIX_MONTH_CUES = [
  { me: "cassidy", enemy: "tracer", then_text: "flashbang to prevent her from blinking away" },
  { me: "cassidy", enemy: "winston", then_text: "don't take Silver Bullet perk" },
];
// 40 games of 14 attempts, from about 60% to about 93%.
const SIX_MONTH_RATES = Array.from({ length: 40 }, (_, i) => Math.min(13, 8 + Math.round(i / 7) + (i % 3 === 0 ? 0 : 1)));
function sixMonths(art) {
  const ref = art.ref;
  const cass = art.id(ref.heroes, "cassidy");
  const cues = SIX_MONTH_CUES.map((c) => ({ scope: { me: [cass], enemy: [art.id(ref.heroes, c.enemy)] }, then_text: c.then_text }));
  return html`<div class="goal-panel six-mo">
  <div class="six-goal">${focusGoal(ref, cass, SIX_MONTH_RATES)}</div>
  <div class="six-sec"><span class="small muted">Now automatic</span>
    <ul class="six-cues">${cues.map((c) => html`<li><span>${cueLine(ref, c)}</span><span class="six-g">${streakDots(3)}${gradeTag("automatic")}</span></li>`)}</ul>
  </div>
</div>`;
}

// The example goal and cue, as real rows for the shared renderers. Same
// wording as the hero card.
const EX_GOAL = "Dodge roll towards cover, not to advance";
const exGoal = (art, stats = {}) => ({ title: EX_GOAL, scope_kind: "hero", scope_ref: art.id(art.ref.heroes, "cassidy"), target_pct: 80, ...stats });
const exCue = (art) => ({ scope: { me: [art.id(art.ref.heroes, "cassidy")], enemy: [art.id(art.ref.heroes, "tracer")] }, then_text: SIX_MONTH_CUES[0].then_text });

// Step 2's example: one row of the Games table, through gamesTable itself.
function exGame(art) {
  const ref = art.ref;
  const cass = art.id(ref.heroes, "cassidy");
  return gamesTable([{
    queue: "Competitive", format: "5v5 role queue", stack: { n: 2, label: stackName(2) },
    modeIcon: art.mode("escort"), played: { day: "5 Dec", time: "21:42" },
    map: "Circuit Royal", mapImg: mapImage(ref, art.id(ref.maps, "circuit-royal")), mode: "Escort",
    heroes: [{ face: heroFace(ref, cass), parts: ["ATT", "DEF"].map((x) => html` <span class="ptag">${x}</span>`) }],
    tags: [], cues: null, lessons: null,
  }]);
}

// A small example under each step, built from the app's own pieces.
function stepDemos(art) {
  return [
    html`<div class="hd">${art.ref && goalItem(art.ref, exGoal(art), { note: "not counted yet" })}</div>`,
    html`<div class="hd hd-card">${art.ref && exGame(art)}</div>`,
    html`<div class="hd rg-demo">${art.ref && html`<div class="rg-body">${rgWhat({ ...exGoal(art), success_text: "I dodge-rolled to cover", failure_text: "I rolled forward into the open" }, true)}${score("", "ex", 14, 20, 80, true)}</div>`}</div>`,
    html`<div class="hd rg-demo">${art.ref && html`<div class="cue-row"><span class="cue-text">${cueLine(art.ref, exCue(art))}</span><div class="seg grades-seg">${GRADES.map((g) => gradeChip("g_ex", g, g.value === "applied"))}</div></div>`}</div>`,
];
}

export async function home(ctx) {
  const first = await firstRun(ctx);
  // After the first loop a signed-in player gets Next up, not the pitch.
  if (ctx.signedIn && !first && ctx.game) return nextUp(ctx);
  const art = homeArt(!first && ctx.ref ? await ctx.ref() : null);
  const demos = stepDemos(art);
  const gone = !ctx.signedIn && ctx.url.searchParams.has("deleted") && html`<div class="notice ok" role="status">Your account and everything on it were deleted.</div>`;
  const body = html`${gone}${first && homeBanner(ctx.me)}${first ?? html`
<section class="home-hero">
  <div class="hero">
    <h1 class="display dict"><span class="alt">over·learn</span> <span class="pron">/ˌōvərˈlərn/</span></h1>
    <p class="dict-def"><i>verb.</i> To keep practicing a skill after you can already do it correctly, until it happens without thinking.</p>
    <p class="lede">A practice log for the coaching you already get. Take the points from your coach, a community guide or your own VOD review, then keep working on them, game after game, until they come naturally.</p>
    <div class="row">
      ${ctx.signedIn ? html`<a class="btn big" href="/log">Open the log</a>` : html`<a class="btn big" href="/signup">Sign up</a><a class="btn" href="/login">Log in</a>`}
      <a class="btn" href="#how">See how it works</a>
    </div>
  </div>
  <aside class="hero-card" aria-label="Example: a player six months in">${art.ref && sixMonths(art)}</aside>
</section>`}

<section class="home-sec" id="how">
  <h2 class="home-h">How it fits with your coaching</h2>
  <ol class="steps">${STEPS.map(([when, t, d], i) => html`<li class="step">
    <span class="step-k"><i>${i + 1}</i>${when}</span>
    <h3>${t}</h3>
    <p>${d}</p>
    ${demos[i]}
  </li>`)}</ol>
</section>

<section class="home-sec">
  <h2 class="home-h">Build coaching notes into action items...</h2>
  <div class="pair">
    <div class="pair-card goal">
      <h3>Goal</h3>
      <p>The one thing you're working on, written so you can count it in a replay. It measures what you did, not whether you won, so a loss can still be a good day of practice. Research on learning skills favors this kind of process goal (<a class="cite" href="/methods#process-goals">process goals</a>).</p>
      <div class="demo">
        <span class="eyebrow">Example</span>
        ${art.ref && goalItem(art.ref, exGoal(art, { correct: 14, total: 20, games: 4 }))}
      </div>
    </div>
    <div class="pair-card cue">
      <h3>Cue</h3>
      <p>A smaller if-then reminder, the kind a coach calls out in a VOD. It only comes up in games where its "if" applies, and you note whether it happened. If-then plans have been shown to help people follow through (<a class="cite" href="/methods#if-then-cues">if-then cues</a>).</p>
      <div class="demo">
        <span class="eyebrow">Example</span>
        ${art.ref && html`<div class="cue-demo"><span class="k">If</span><span>${ifParts(art.ref, exCue(art)).art}</span></div>
        <div class="cue-demo"><span class="k">Then</span><span>${SIX_MONTH_CUES[0].then_text}</span></div>`}
      </div>
    </div>
  </div>
</section>

<section class="home-sec">
  <h2 class="home-h">...or receive them from coaches and players</h2>
  <div class="pair social">
    <div class="pair-card goal">
      <h3>Assigned by your coach</h3>
      <p>A coach can assign goals and cues straight to your practice plan, ahead of your own in the queue. You do the counting and grading in your own reviews, and your coach can follow how each point is going.</p>
      <div class="demo">
        <span class="eyebrow">Example</span>
        ${art.ref && goalItem(art.ref, { title: "Team check before every engagement", scope_kind: "all", scope_ref: null, origin: "coach", coach_name: "ember" }, { note: "next in your queue" })}
      </div>
    </div>
    <div class="pair-card cue">
      <h3>Suggested by other players</h3>
      <p>Players you follow can suggest a goal or cue for you to accept or dismiss, and you can suggest them to other players. Everything that isn't self-made is tagged with where it came from, whether that's a coach, a player or a guide's link.</p>
      <div class="demo">
        <span class="eyebrow">Example</span>
        ${art.ref && html`<div class="cue-ex">${cueLine(art.ref, { ...exCue(art), then_text: SIX_MONTH_CUES[1].then_text, scope: { ...exCue(art).scope, enemy: [art.id(art.ref.heroes, "winston")] } })}</div><div>${originTag({ suggested_by: "x", coach_name: "sage" })}</div>`}
      </div>
    </div>
  </div>
</section>

<section class="home-sec home-why">
  <h2 class="home-h">Backed by real skill acquisition research</h2>
  <p class="home-note">None of this is new. It's a log built around what research says about how people learn and keep skills, and it sits alongside whatever coaching you already use. The Methods page cites the studies behind each part. Goals you mark done don't disappear: they come back later as unannounced spot checks in a review, spaced further apart each time you hold the target, and a goal that has slipped goes back in your queue.</p>
  <div class="topics">${TOPICS.map(([id, t]) => html`<a href="/methods#${id}">${t}</a>`)}</div>
</section>

<section class="home-sec home-quiet">
  <h2 class="home-h">What you won't find here</h2>
  <p class="home-note">Overlearn doesn't chase win streaks, SR or rank predictions. It stays with the things you can change: what you do in each game, and whether it's getting easier.</p>
</section>`;
  return page(ctx, { title: "", body, share: { image: "home", title: "Overlearn: a practice log for the coaching you already get" } });
}

// ---------- methods ----------

const SECTIONS = [
  {
    id: "overlearning",
    title: "Overlearning",
    body: html`
<p>Overlearning is practice that continues after a skill is first performed correctly. The clearest summary is a meta-analysis of overlearning studies: extra practice past the first correct performance improved retention, and the advantage shrank as the time between practice and test grew (${cite("driskell1992", "Driskell, Willis & Copper, 1992")}).</p>
<p>A neuroimaging study found a second effect that matters more for games, where one skill is learned on top of another. People who kept training a visual task for a short time after their performance had plateaued were protected from interference when a second task was learned straight afterward. People who stopped at the plateau lost the first skill to the second. The overlearned skill showed a fast shift toward inhibitory brain chemistry, which the authors read as the skill being locked in (${cite("shibata2017", "Shibata et al., 2017")}).</p>
<h3>In Overlearn</h3>
<p>A grade of <b>Applied</b> means you did the right thing, on time, with deliberate thought. That is correct, and it isn't enough. A cue stays in the <i>learning</i> state, due in every game it applies to, until it has been graded <b>Automatic</b> on three separate days. Only then does it move to <i>learned</i> and start spacing out. A Missed grade on a learned cue puts it back into learning.</p>
<h3>Limits</h3>
<p>The earlier studies mostly tested retention after a week or less. A follow-up with longer intervals found that the benefit of overlearning fades within several weeks and is a poor use of time compared to spacing (${cite("rohrer2005", "Rohrer et al., 2005")}). That is why Overlearn uses overlearning to get a cue to automatic and then hands it to a spaced schedule, rather than drilling it indefinitely.</p>`,
    refs: ["driskell1992", "shibata2017", "rohrer2005"],
  },
  {
    id: "if-then-cues",
    title: "If-then cues",
    body: html`
<p>A goal says what you want ("stop overextending"). An implementation intention says when and how: "If <i>situation</i>, then I will <i>response</i>." Gollwitzer's work showed that linking a specific cue to a specific response hands control of the action to the situation, so the response starts with less deliberate effort when the cue appears (${cite("gollwitzer1999", "Gollwitzer, 1999")}).</p>
<p>A meta-analysis of 94 independent tests with more than 8,000 participants found a medium-to-large effect of forming if-then plans on reaching goals, over and above the goal itself (${cite("gollwitzer2006", "Gollwitzer & Sheeran, 2006")}). In sport, a field study with 107 competitive tennis players found that those who made if-then plans for coping with disruptive thoughts and feelings rated their performance in a critical match higher than players without plans, and so did their trainers or teammates (${cite("achtziger2008", "Achtziger, Gollwitzer & Sheeran, 2008")}).</p>
<h3>In Overlearn</h3>
<p>Every lesson from a review becomes a cue with an <b>if</b> and a <b>then</b>. The if is scoped to the context that makes it true (you, a map, a part of a map, an ally, an enemy), so the cue only comes up for grading in games where that context was present. If a lesson has no trigger the game hands you (for example, "on this hero, track the enemy's cooldown"), it is saved as a goal instead, because there is nothing to react to.</p>
<h3>Limits</h3>
<p>The studies behind these reviews mostly test one simple goal at a time (${cite("gollwitzer2006", "Gollwitzer & Sheeran, 2006")}). A fast game has many triggers at once, so the method relies on keeping the active list short (a lesson or two per game, not a list of everything that went wrong) and on narrowing a cue when it fires in the wrong places.</p>`,
    refs: ["gollwitzer1999", "gollwitzer2006", "achtziger2008"],
  },
  {
    id: "spacing",
    title: "Spaced review and retrieval",
    body: html`
<p>The spacing effect: the same amount of practice spread out over time is remembered better than practice massed together. A review of 317 experiments found this across the literature, and that the best gap between sessions grows with how long you need to remember the material (${cite("cepeda2006", "Cepeda et al., 2006")}).</p>
<p>The testing effect is its partner. Retrieving something from memory strengthens it more than reviewing it again. Students who were tested on a passage remembered more a week later than students who reread it, even though rereading looked better on a test five minutes later (${cite("roediger2006", "Roediger & Karpicke, 2006")}).</p>
<h3>In Overlearn</h3>
<p>Done goals are spaced too. When you mark a goal done it leaves your pre-queue list, then comes back as an unannounced spot check in a later review of a game it applies to: you count it as usual, with no warning beforehand. If you hold the target the next check is further out, and if you fall below it the goal goes back to the front of your queue.</p>
<p>Cue scheduling follows the approach of the SM-2 algorithm behind SuperMemo and Anki (${cite("wozniak1990", "Woźniak, 1990")}). Each cue has an interval and an ease. Automatic stretches the interval and raises the ease, Applied stretches it, Late stretches it only a little, and Missed resets it to a day and lowers the ease. Didn't come up never moves the schedule. The schedule is replayed from the cue's whole grade history, so correcting an old grade gives the same result as grading it right the first time.</p>
<p>Grading is the retrieval step. In review you recall what the cue asks, find the moment in the replay, and judge whether you did it. That is a test, not a reread of a list.</p>
<h3>Limits</h3>
<p>The spacing and testing literature is mostly about verbal and factual memory (${cite("cepeda2006", "Cepeda et al., 2006")}). Cues in a game are closer to perceptual-motor decisions, and the intervals that work best for them are not established. The schedule is a reasonable default, not a tuned model.</p>`,
    refs: ["cepeda2006", "roediger2006", "wozniak1990"],
  },
  {
    id: "process-goals",
    title: "Process goals and deliberate practice",
    body: html`
<p>Ericsson and colleagues described deliberate practice as work designed to improve a specific part of performance, with clear goals, full concentration and immediate feedback. In their study of violinists, the best performers had accumulated far more of it than the others (${cite("ericsson1993", "Ericsson, Krampe & Tesch-Römer, 1993")}).</p>
<p>The goals that support this kind of practice are process goals: what you do, not what happens. In a study of dart throwing, learners who set process goals (the steps of the throw) and switched to outcome goals only once the steps were automatic outperformed learners who chased the score from the start. Recording their own progress helped further (${cite("zimmerman1997", "Zimmerman & Kitsantas, 1997")}).</p>
<h3>In Overlearn</h3>
<p>A goal is a specific behavior you can count in a replay, like "get to cover before every reload", with a target success rate. In review you count attempts and successes, and the goal's history shows the rate over time. Win and loss tracking is off by default and is never shown in game lists, so the record you look at is the record of what you practiced.</p>
<h3>Limits</h3>
<p>A later meta-analysis found that deliberate practice explains a real but limited share of differences in performance: about a quarter in games, less in sports, and much less in professions (${cite("macnamara2014", "Macnamara, Hambrick & Oswald, 2014")}). Practice structure matters. It isn't the only thing that does.</p>`,
    refs: ["ericsson1993", "zimmerman1997", "macnamara2014"],
  },
  {
    id: "automaticity",
    title: "From deliberate to automatic",
    body: html`
<p>Classic accounts of skill learning describe the same path. Fitts and Posner split it into three stages: cognitive (working out what to do), associative (doing it with effort and fewer errors) and autonomous (doing it without attending to it) (${cite("fitts1967", "Fitts & Posner, 1967")}). Anderson's theory describes the mechanism as knowledge moving from facts you consult to procedures that run on their own, which is faster and frees attention for other things (${cite("anderson1982", "Anderson, 1982")}).</p>
<p>Attention to the steps helps a learner and hurts an expert. Experienced golfers putted better while doing a distracting second task than while attending to their stroke. Experienced soccer players dribbled better with their strong foot when distracted, but better with their weak foot when attending to it, and novices did better attending to the steps with either foot (${cite("beilock2002", "Beilock et al., 2002")}). This is the pattern behind choking under pressure: a well-learned skill falls apart when you start monitoring it step by step.</p>
<p>Automatic execution doesn't mean experts stop thinking. A review of skilled action across sport, music and other fields argues that cognitive control is part of nearly all of it, but it moves up to strategy (reading the situation, choosing what to do, adapting) and grows as the task gets harder (${cite("christensen2016", "Christensen, Sutton & McIlwain, 2016")}). Part of what looks like instinct is recognition. Chess masters recalled real game positions far better than weaker players, but not random ones, because they saw the board as familiar groups of pieces rather than single pieces (${cite("chase1973", "Chase & Simon, 1973")}). In StarCraft II replay data from 3,360 players, one of the strongest signs of a higher league was how quickly a player acted after looking at a new part of the map (${cite("thompson2013", "Thompson et al., 2013")}).</p>
<h3>In Overlearn</h3>
<p>The grade scale maps onto those stages. Missed and Late mean the cue is still at the cognitive stage. Applied is the associative stage: correct, with effort. Automatic is the autonomous stage, and it's the only grade that counts toward a cue being learned. In a game where attention is the scarce resource, the point of a cue is to stop needing attention.</p>
<p>That's also why Overlearn asks nothing of you during a match. You look at your goal and cues before you queue, and the step-by-step thinking (counting, grading, choosing the next lesson) happens afterward, in the replay.</p>
<h3>Limits</h3>
<p>Automatic is a self-report. You can't observe your own attention directly, so the grade means "I don't remember having to think about it." Grading it on separate days is a guard against one good game passing for a learned habit. The attention studies use short motor tasks like putting and dribbling, and the StarCraft data is a snapshot across players, not a record of anyone learning over time, so neither shows directly how a cue in a team game becomes automatic.</p>`,
    refs: ["fitts1967", "anderson1982", "beilock2002", "christensen2016", "chase1973", "thompson2013"],
  },
  {
    id: "self-review",
    title: "Structured self-review",
    body: html`
<p>After-action reviews come from military and aviation training. A meta-analysis of debriefs across settings found that teams and individuals who debriefed improved by about 20 to 25 percent on average over those who didn't, and that debriefs with a clear structure and focus worked better than open-ended ones (${cite("tannenbaum2013", "Tannenbaum & Cerasoli, 2013")}).</p>
<p>Order matters in self-assessment. When people see a number before making a judgment, the number pulls the judgment toward it, even when it is irrelevant (${cite("tversky1974", "Tversky & Kahneman, 1974")}).</p>
<h3>In Overlearn</h3>
<p>Review has a fixed structure. Every goal gets counts. Every cue whose trigger came up gets a grade. Each game ends with at least one lesson, a new cue or a rewritten version of an old one, so a review produces something to practice instead of a list of complaints. Reviews are done from replay codes where the game supports them, which give a free camera, and the log tracks when a patch is about to make replays unplayable.</p>
<p>Stats are never shown before or beside a self-report, so your grade and your mood ratings are your own read, not an echo of the numbers.</p>
<h3>Limits</h3>
<p>The debrief meta-analysis includes both team and individual debriefs (${cite("tannenbaum2013", "Tannenbaum & Cerasoli, 2013")}). Solo review is the same structure with no second reader, which is where a coach fits.</p>`,
    refs: ["tannenbaum2013", "tversky1974"],
  },
  {
    id: "affect",
    title: "Affect check-ins and tilt",
    body: html`
<p>Russell's circumplex model describes moods as points on two dimensions: how pleasant or unpleasant a state is, and how activated or calm (${cite("russell1980", "Russell, 1980")}). The Affect Grid turns that into a single-item measure: one tap on a grid whose axes are pleasure and arousal. It is quick enough to repeat often and tracks longer mood questionnaires reasonably well (${cite("russell1989", "Russell, Weiss & Mendelsohn, 1989")}).</p>
<p>Naming a feeling has an effect of its own. In an fMRI study, labeling the emotion in a face reduced amygdala response compared to other ways of attending to it (${cite("lieberman2007", "Lieberman et al., 2007")}).</p>
<h3>In Overlearn</h3>
<figure class="mood-fig">${moodGrid({ name: "methods-grid", value: { valence: -1, arousal: 1 }, was: { valence: 1, arousal: 0 }, label: "Example mood grid", large: true })}<figcaption class="small muted">The check-in grid is 5 columns by 5 rows. Across is how pleasant you feel, from unpleasant on the left to pleasant on the right. Up and down is how much energy you have, from calm at the bottom to wired at the top. The outlined square is where this player was coming in, the filled one is where they ended up after the game: less pleasant, more activated.</figcaption></figure>
<p>Each game has two taps on a 5×5 grid: one coming in (carried over if you check in again within 30 minutes) and one after the game. If the after-game tap is two or more steps less pleasant than coming in, with energy the same or higher, that is the tilt pattern. When it shows up you're asked whether you felt in control, and the game is flagged quietly, shown only on its own review page. Over time the flags show which conditions tilt you, without a number in your face mid-session.</p>
<p>Both taps are optional. You can leave either one blank for a game, clear a carried-over state, or turn check-ins off entirely if they aren't useful to you or feel intrusive.</p>
<h3>Limits</h3>
<p>The original Affect Grid is 9×9. Overlearn uses 5×5 to keep it to one quick tap on a phone, which trades away some resolution. Tilt detection is a simple rule, not a validated measure.</p>`,
    refs: ["russell1980", "russell1989", "lieberman2007"],
  },
];

// Methods follows the loop on the home page: what you take in, what you
// log, how you review, what you keep, and how it repeats.
const ORDER = [
  ["process-goals", "01 · Take a goal in"],
  ["affect", "02 · Log the game"],
  ["self-review", "03 · Review it"],
  ["if-then-cues", "04 · Keep a lesson"],
  ["overlearning", "05 · Repeat"],
  ["automaticity", "05 · Repeat"],
  ["spacing", "05 · Repeat"],
];
const ORDERED = ORDER.map(([id, step]) => ({ ...SECTIONS.find((s) => s.id === id), step }));

export function methods(ctx) {
  const body = html`
<div class="method">
  <nav class="toc" aria-label="Sections">
    <span class="eyebrow">On this page</span>
    ${ORDERED.map((s, i) => html`<a href="#${s.id}"><span class="num-tag">${String(i + 1).padStart(2, "0")}</span> ${s.title}</a>`)}
    <a href="#sources"><span class="num-tag">—</span> All sources</a>
  </nav>
  <div class="prose">
    <p class="lede">This page explains why Overlearn's log asks what it does, with a source link for each claim. You don't need it to use the site.</p>
    <p>Overlearn doesn't add a new theory of practice, and it isn't meant to replace your coach, a community guide or your own review. It is an optional place to keep the points you already work on. The sections follow the routine in order, from the goal you take into a match to how a cue is repeated until it sticks. Each says what the research found, what Overlearn does with it, and where the evidence runs out.</p>
    ${ORDERED.map((s, i) => html`<section id="${s.id}" class="msec">
      <span class="eyebrow">The loop · ${s.step}</span>
      <div class="panel-h"><span class="num-tag">${String(i + 1).padStart(2, "0")}</span><h2>${s.title}</h2></div>
      ${s.body}
      <details class="srcs"><summary class="small">Sources (${s.refs.length})</summary>${refList(s.refs)}</details>
    </section>`)}
    <section id="sources" class="msec">
      <div class="panel-h"><h2>All sources</h2></div>
      ${refList(Object.keys(SOURCES).sort((a, b) => SOURCES[a].cite.localeCompare(SOURCES[b].cite)))}
    </section>
  </div>
</div>`;
  return page(ctx, { title: "Methods", heading: "Methods", body, share: { image: "methods", description: "The research behind Overlearn: process goals, if-then plans, overlearning, spaced review, structured self-review and mood check-ins, with what each study does and doesn't show." } });
}
