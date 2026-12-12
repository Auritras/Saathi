# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Primary (inferred, not confirmed): college students in tier-2/3 towns across India, starting with Odisha, who have built real projects but struggle to present them in English resumes and interviews. Secondary: HackOdisha 6.0 judges watching a laptop demo.

## Product Purpose
Saathi turns a spoken self-introduction into an evidence-backed career profile, then helps the student act on it: job-fit scoring, an adaptive mock interview, complementary teammates, and exports to the platforms recruiters use. Success: a student with no polished resume leaves with a profile, a tailored resume and interview practice.

## Positioning
Voice-first and Indic-first: the student talks in Hindi, English, Hinglish or another Indian language instead of filling forms. Every skill carries the evidence it came from, and the ATS score is deterministic rather than LLM guesswork.

## Capabilities and Constraints
- Six-step flow: Speak → Profile → Job fit → Interview → Team up → Share.
- Zero-dependency Node server; vanilla JS front end; strict CSP (no inline scripts/styles, no external hosts).
- Works offline (rule-based) when no API keys are set; Gnani, Featherless and Prune are called when keys exist.
- Odia is not supported by Gnani speech yet.

## Brand Commitments
- Name: Saathi. Tagline: "Speak your story. Get hired for it."
- Visual reference supplied by the user: https://pathwise-mauve-mu.vercel.app (ink-outlined cards with hard offset shadows, dotted coloured ground, dark ink action panel, pill buttons, route-style step list, highlighter on headlines). Use its grammar, not its identity.
- Sponsor integrations must stay visible in the UI for judges.

## Evidence on Hand
No real users, testimonials or metrics yet. Sample student and sample job description in the app are synthetic. Do not invent usage numbers.

## Product Principles
- Speaking comes first; typing is the fallback.
- Never invent experience: every claim on the profile traces to something the student said or built.
- Meet the student at their level; encouragement over judgement.
- Personal data stays on the device and is redacted before any AI call.
