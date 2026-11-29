// Rounds as the agent writes them, for the browser tests.

export function option(text, recommended, extra = {}) {
  return {
    text,
    description: [{ type: "text", body: `${text}: what it means in practice.` }],
    recommended,
    consequence: `With ${text}, the topic goes this way.`,
    ...extra,
  };
}

/// A basis naming something read in this session, so the recommendation starts selected.
export const observed = { kind: "observed", note: "Read in the project's README." };

/// A question as the agent writes it. A question with a recommended option rests on `basis`
/// (observed unless given); one without rests on nothing and carries `noRecommendation`.
export function question(id, text, { cls = "human", premises = [], options, basis = observed, noRecommendation } = {}) {
  const chosen = options ?? [option(`${id} yes`, true), option(`${id} no`, false)];
  const recommended = chosen.some((o) => o.recommended);
  return {
    id,
    text,
    class: cls,
    why_now: `Later questions rest on ${id}.`,
    premises,
    background: [{ type: "text", body: `Background for ${id}: the terms it uses.` }],
    options: chosen,
    ...(recommended ? { recommendation_basis: basis } : {}),
    ...(noRecommendation ? { no_recommendation: noRecommendation } : {}),
  };
}

export function decision(id, name, decidedBy) {
  return { id, name, text: `${name}, written out in full.`, decided_by: { question: decidedBy } };
}

export const roundOne = {
  title: "壁打ちの画面",
  original_request: "I want to answer brainstorm questions on a screen, not in the chat.",
  subject: "Purpose",
  questions: [question("q1", "Who reads the screen?")],
  finished_picture: "a = Screen\nb = ? Storage\n| a | b |\na -> b : saves",
};

export const roundTwo = {
  subject: "Storage",
  questions: [
    question("q2", "Where does the data live?", {
      premises: ["d1"],
      options: [
        option("One JSON file", true),
        option("A database", false),
        option("Memory only", false),
      ],
    }),
    question("q3", "What is the file called?", { cls: "provisional", premises: ["d1"] }),
    question("q4", "Who may delete the data?"),
  ],
  records: { decisions: [decision("d1", "Person reads cards", "q1")] },
};

/// Sends `body` the way a provisional question now arises: the agent sends every question as
/// a human one, and the person makes those written with `cls: "provisional"` provisional.
export async function roundWithSwaps(shoryo, body) {
  const provisional = (body.questions ?? []).filter((q) => q.class === "provisional").map((q) => q.id);
  const questions = (body.questions ?? []).map((q) => (q.class === "provisional" ? { ...q, class: "human" } : q));
  await shoryo.round({ ...body, ...(body.questions ? { questions } : {}) });
  for (const question of provisional) await shoryo.op({ op: "swap_class", question });
}

/// Round 1 sent, round 2 on the screen: q2 and q4 are human questions, and the person has made
/// q3 provisional.
export async function twoRounds(shoryo) {
  await shoryo.round(roundOne);
  await shoryo.submit();
  await roundWithSwaps(shoryo, roundTwo);
}
