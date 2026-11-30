# Archive Paseo workspaces after permanent Topic deletion

Archiving a Topic in Home preserves its Thread and keeps its Paseo workspaces available so the Topic can be restored and work already in progress can finish. Once that work finishes and the user confirms permanent deletion, Home deletes the Topic and schedules archival for the Paseo workspaces it created exclusively for the Topic, including dedicated run workspaces. Paseo also archives the agents and terminals in a workspace and can remove an owned worktree, so Home preserves workspaces with surviving references or uncertain ownership.

Home saves the pending archival work in the same transaction as the deletion so cleanup can resume after a restart. It retries failed attempts in the background and shows pending cleanup so a Paseo outage does not prevent deletion in Home.
