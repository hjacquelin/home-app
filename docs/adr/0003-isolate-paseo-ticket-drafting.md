# Isolate Paseo ticket drafting

Run Initiative ticket drafts on a separate Paseo host with a read-only copy of the approved Spec. The regular Paseo host already has tools that can write to the Initiative tracker, and a read-only Codex session only constrains the provider process. The separate host keeps the real tracker and its write credentials beyond the draft agent’s reach, including during follow-ups and session resume.

The user reviews, revises, and approves the exact proposal in Paseo. Home verifies that approval and publishes the approved ticket files to the real tracker. Ordinary AI tasks and Wayfinder continue to use the regular Paseo host. Home keeps ticket drafting unavailable when an isolated host is missing or cannot be verified.

The current Windows deployment runs the draft daemon in a Docker container under WSL 2. That setup requires a second daemon and a read-only checkout with the approved Spec and tracker instructions. Other deployments can use a different host setup if it enforces the same filesystem and tool restrictions. [Draft-host configuration](../../README.md#draft-initiative-tickets)
