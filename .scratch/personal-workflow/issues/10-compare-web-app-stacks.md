# Compare web app stacks

Type: research
Status: resolved

## Question

Compare a small set of web stacks for the installable Home app. Evaluate a single Node.js deployment with the Paseo TypeScript SDK, host-local SQLite, a private HTTPS origin, and a move from Windows to a future Linux guest on Proxmox. Compare both implementation and operational trade-offs.

## Answer

The [framework comparison](../web-stack-research.md) recommends React and Vite with Fastify for explicit control of the Paseo session lifecycle. React Router and SvelteKit integrate forms and routing and remain viable. The stack ticket holds the final choice.
