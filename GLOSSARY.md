# Slovak Coffee Map

A daily catalogue of the coffees sold by Slovak roasters, built from what each roaster's own website states.

## Language

**Extraction**:
Reading a coffee's facts from a roaster's page using only extraction rules. AI is never part of it.
_Avoid_: AI extraction, parsing

**Extraction rule**:
A fixed, repeatable instruction for finding one fact on a page. The same page always gives the same result.
_Avoid_: Prompt, heuristic

**Rule improvement**:
The offline work of studying pages that were not properly extracted and writing better extraction rules for them. A person does it, with AI's help.
_Avoid_: AI fallback, re-extraction

**Incomplete coffee**:
A real coffee for which extraction could not find every required fact. It is flagged for rule improvement and not published; the missing fact is never guessed.
_Avoid_: Failed product, broken product
