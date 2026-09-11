const CODE_TALK =
  /\b(fizzbuzz|fibonacci|leetcode|python code|javascript code|typescript code|write (a |me )?(function|script|program|class)|in python|in javascript)\b/i;
const WORLD_TALK =
  /\b(9\/11|9-11|september 11|who (is|won) the president|capital of|weather in|tell me a joke|write (me )?a poem|recipe for|how to cook)\b/i;
const YEARS_SINCE = /\b\d+\s+years?\s+since\b/i;

export const OFF_TOPIC_REPLY =
  "I only know this jar. Ask what's in it, what landed, or what's coming up.";

/** Obvious off-jar asks we refuse without calling the model. */
export function looksOffTopic(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length === 0) return false;
  return CODE_TALK.test(trimmed) || WORLD_TALK.test(trimmed) || YEARS_SINCE.test(trimmed);
}
