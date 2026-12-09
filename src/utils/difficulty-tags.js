/**
 * The organiser's difficulty table columns, used as bank board tags (the
 * team-manager classifies imported/generated boards into them:
 * lib/difficultyProfiles.js -- keep the two lists equal).
 */
export const BANK_TAGS = [
	"easy (V1 - V2)",
	"medium (V1 - V2)",
	"hard (V1 - V2)",
	"very_hard (V1 - V2)",
	"medium (V3)",
	"hard (V3)",
];

/** The generator's own tiers (map_gen / POST /bank/generate). */
export const GENERATOR_TIERS = ["easy", "medium", "hard", "very_hard"];

const COLORS = { easy: "success", medium: "info", hard: "warning", very_hard: "error" };

/** Chip colour from the tag's level ("hard (V3)" -> hard). */
export const tagColor = (tag) => COLORS[String(tag || "").split(" ")[0]] || "default";

/** A generator tier is translated; a table tag is shown as written. */
export const difficultyLabel = (tr, tag) =>
	GENERATOR_TIERS.includes(tag) ? tr({ id: `questions.difficulty.${tag}` }) : String(tag);
