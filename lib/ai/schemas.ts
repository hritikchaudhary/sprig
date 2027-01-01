import { z } from "zod";

export const PlantIdentificationSchema = z.object({
  candidates: z
    .array(
      z.object({
        canonical_name: z.string().describe("Scientific binomial, e.g. Monstera deliciosa"),
        common_name: z.string().describe("Most popular common English name"),
        confidence: z.number().min(0).max(1).describe("0-1 confidence"),
        rationale: z.string().describe("One short sentence on why this is plausible"),
      }),
    )
    .max(3),
  notes: z.string().nullable().default(null).describe("Optional caveats — angle, lighting, similar species"),
});
export type PlantIdentification = z.infer<typeof PlantIdentificationSchema>;

export const CareProfileSchema = z.object({
  canonical_name: z.string(),
  common_name: z.string(),
  family: z.string(),
  water_freq_days: z.number().int().min(1).max(60),
  fertilize_freq_days: z.number().int().min(7).max(180),
  repot_freq_days: z.number().int().min(180).max(1825),
  prune_freq_days: z.number().int().min(14).max(365),
  mist_freq_days: z.number().int().min(1).max(30).nullable(),
  rotate_freq_days: z.number().int().min(7).max(180).nullable(),
  light_requirement: z.enum([
    "low",
    "medium",
    "bright_indirect",
    "direct",
  ]),
  soil_preference: z.string(),
  toxicity: z.string(),
  common_issues: z.array(
    z.object({
      issue: z.string(),
      cause: z.string(),
      fix: z.string(),
    }),
  ),
});
export type CareProfile = z.infer<typeof CareProfileSchema>;

export const DiagnosisSchema = z.object({
  urgency: z.enum(["low", "medium", "high"]),
  summary: z.string(),
  issues: z.array(
    z.object({
      name: z.string(),
      evidence: z.string(),
      confidence: z.number().min(0).max(1),
    }),
  ),
  actions: z.array(
    z.object({
      step: z.string(),
      when: z.string().describe("e.g. today, in 3 days, next watering"),
    }),
  ),
});
export type Diagnosis = z.infer<typeof DiagnosisSchema>;

export const LightEstimationSchema = z.object({
  level: z.enum(["low", "medium", "bright_indirect", "direct"]),
  rationale: z.string(),
  suggested_plants: z.array(z.string()).min(0).max(5),
});
export type LightEstimation = z.infer<typeof LightEstimationSchema>;

export const CareGuideSchema = z.object({
  title: z.string(),
  summary: z.string(),
  steps: z
    .array(
      z.object({
        step: z.string().describe("Short imperative step title"),
        detail: z.string().describe("One or two sentences of how-to detail"),
      }),
    )
    .min(1),
  tips: z.array(z.string()).describe("0-4 short extra tips"),
});
export type CareGuide = z.infer<typeof CareGuideSchema>;

export const RecommendationSchema = z.object({
  recommendations: z
    .array(
      z.object({
        common_name: z.string(),
        canonical_name: z.string().describe("Latin binomial"),
        why: z.string().describe("One short sentence on why it fits"),
      }),
    )
    .max(6),
});
export type Recommendation = z.infer<typeof RecommendationSchema>;

export const NicknameSuggestionsSchema = z.object({
  names: z
    .array(
      z.object({
        name: z.string().describe("Short, friendly nickname (1-2 words)"),
        rationale: z.string().describe("One short reason"),
      }),
    )
    .min(2)
    .max(5),
});
export type NicknameSuggestions = z.infer<typeof NicknameSuggestionsSchema>;

export const ScheduleOptimizationSchema = z.object({
  rationale: z.string(),
  adjustments: z.array(
    z.object({
      task_type: z.enum([
        "water",
        "fertilize",
        "repot",
        "prune",
        "mist",
        "rotate",
        "dust",
      ]),
      new_interval_days: z.number().int().min(1).max(1825),
      reason: z.string(),
    }),
  ),
});
export type ScheduleOptimization = z.infer<typeof ScheduleOptimizationSchema>;
