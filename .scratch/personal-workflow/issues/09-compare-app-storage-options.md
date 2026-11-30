# Compare app storage options

Type: research
Status: resolved

## Question

For the single-user Home experiment, compare SQLite, Markdown or structured files, and PostgreSQL for storing Captures, Threads, tasks, and Paseo reports. Cover human and agent access, safe writes, backup, and operational cost. Keep the comparison short and cite primary sources.

## Answer

The [storage comparison](../storage-research.md) recommends host-local SQLite for transactional updates and a small operational footprint. Markdown or structured files favor direct editing. PostgreSQL fits independent database clients or heavier write concurrency. The stack ticket holds the final choice.
