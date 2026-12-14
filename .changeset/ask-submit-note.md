---
"@rmrdeveloper/sideroom-pi": minor
---

Every `sideroom_ask` batch now ends on a submit step, and the user can leave a
note there. Choosing an option no longer sends the batch by itself, including a
batch with a single question: the submit step shows the answers plus **Send
answers** and **Add a note**, and the note editor accepts several lines.

The note travels with the answers in the tool text, the result rendering and the
`details` payload, and `ASK_PROMPT_GUIDELINES` tells the model to read it as part
of the answer even when it narrows a chosen option. It is never an answer of its
own: it fills no unanswered question and cannot be requested or suppressed
through the tool schema.
