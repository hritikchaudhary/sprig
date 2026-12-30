/**
 * Pet safety classification from a species' free-text toxicity note.
 *
 * Species care profiles already carry a `toxicity` string (e.g. "Toxic to cats
 * and dogs — calcium oxalate crystals" or "Non-toxic, pet-safe"). We derive a
 * structured level from it at read time so the feature works on existing data
 * with no migration or re-generation. Only pet-relevant claims can produce a
 * pet result; a claim about humans alone does not establish pet safety.
 */
export type SafetyLevel = "toxic" | "safe" | "unknown";

export function plantSafety(toxicity?: string | null): {
  level: SafetyLevel;
  label: string;
} {
  const t = (toxicity ?? "")
    .toLowerCase()
    .replace(/n['’]t\b/g, " not")
    .replace(/\bnever\b/g, "not")
    .trim();
  if (!t || /^[—–-]+$/.test(t)) {
    return { level: "unknown", label: "Safety unknown" };
  }

  // Keep independent claims apart so a human-only statement cannot qualify a
  // pet claim elsewhere (or vice versa). Commas cover common generated forms
  // such as "safe for humans, toxic to cats".
  // A new predicate can change the subject ("safe for pets and toxic to
  // humans"). A list of subjects ("toxic to people and cats") stays intact.
  const claims = t.split(
    /[\n;,.!?]|—|–|\b(?:but|however|whereas)\b|\band\b(?=\s+(?:(?:is|are)\s+)?(?:not\s+|non[- ]?)?(?:safe|pet[- ]?(?:safe|friendly)|toxic|poisonous|unsafe|harmful|dangerous)\b)/,
  );
  const petSubject = /\b(?:pets?|cats?|dogs?|animals?)\b/;
  const hazard =
    /\b(?:toxic|poison(?:ous)?|harmful|irritat(?:e|es|ing|ion)|dangerous|unsafe|vomiting|diarrh(?:ea|oea)|not\s+(?:(?:considered|generally)\s+)?(?:pet[- ]?)?(?:safe|friendly))\b/;
  const negatedHazard = /\b(?:not\s+|non[- ]?)(?:toxic|poisonous|harmful|dangerous)\b/g;
  const uncertain =
    /\?|\b(?:unknown|uncertain|unconfirmed|probably|possibly|except|only|may|might|not|no|cannot|unlikely|unclear|avoid|unverified|limited|if|unless|disagree|disputed|myth|false|misleading|conflicting|reportedly|depending|depends|conditional)\b/;
  let safe = false;
  for (const claim of claims) {
    if (!petSubject.test(claim)) continue;
    const normalized = claim
      .replace(negatedHazard, "safe")
      .replace(/not known to be (?:toxic|poisonous)/g, "unknown");
    if (hazard.test(normalized)) return { level: "toxic", label: "Toxic to pets" };
    if (
      /\bpet[- ]?(?:safe|friendly)\b|\bsafe (?:for|to|around) (?:pets?|cats?|dogs?|animals?)\b/.test(
        normalized,
      )
    )
      safe = true;
  }
  if (
    safe &&
    !uncertain.test(t.replace(negatedHazard, "safe")) &&
    !hazard.test(t.replace(negatedHazard, "safe"))
  ) {
    return { level: "safe", label: "Pet-safe" };
  }
  return { level: "unknown", label: "Safety unknown" };
}
