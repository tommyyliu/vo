// Each problem at an address of its own, /lessons/problems/1 on, every one prerendered.
import { error } from "@sveltejs/kit";
import { PROBLEMS } from "#lib/problems/problems.ts";
import type { EntryGenerator, PageLoad } from "./$types";

export const entries: EntryGenerator = () => PROBLEMS.map((_, i) => ({ number: String(i + 1) }));

export const load: PageLoad = ({ params }) => {
  const number = Number(params.number);
  if (!Number.isInteger(number) || number < 1 || number > PROBLEMS.length) error(404, "No such problem");
  return { number };
};
