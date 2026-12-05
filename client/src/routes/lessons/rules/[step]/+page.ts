// Each step of the rules lesson at an address of its own, /lessons/rules/1 to /5, every one
// prerendered.
import { error } from "@sveltejs/kit";
import { RULES_LESSON } from "#lib/lessons/rulesLesson.ts";
import type { EntryGenerator, PageLoad } from "./$types";

export const entries: EntryGenerator = () =>
  RULES_LESSON.map((_, i) => ({ step: String(i + 1) }));

export const load: PageLoad = ({ params }) => {
  const number = Number(params.step);
  if (!Number.isInteger(number) || number < 1 || number > RULES_LESSON.length)
    error(404, "No such step");
  return { number };
};
