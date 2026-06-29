# UX Writing

> Source: [Impeccable](https://impeccable.style/) by Paul Bakaus (Apache 2.0)

## Button Labels

Use outcome-focused language. Never "OK", "Submit", or "Yes/No" — these lack specificity. Pair verbs with objects: "Save changes", "Create account", "Delete project".

## Error Messages

Structure: what happened → why → how to fix it. Never blame the user. "Please enter a date in DD/MM/YYYY format" not "Invalid date entered."

## Empty States

Treat as engagement opportunities:
1. Acknowledge the situation
2. Explain the value of filling this space
3. Provide a clear action

## Voice & Tone

Maintain consistent brand personality across all moments, but adjust tone by context. Never use humour for errors — users are already frustrated.

## Accessibility

- Link text must make sense standalone (not "click here")
- Alt text describes information content, not image mechanics
- Icon buttons need `aria-label`

## Translation Planning

- German text expands ~30%, French ~20%
- Keep numbers and text separate
- Use full sentences as single translation strings

## Consistency

Pick "Delete" OR "Remove" — not both. Document terminology in a glossary. Inconsistent naming creates cognitive load.

## Anti-Patterns

- Redundant text ("Are you sure you want to...?")
- Vague messaging ("Something went wrong")
- Jargon without context
- Blame-oriented language
