# Prototype the Pixel Capture, Home, and Thread flows

Type: prototype
Status: resolved
Blocked by: 03, 05, 07

## Question

What should the first Pixel experience show after saving a Capture, on returning to Home, and on reopening a Topic's Thread?

Create a rough, clickable mobile prototype with sample data from this Home effort. Walk through it with the user and settle these choices:

- After saving a fragment, does the confirmation lead to another blank Capture or to the saved entry with a way to leave?
- Where should the Active shortcut and the browsing entry sit on Home so they are easy to find alongside AI results awaiting review and unfinished tasks?
- What should a Thread show first after a week away, and can the user easily find the original Capture, a final AI report, and the linked Initiative and its implementation work?

Try saving a stray thought and finding both the original exploration and the implementation work. Link the prototype and record the choices after the walkthrough. Use sample data and simulated saves and reports so the session can focus on navigation and feedback.

Use [Define what the home should show on return](03-define-the-home-view.md), [Choose the phone capture setup](05-choose-the-phone-capture-setup.md), and [Choose how Wayfinder fits the experiment](07-choose-how-wayfinder-fits-the-experiment.md) as the starting points.

## Comments

- [Open the clickable Pixel workflow prototype](../pixel-workflow-prototype.html). It compares both save paths, two Home shortcut placements, and two Thread opening orders. The walkthrough is ready for user feedback.

### First walkthrough feedback

- After saving on the Pixel, show a confirmation and open the saved Capture with its original wording. Offer a way to return Home or start another Capture.
- Put AI results awaiting review first on Home and give the queue a subtle accent. Follow with the Active Topic and its own unfinished tasks nested underneath. Group the remaining unfinished tasks by their parent Topic. Give Browse a separate entry after those groups.
- Open the Topic Thread with a persistent resume summary and links to results awaiting review. Below it, show a vertical timeline ordered oldest to newest. A result awaiting review also appears at its completion point in the timeline. Marking it reviewed removes the review link from the summary and Home queue, keeps the summary text, and leaves a reviewed indicator on the timeline entry.
- Visually distinguish Topic headers from tasks and differentiate timeline entries with shapes and labels. Use forward and back arrows to distinguish navigation to a linked Initiative from navigation to its source Capture. The walkthrough confirmed the route to the map and implementation work. The prototype now includes a readable copy of the map for local use.

[Revised clickable Pixel workflow prototype](../pixel-workflow-prototype.html)

### Second walkthrough feedback

- The design is still under review. Use plain related links inside the timeline. Use a shared Topic layout for Captures and Initiatives, show comparable previews in Browse, and prototype reflection and AI actions.

### Third walkthrough feedback

- The shared Topic layout feels right. Use the approved Spec alongside the source Capture at Initiative creation. Try Topic renaming and the Start an Initiative flow. Compare Sections, Agenda, and Focus on Home before settling its layout.
- The integration questions are tracked in [Research Paseo completion and Wayfinder map discovery](12-research-paseo-completion-and-wayfinder-map-discovery.md).


### Fourth walkthrough feedback

- Keep Focus on Home and use the Active Topic title to open it. Compare Browse as a text link, a top action, or bottom navigation.
- Disable starting an Initiative from a Capture that already has one. The current prototype still asks for an approved Spec reference. Revisit that requirement in [Decide when an Initiative needs a Spec](13-decide-when-an-initiative-needs-a-spec.md).


### Library and empty review queue

- The user chose Library for Home. It offers separate entries for Captures and Initiatives. The prototype now hides the review section when there are no reports awaiting review, for the user to try.


- The user confirmed hiding the empty review section. Marking a report reviewed now returns to the view that opened it, either Home or the Topic.

## Answer

- After saving a Capture, confirm the save and open the saved Topic with its original wording. Naming remains optional on save. Allow Topics to be renamed later.
- Use Focus on Home. Show the review queue first when it has items. Follow with the Active Topic, whose title opens it, and its next task. Put other unfinished work in an expandable section. Use Library as the entry point for browsing Captures and Initiatives.
- Use the same Topic layout for Captures and Initiatives, with a resume summary above an oldest-to-newest timeline. Show links at the events they belong to. Browse previews show the original thought for Captures and the summary for Initiatives.
- Show pending reports in the Topic summary and at their completion point in the timeline. Marking a report reviewed returns to the originating Home or Topic view, clears the report from the review queue, and keeps the summary and the reviewed timeline entry. Hide the Home review section when its queue is empty.
- Offer reflection and AI actions from Topics. A Capture can start one Initiative. Disable **Start an Initiative** once the Capture has one. The Initiative creation event links to its source Capture and its Spec when available. A Spec is optional at creation, as settled in [Decide when an Initiative needs a Spec](13-decide-when-an-initiative-needs-a-spec.md).
- The prototype simulates AI sessions. Report delivery and map discovery remain with [Research Paseo completion and Wayfinder map discovery](12-research-paseo-completion-and-wayfinder-map-discovery.md).

[Approved clickable Pixel workflow prototype](../pixel-workflow-prototype.html)
