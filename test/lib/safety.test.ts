import { describe, expect, it } from "vitest";
import { plantSafety } from "@/lib/safety";

describe("plantSafety", () => {
  it.each([
    ["Not safe for pets", "toxic", "Toxic to pets"],
    ["Safe for humans but toxic to cats", "toxic", "Toxic to pets"],
    ["Not pet-safe", "toxic", "Toxic to pets"],
    ["Non-toxic to cats", "safe", "Pet-safe"],
    ["Safe for pets? Unknown", "unknown", "Safety unknown"],
    ["Not toxic to cats and poisonous to dogs", "toxic", "Toxic to pets"],
    ["Toxic to cats and dogs — calcium oxalate crystals", "toxic", "Toxic to pets"],
    ["May be toxic to cats if ingested", "toxic", "Toxic to pets"],
    ["Can cause mild irritation to pets", "toxic", "Toxic to pets"],
    ["Safe for cats and dogs", "safe", "Pet-safe"],
    ["Non-toxic, pet-safe", "safe", "Pet-safe"],
    ["Not poisonous to dogs", "safe", "Pet-safe"],
    ["Toxic to humans only", "unknown", "Safety unknown"],
    ["Safe for children", "unknown", "Safety unknown"],
    ["May irritate skin", "unknown", "Safety unknown"],
    ["Non-toxic to humans", "unknown", "Safety unknown"],
    ["Not toxic to cats", "safe", "Pet-safe"],
    ["Not known to be toxic to cats", "unknown", "Safety unknown"],
    ["Safe for humans, toxic to cats", "toxic", "Toxic to pets"],
    ["Non-toxic to cats, but toxic to dogs", "toxic", "Toxic to pets"],
    ["Toxic to cats; non-toxic to humans", "toxic", "Toxic to pets"],
    ["Toxic to cats; toxicity details unknown", "toxic", "Toxic to pets"],
    ["Not considered safe for pets", "toxic", "Toxic to pets"],
    ["Not generally pet friendly", "toxic", "Toxic to pets"],
    ["No evidence that it is safe for cats", "unknown", "Safety unknown"],
    ["Not proven safe for dogs", "unknown", "Safety unknown"],
    ["Safe for humans and children, pet safety unclear", "unknown", "Safety unknown"],
    ["Safety for pets has not been established", "unknown", "Safety unknown"],
    ["Safe for cats only, dogs not assessed", "unknown", "Safety unknown"],
    ["Non-toxic to cats but can cause vomiting in dogs", "toxic", "Toxic to pets"],
    ["Non-toxic for humans, pet safety not established", "unknown", "Safety unknown"],
    ["Safe for pets except cats", "unknown", "Safety unknown"],
    ["Cannot confirm it is pet-safe", "unknown", "Safety unknown"],
    ["Might not be safe for pets", "unknown", "Safety unknown"],
    ["This isn't safe for pets", "toxic", "Toxic to pets"],
    ["Isn’t pet friendly", "toxic", "Toxic to pets"],
    ["Never safe for pets", "toxic", "Toxic to pets"],
    ["Some sources say pet-friendly, others disagree", "unknown", "Safety unknown"],
    ["Pet safe unless ingested", "unknown", "Safety unknown"],
    ["Safe for dogs if kept out of reach", "unknown", "Safety unknown"],
    ["Toxic to people and safe for dogs", "unknown", "Safety unknown"],
    ["Safe for pets and poisonous to humans", "unknown", "Safety unknown"],
    ["Safe for humans and harmful to dogs", "toxic", "Toxic to pets"],
    ["Toxic to cats and safe for people", "toxic", "Toxic to pets"],
    ["Toxic to humans and cats", "toxic", "Toxic to pets"],
    ["Pet-safe is a myth", "unknown", "Safety unknown"],
    ["Unknown", "unknown", "Safety unknown"],
    ["Not enough information", "unknown", "Safety unknown"],
    ["—", "unknown", "Safety unknown"],
  ] as const)("classifies %j as %s", (text, level, label) => {
    expect(plantSafety(text)).toEqual({ level, label });
  });

  it.each([undefined, null, "", "   "])("treats absent input %j as unknown", (text) => {
    expect(plantSafety(text)).toEqual({
      level: "unknown",
      label: "Safety unknown",
    });
  });
});
