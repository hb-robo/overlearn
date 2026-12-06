// Public pages: the home page (/) and the Methods page (/methods). They
// describe the method and cite the research behind each part of it. Every
// link in SOURCES was checked to resolve to the paper (or its record) when
// it was added; keep it that way when adding one.
import { html } from "../lib/html.js";
import { page } from "./layout.js";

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
  },
  anderson1982: {
    cite: "Anderson, J. R. (1982). Acquisition of cognitive skill. Psychological Review, 89(4), 369–406.",
    url: "https://doi.org/10.1037/0033-295X.89.4.369",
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

const GRADES = [
  ["Missed", "The situation came up and the response didn't happen.", "bad"],
  ["Late", "It happened, after the window that mattered.", "bad"],
  ["Applied", "It happened on time, with deliberate thought. Correct.", ""],
  ["Automatic", "It happened on time without having to think about it.", "accent"],
  ["Didn't come up", "The trigger never appeared. The schedule doesn't move.", ""],
];

// ---------- home ----------

const LOOP = [
  ["01", "Take a goal in", "Before you queue, pick the one thing you're practicing this match: a behavior you can see and count in a replay, like “check the minimap before every engagement.” Not “win”, not “play better”."],
  ["02", "Log the game", "A quick log right after: map, heroes or role, who you played with and against, and a two-tap read of how you feel. Nothing to grade yet. Results are optional and off by default."],
  ["03", "Review it", "Later, from the replay. Count the goal first (attempts and successes), then grade every cue whose trigger came up, from Missed to Automatic."],
  ["04", "Keep one lesson", "Each review ends with exactly one lesson: a new if-then cue, or a sharper version of one you already have. One per game keeps the list short enough to carry into the next match."],
  ["05", "Repeat", "Goals track a success rate against a target. Cues stay in every game they apply to until graded Automatic on three separate days, then space out."],
];

const WHY = [
  ["process-goals", "Process goals", "Improvement comes from targeted, effortful work on specific parts of performance, measured by what you did rather than whether you won.", [["ericsson1993", "Ericsson et al., 1993"], ["zimmerman1997", "Zimmerman & Kitsantas, 1997"]]],
  ["affect", "Affect check-ins", "Two quick ratings, pleasure and activation, capture state well enough to spot tilt, and naming a feeling dampens it.", [["russell1989", "Russell et al., 1989"], ["lieberman2007", "Lieberman et al., 2007"]]],
  ["self-review", "Structured review", "Systematic debriefs after performance improve the next one by about a fifth on average.", [["tannenbaum2013", "Tannenbaum & Cerasoli, 2013"]]],
  ["if-then-cues", "If-then cues", "Plans in the form “if situation, then response” add a medium-to-large effect on top of the goal itself, including under competitive pressure.", [["gollwitzer2006", "Gollwitzer & Sheeran, 2006"], ["achtziger2008", "Achtziger et al., 2008"]]],
  ["overlearning", "Overlearning", "Practice that continues after the first correct performance improves retention and makes the skill resistant to interference.", [["driskell1992", "Driskell et al., 1992"], ["shibata2017", "Shibata et al., 2017"]]],
  ["spacing", "Spaced review", "Reviews spread over time beat the same amount crammed together, and testing yourself beats rereading.", [["cepeda2006", "Cepeda et al., 2006"], ["roediger2006", "Roediger & Karpicke, 2006"]]],
];

export function home(ctx) {
  const body = html`
<section class="hero">
  <span class="eyebrow">Overlearn</span>
  <h1 class="display">Practice past correct.</h1>
  <p class="lede">Overlearn is a practice log for competitive players and the coaches who work with them. You take one process goal into each match, a specific behavior you can count, and measure it in review instead of the scoreboard. Mistakes become if-then cues that you keep grading until they happen without thought. Getting it right once is where practice starts, not where it ends.</p>
  <div class="row">
    ${ctx.signedIn ? html`<a class="btn big" href="/log">Open the log</a>` : html`<a class="btn big" href="/login">Log in</a>`}
    <a class="btn" href="/methods">Read the method</a>
  </div>
</section>

<section class="stack-lg">
  <div class="panel-h"><h2>The loop</h2><span class="aside">One game at a time.</span></div>
  <div class="loop">${LOOP.map(([n, t, d]) => html`<div class="panel"><div class="panel-h"><span class="num-tag">${n}</span><h2>${t}</h2></div><p class="sub">${d}</p></div>`)}</div>
</section>

<section class="stack-lg">
  <div class="panel-h"><h2>Two units of practice</h2><span class="aside">A goal is what you bring in. A cue is what the game hands you.</span></div>
  <div class="units">
    <div class="panel unit">
      <div class="panel-h"><span class="num-tag">GOAL</span><h2>Deliberate practice</h2></div>
      <div class="goal-demo">Check the minimap before every engagement</div>
      <div class="row small"><span class="num">14/20</span><span class="num ok-t">70%</span><span class="muted">target 80%</span></div>
      <div class="meter"><i style="width:70%"></i><b style="left:80%"></b></div>
      <p class="sub">A process goal names something you do, not something that happens to you. You choose it before the match and count it in review, so the measure of a game is how often you did the thing, which you control, rather than the result, which you share with everyone else in it.</p>
    </div>
    <div class="panel unit">
      <div class="panel-h"><span class="num-tag">CUE</span><h2>If-then plan</h2></div>
      <div class="cue-demo"><span class="k">If</span><span>As Ana, vs. Winston</span></div>
      <div class="cue-demo"><span class="k">Then</span><span>hold sleep until he commits bubble when he jumps the backline</span></div>
      <div class="row tiny muted"><span class="tag">scope: hero + enemy</span><span class="tag">learning · every game in scope</span></div>
      <p class="sub">A cue's if is the context you pick: your hero, a map or part of one, an ally, an enemy. It only comes up in games where that context was there. The then says what to watch for and what to do about it. A lesson with no trigger, something you could do any time, becomes a goal instead.</p>
    </div>
  </div>
  <div class="panel grades-row">
    <div class="panel-h"><h2>Cue grades</h2><span class="aside">Applied is correct. Automatic is the target.</span></div>
    <div class="grades">${GRADES.map(([g, d, tone]) => html`<div><span class="tag ${tone}">${g}</span><span class="small muted">${d}</span></div>`)}</div>
  </div>
</section>

<section class="stack-lg">
  <div class="panel-h"><h2>Why it's built this way</h2><span class="aside">Each part of the method comes from a line of learning research.</span></div>
  <div class="grid3">${WHY.map(([id, t, d, refs]) => html`<a class="card why-card" href="/methods#${id}">
    <span class="card-title">${t}</span>
    <span class="small muted">${d}</span>
    <span class="tiny faint">${refs.map(([, label], i) => html`${i ? "; " : ""}${label}`)}</span>
  </a>`)}</div>
  <p class="sub">The <a href="/methods">Methods page</a> covers each one in detail, with links to the papers and notes on what the research does not show.</p>
</section>

<section class="panel plain">
  <div class="panel-h"><h2>What it leaves out</h2></div>
  <p class="sub">No streaks, badges or rank predictions. Wins and losses are optional and never shown in game lists, because an outcome mixes your play with everyone else's in the match. Stats never appear before or beside a self-report, so a number can't set the answer before you give it.</p>
</section>`;
  return page(ctx, { title: "", body });
}

// ---------- methods ----------

const SECTIONS = [
  {
    id: "overlearning",
    title: "Overlearning",
    body: html`
<p>Overlearning is practice that continues after a skill is first performed correctly. The idea dates to early memory research, and the clearest summary is a meta-analysis of overlearning studies: extra practice past the first correct performance reliably improved retention, more overlearning helped more, and the advantage shrank as the time between practice and test grew (${cite("driskell1992", "Driskell, Willis & Copper, 1992")}).</p>
<p>A neuroimaging study found a second effect that matters more for games, where one skill is learned on top of another. People who kept training a visual task for a short time after their performance had plateaued were protected from interference when a second task was learned straight afterward. People who stopped at the plateau lost the first skill to the second. The overlearned skill showed a fast shift toward inhibitory brain chemistry, which the authors read as the skill being locked in (${cite("shibata2017", "Shibata et al., 2017")}).</p>
<h3>In Overlearn</h3>
<p>A grade of <b>Applied</b> means you did the right thing, on time, with deliberate thought. That is correct, and it isn't enough. A cue stays in the <i>learning</i> state, due in every game it applies to, until it has been graded <b>Automatic</b> on three separate days. Only then does it move to <i>learned</i> and start spacing out. A Missed grade on a learned cue puts it back into learning.</p>
<h3>Limits</h3>
<p>A follow-up with long retention intervals found that the benefit of overlearning fades over weeks and is a poor use of time compared to spacing (${cite("rohrer2005", "Rohrer et al., 2005")}). That is why Overlearn uses overlearning to get a cue to automatic and then hands it to a spaced schedule, rather than drilling it indefinitely.</p>`,
    refs: ["driskell1992", "shibata2017", "rohrer2005"],
  },
  {
    id: "if-then-cues",
    title: "If-then cues",
    body: html`
<p>A goal says what you want ("stop overextending"). An implementation intention says when and how: "If <i>situation</i>, then I will <i>response</i>." Gollwitzer's work showed that linking a specific cue to a specific response hands control of the action to the situation, so the response starts with less deliberate effort when the cue appears (${cite("gollwitzer1999", "Gollwitzer, 1999")}).</p>
<p>A meta-analysis of 94 independent tests with more than 8,000 participants found a medium-to-large effect of forming if-then plans on reaching goals, over and above the goal itself (${cite("gollwitzer2006", "Gollwitzer & Sheeran, 2006")}). In sport, a field study with competitive tennis players found that if-then plans aimed at disruptive thoughts and feelings during matches improved performance (${cite("achtziger2008", "Achtziger, Gollwitzer & Sheeran, 2008")}).</p>
<h3>In Overlearn</h3>
<p>Every lesson from a review becomes a cue with an <b>if</b> and a <b>then</b>. The if is scoped to the context that makes it true (you, a map, a part of a map, an ally, an enemy), so the cue only comes up for grading in games where that context was present. If a lesson has no trigger the game hands you (for example, "on this hero, track the enemy's cooldown"), it is saved as a goal instead, because there is nothing to react to.</p>
<h3>Limits</h3>
<p>Most of this research uses simple, one-off goals. A fast game has many triggers at once, so the method relies on keeping the active list short (one lesson per game) and on narrowing a cue when it fires in the wrong places.</p>`,
    refs: ["gollwitzer1999", "gollwitzer2006", "achtziger2008"],
  },
  {
    id: "spacing",
    title: "Spaced review and retrieval",
    body: html`
<p>The spacing effect is one of the most replicated results in learning research: the same amount of practice spread out over time is remembered far better than practice massed together. A review of hundreds of experiments also found that the best gap between sessions grows with how long you need to remember the material (${cite("cepeda2006", "Cepeda et al., 2006")}).</p>
<p>The testing effect is its partner. Retrieving something from memory strengthens it more than reviewing it again. Students who were tested on a passage remembered more a week later than students who reread it, even though rereading looked better on a test five minutes later (${cite("roediger2006", "Roediger & Karpicke, 2006")}).</p>
<h3>In Overlearn</h3>
<p>Cue scheduling follows the approach of the SM-2 algorithm behind SuperMemo and Anki (${cite("wozniak1990", "Woźniak, 1990")}). Each cue has an interval and an ease. Automatic stretches the interval and raises the ease, Applied stretches it, Late stretches it only a little, and Missed resets it to a day and lowers the ease. Didn't come up never moves the schedule. The schedule is replayed from the cue's whole grade history, so correcting an old grade gives the same result as grading it right the first time.</p>
<p>Grading is the retrieval step. In review you recall what the cue asks, find the moment in the replay, and judge whether you did it. That is a test, not a reread of a list.</p>
<h3>Limits</h3>
<p>The spacing and testing literature is mostly about verbal and factual memory. Cues in a game are closer to perceptual-motor decisions, and the intervals that work best for them are not established. The schedule is a reasonable default, not a tuned model.</p>`,
    refs: ["cepeda2006", "roediger2006", "wozniak1990"],
  },
  {
    id: "process-goals",
    title: "Process goals and deliberate practice",
    body: html`
<p>Ericsson and colleagues described deliberate practice as work designed to improve a specific part of performance, with clear goals, full concentration and immediate feedback. In their study of violinists, the best performers had accumulated far more of it than the others (${cite("ericsson1993", "Ericsson, Krampe & Tesch-Römer, 1993")}).</p>
<p>The goals that support this kind of practice are process goals: what you do, not what happens. In a study of dart throwing, learners who set process goals (the steps of the throw) and switched to outcome goals only once the steps were automatic outperformed learners who chased the score from the start. Recording their own progress helped further (${cite("zimmerman1997", "Zimmerman & Kitsantas, 1997")}).</p>
<h3>In Overlearn</h3>
<p>A goal is a specific behavior you can count in a replay, like "check the minimap before every engagement", with a target success rate. In review you count attempts and successes, and the goal's history shows the rate over time. Win and loss tracking is off by default and is never shown in game lists, so the record you look at is the record of what you practiced.</p>
<h3>Limits</h3>
<p>A later meta-analysis found that deliberate practice explains a real but limited share of differences in performance: about a quarter in games, less in sports, and much less in professions (${cite("macnamara2014", "Macnamara, Hambrick & Oswald, 2014")}). Practice structure matters. It isn't the only thing that does.</p>`,
    refs: ["ericsson1993", "zimmerman1997", "macnamara2014"],
  },
  {
    id: "automaticity",
    title: "From deliberate to automatic",
    body: html`
<p>Classic accounts of skill learning describe the same path. Fitts and Posner split it into three stages: cognitive (working out what to do), associative (doing it with effort and fewer errors) and autonomous (doing it without attending to it) (${cite("fitts1967", "Fitts & Posner, 1967")}). Anderson's theory describes the mechanism as knowledge moving from facts you consult to procedures that run on their own, which is faster and frees attention for other things (${cite("anderson1982", "Anderson, 1982")}).</p>
<h3>In Overlearn</h3>
<p>The grade scale maps onto those stages. Missed and Late mean the cue is still at the cognitive stage. Applied is the associative stage: correct, with effort. Automatic is the autonomous stage, and it's the only grade that counts toward a cue being learned. In a game where attention is the scarce resource, the point of a cue is to stop needing attention.</p>
<h3>Limits</h3>
<p>Automatic is a self-report. You can't observe your own attention directly, so the grade means "I don't remember having to think about it." Grading it on separate days is a guard against one good game passing for a learned habit.</p>`,
    refs: ["fitts1967", "anderson1982"],
  },
  {
    id: "self-review",
    title: "Structured self-review",
    body: html`
<p>After-action reviews come from military and aviation training. A meta-analysis of debriefs across settings found that teams and individuals who debriefed improved by about 20 to 25 percent on average over those who didn't, and that debriefs with a clear structure and focus worked better than open-ended ones (${cite("tannenbaum2013", "Tannenbaum & Cerasoli, 2013")}).</p>
<p>Order matters in self-assessment. When people see a number before making a judgment, the number pulls the judgment toward it, even when it is irrelevant (${cite("tversky1974", "Tversky & Kahneman, 1974")}).</p>
<h3>In Overlearn</h3>
<p>Review has a fixed structure. Every goal gets counts. Every cue whose trigger came up gets a grade. Each game ends with exactly one lesson, either a new cue or a sharper version of an old one, so a review produces something to practice instead of a list of complaints. Reviews are done from replay codes where the game supports them, which give a free camera, and the log tracks when a patch is about to make replays unplayable.</p>
<p>Stats are never shown before or beside a self-report, so your grade and your mood ratings are your own read, not an echo of the numbers.</p>
<h3>Limits</h3>
<p>The debrief research mostly studies facilitated debriefs, often with a team. Solo review is the same structure with no second reader, which is where a coach fits.</p>`,
    refs: ["tannenbaum2013", "tversky1974"],
  },
  {
    id: "affect",
    title: "Affect check-ins and tilt",
    body: html`
<p>Russell's circumplex model describes moods as points on two dimensions: how pleasant or unpleasant a state is, and how activated or calm (${cite("russell1980", "Russell, 1980")}). The Affect Grid turns that into a single-item measure: one tap on a grid whose axes are pleasure and arousal. It is quick enough to repeat often and tracks longer mood questionnaires reasonably well (${cite("russell1989", "Russell, Weiss & Mendelsohn, 1989")}).</p>
<p>Naming a feeling has an effect of its own. In an fMRI study, labeling the emotion in a face reduced amygdala response compared to other ways of attending to it (${cite("lieberman2007", "Lieberman et al., 2007")}).</p>
<h3>In Overlearn</h3>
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
  ["if-then-cues", "04 · Keep one lesson"],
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
    <p class="lede">Overlearn doesn't add a new theory of practice. It puts several well-studied ones into one routine you can follow after every game. The sections follow that routine in order, from the goal you take into a match to how a cue is repeated until it sticks. Each says what the research found, what Overlearn does with it, and where the evidence runs out.</p>
    ${ORDERED.map((s, i) => html`<section id="${s.id}" class="msec">
      <span class="eyebrow">The loop · ${s.step}</span>
      <div class="panel-h"><span class="num-tag">${String(i + 1).padStart(2, "0")}</span><h2>${s.title}</h2></div>
      ${s.body}
      <details class="srcs"><summary class="tiny mono">Sources (${s.refs.length})</summary>${refList(s.refs)}</details>
    </section>`)}
    <section id="sources" class="msec">
      <div class="panel-h"><h2>All sources</h2></div>
      ${refList(Object.keys(SOURCES).sort((a, b) => SOURCES[a].cite.localeCompare(SOURCES[b].cite)))}
    </section>
  </div>
</div>`;
  return page(ctx, { title: "Methods", eyebrow: "Overlearn · method", heading: "Methods", body });
}
