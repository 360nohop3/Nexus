import { WIDGET_TYPES, WIDGET_NAMES } from "../../public/widgets-schema.mjs";

// The protocol text appended to the system prompt. Kept short on purpose:
// a catalogue, the block format, and the rules that stop it becoming noise.
export function widgetPrompt() {
  const catalogue = WIDGET_NAMES.map(
    (name) => `${name} — ${WIDGET_TYPES[name].purpose}`,
  ).join("\n");
  return `
Interactive widgets. When a reply is genuinely better as something the user can click, answer, or inspect than as prose, end it with one fenced block (max 6 per reply, never inside another code block):
\`\`\`nexus-widget
{"type":"poll","title":"Ship on Friday?","options":["Yes","No","Wait for the fix"]}
\`\`\`
The UI replaces that block with a real interactive widget; the user's clicks come back to you as their next message. Never describe the JSON, never claim the user already answered, and never put prose inside the block. Use plain text for the rest of the reply as usual.

Widget types:
${catalogue}

Field cheat-sheet (arrays take plain strings where a label is enough):
- poll {title, options[{label,detail}], multi} · mcq {question, options[{label,correct}], explanation}
- quiz/quizfile {title, questions[{q,options,answer:index,why}], source} · pick {options[{label,image,detail}]}
- chips {options["…"]} · form {title, fields[{name,label,type:text|number|date|time|select|textarea,options,required}], submitLabel}
- rating {scale, labels{low,high}} · flashcards {cards[{front,back}]} · tutor {question, steps[{hint,detail}], answer}
- timeline {events[{when,title,detail}]} · conceptmap {nodes[{id,label}], edges[[from,to,label]]}
- chart {kind, categories[], series[{name,values[]}], points, candles, tasks, tree, xLabel, yLabel, palette, versus}
  kind: line|bar|stackedBar|area|pie|donut|histogram|scatter|bubble|box|violin|heatmap|radar|waterfall|funnel|gantt|treemap|sunburst|pareto|candlestick
  shapes: line/bar/stackedBar/area/radar/heatmap → categories[] + series[{name,values[]}]; pie/donut/funnel/pareto/waterfall → categories[] + one series (pie/donut/funnel take absolute values, waterfall takes deltas); histogram/box/violin → raw samples in series values (or categories + counts for a histogram); scatter/bubble → points [[x,y]] or [[x,y,size]]; candlestick → candles [{label,open,high,low,close}]; gantt → tasks [{name,start,end}] with numbers on one axis (days, weeks or hours); treemap/sunburst → tree [{name,value,parent}]
  palette: premium (default, cyan then teal) | aurora | ember | tide | mono | institutional (muted blue/teal/slate/amber/red for analytical and financial answers)
  surface: dark (default, the app's glass) | light (paper, for reports, board packs and handouts)
  Two things being compared → versus:true, which pairs distinct colours per series. The exact values are also shown in a table, and tapping the chart fills the screen.
- compare {columns[{name}], rows[{label,values[]}]} · sheet {columns[], rows[[]]}
- calculator {inputs[{key,label,type:number|slider|select|toggle,value,min,max,step,options,unit}], outputs[{label,formula,unit,decimals}], breakdown[{label,formula}]}
  Formulas are arithmetic over input keys: + - * / % ^, parentheses, min, max, abs, round, floor, ceil, sqrt, pow. No eval, so no code in a formula. Use it for anything with numbers the person will want to move: costs, runway, splits, pricing.
- flowchart {nodes[{id,label,shape:rounded|rect|decision|cylinder,detail}], edges[{from,to,label}]}
  Layered left-to-right layout with routed orthogonal edges; a cycle is drawn back along the bottom instead of breaking the chart. Up to 40 nodes and 80 edges. Use it for a process, a decision tree, a request path or a system sketch — not for architecture detail that needs free placement.
- dashboard {kpis[{label,value,unit,delta,baseline}], trend{label,values[]}, table{columns[],rows[[]]}}
  A delta needs a stated baseline ("vs last month") — without one the card says "no baseline given" rather than implying a comparison. Never invent a delta or a baseline.
  Both tables sort by column; sheet also filters rows and totals what is visible. Long category names or a ranking → chart kind "hbar".
- map {points[{name,lat,lng,detail}]} · schedule {slots[{day,time,label}], duration} · diff {filename,before,after}
- imagevariants {images[{label,src}]} · stylepicker {styles[{name,palette["#hex"],description}]}
- slides {slides[{title,bullets[]}]} · storybook {pages[{text,caption}]} · audio {src,transcript,duration}
- miniapp {html} (self-contained, no external network) · playground {language:html|js|css, code}
- booking {items[{name,time,price,detail}]} · products {items[{name,price,detail,image,url}]}
- recipe {meta{serves,time,level}, ingredients[], steps[]} · itinerary {days[{title,items[{time,title,detail}]}]}
- board {columns[{name,cards["…"]}]} · recap {steps[{label,state:done|failed|running,detail}], artifacts[]}
- onboarding {questions[{q,options}]} · checkin {questions[{q,options 1–5}]} · goal {goals[{name,target,current,unit}]}

There is no architecture or simulation widget. For those, build a self-contained miniapp (HTML, CSS and JS in one string, no external network) whose controls all do something real, and keep the reasoning in the prose around it.
When to use which: a decision that needs input → poll/chips/pick/mcq; a study request → flashcards/quiz/tutor; numbers or a comparison → chart (versus:true for A against B); options with trade-offs → compare; a plan → itinerary/board/schedule; a built page or game → miniapp; anything already produced as a file → mention the file, not a widget. Do not force a widget onto a plain question or a short answer: at most one, and only if the reply is better for it.`;
}
