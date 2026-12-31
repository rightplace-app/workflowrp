# A workflow that asks, waits and goes on

Status, 2026-12-30: the program (section 3) is built and tested in `robinpath-project` (host 0.2.0, `PROTOCOL.md`
section 15). `approve` (section 4) is built in the page and tested with that program and a real database, closed and
opened again. Not seen in the app. The program comes as RightPlace's sidecar `rightplace.robinpath` since 2026-12-31. Of section 5 the connected agents are built, section 6 is not.

The tests with the real program run when `ROBINPATH_HOST` names one (`page/lib/run/approve.test.ts`).

## 1. What the owner decided (2026-12-30)

1. `ask` is a question to a **model**, not to a person.
2. `approve` is a **person** (human in the loop). The page has its own Approvals list where the person
   approves or refuses while a run waits, as the Decisions of a Task board. It also stands in RightPlace's
   Notifications.
3. A run that waits is kept when the app is closed, and goes on after it is opened again.
4. An agent step calls an agent of the Agents Applet, with the rights that agent already has. Before
   it sends or deletes something, a person is asked.

5. `ask` is a **prompt**: what is said, who answers, the form it comes back in (text, a list, JSON, number, yes or no; a list is `as json like ["a text"]`) and the
   name it is saved under. No choices, no default, no steps inside (the owner, 2026-12-30; mockup in `docs/mockups/ask-prompt/`).
   Who answers: an agent that is connected to RightPlace; a provider or an agent of the Agents Applet is phase 2.
6. 0.1.4 is released after it was looked at in the app. (The same.)

## 2. What was found

| Fact | Where |
|---|---|
| The program reads no file and opens no connection. Everything that reaches outside a script is a `call` frame, and the page answers it | `PROTOCOL.md`, sections 1 and 8 |
| So a run started again with the same script and the same answers takes the same way, except for the clock and random numbers | tried with the shipped program: `random.int` and `time.timestamp` differ |
| The texts of `ask` and `approve` come as written: `approve "Send to $name?"` arrives with `$name` in it. The person would not see what they approve | tried with the shipped program |
| `approve` answers false when refused; its steps are left out and the script goes on | tried |
| A run ends after 60 seconds, and waiting for an answer counts | `TIMEOUT_MS`, `runs.rs` |
| Notifications have `put`, `resolve`, `list` for Applets (scope `notifications:send`). **No Core UI and no Core work is needed** | SDK `API.md`, `sdk.notifications` |
| Local models have `models.chat` (scope `models:run`) | SDK `API.md`, `ctx.sdk.models` |
| Agents of the Agents Applet run only through Agent Chat's page | `agent-chat/applet.json` |

## 3. The program: a run that can be continued

**One way, not two.** When a run needs an answer that takes time (`approve`, `ask`, `think`, later an agent),
the page keeps what happened so far, ends the run in the program, and waits without it. When the answer is there,
the script is started again with all answers so far. It takes the same way in milliseconds, says nothing on the way,
and goes on at the point where it waited. Whether the app was closed in between makes no difference, so the way
after a restart is the way that is used every time. Waiting costs no time limit and no place among the 64 runs.

`mark` also covers the script, the seed and the variables, so an answer kept from another script fits no call.
The texts of `ask` and `approve` run nothing: `$( )` stays text.

Additions to `rp-script-host:1`. Without them everything is as before.

| Frame | Member | Meaning |
|---|---|---|
| `run` | `seed`: string of 16 hex digits | random numbers come from it, so they are the same again. The run also tells its clock (below) |
| `run` | `past`: whole number | this many earlier calls were sent before with `past` frames. Needs `seed` |
| `past` | `run`, `calls`: `[{ mark, clock, ok or err }]` | the next earlier calls of a run that is about to start. Several frames, because a line of the page may have 60,000 bytes |
| `call` | `mark`: string | names the command and its arguments. Only with `seed` |
| `call` | `clock`: list of numbers | what the script read from the clock since the call before. Only with `seed` |

While earlier calls are left: a call must have the same mark as the next one, and gets its answer
at once; the clock gives the kept readings; `log` lines are not written; `wait` does not wait. A call that differs, or
an end before all are used, ends the run with `past_mismatch`. So a workflow never acts on an answer that was given
to another question.

The time limit reads the real clock, not the script's.

`ask` and `approve` texts put in values as a template does; a `$` that no name follows stays (`$5`). The language they come from never ran either of
them (the PHP parser fails on both), so no script depends on the old text. `think` stays as written:
that one ran.

## 4. The page and the backend

- **Record** of a waiting run, on this computer: run id, workflow id, script text as it was started, seed, earlier
  calls with their marks and clock readings, the open call, log lines up to it, times. Editing the workflow meanwhile changes nothing for it.
- **Where:** the Resource's own database, a table that is not synchronized. An approval belongs to the computer
  the run was started on. New scopes: `resourceDb:read`, `resourceDb:write`, `notifications:send`; with `ask` also `models:run`.
- **States:** `waiting` → `answered` → gone when the run ended or waits again. The answer is written before the run is
  continued. One window takes it (a conditional update), so two windows never continue one run twice.
- **Approvals** in the sidebar with the number that waits. A row: workflow, question, detail, since when;
  Approve, Refuse, Stop the run. The same card stands in the run panel of that workflow.
- **Notification:** `key` = `approve:<run>:<call>`, `at` = when it was asked, `kind: "action"`, link to
  the approval. Resolved when answered, stopped, or when the workflow is deleted. Registered again whenever the page opens.
- **Nothing answers but the person:** no method and no tool answers an approval for an agent.
- **After the app was closed** in the middle of a question to a model: the question is asked again. In
  the middle of an agent's work: the agent may have acted already, so the person is asked whether to call it again.

## 5. `ask` and `think`

`ask "prompt" from "name" as text|json|number|boolean like {…} into $x`, one statement in any order behind the prompt. Values
such as `$mail` are put into the prompt. The backend reads the answer in the form that was asked for when the agent gives it
(`read_answer` in `backend/src/agents.rs`): another one is refused with what is wrong, so the workflow only ever gets a right
one. With `like`, every name of the example has to be there with the same kind of value, or `null`.

**First: agents that are connected to RightPlace** (owner's side, 2026-12-30; mockup in `docs/mockups/ask-agents/`). A provider
or an agent of the Agents Applet is phase 2. The script names the agent; which one that is, is kept beside it, so that
another one can take the name. Who answers is managed in the editor and in the Resource, with the same component.

| Part | How | Needs |
|---|---|---|
| Connect by a pasted line | an rpid of this Resource; the agent reads it and registers with a method of ours | this Applet |
| Ask | `agentConnections.post`, which only reaches an agent that works on this Resource; it answers with a method of ours | this Applet |
| Choose one that is connected already | `ctx.sdk.agentConnections.choose`: RightPlace draws the list, gives the chosen agent to the Resource and tells the page only that one; `takeAgent` lets it in | this Applet, Core and Core UI |

All three are built; the last one needs a RightPlace with that list (written 2026-12-31, Core not compiled, not seen in the app), and
without it the window shows only the line to paste. **In the app** an agent offered itself and the owner let it in; the button "Test"
sent it a question, a wrong answer was refused and the right one came back. A run with `ask` was not tried there. A run waits for its answer as long as it takes. Whom a name means is only known on this computer, so a workflow that is
copied elsewhere waits until somebody has that name there.

## 6. Agent step

A step of its own, after `ask` and `approve` work. It needs a way to run an agent of the Agents Applet
without Agent Chat's page. Not designed yet.

## 7. Order and proof

| Part | Proof |
|---|---|
| Program | its own tests; then a real script with `approve`, ended and continued in a **new** process: same random numbers and times, no log line twice |
| Record, Approvals, Notifications | in the app: ask, quit RightPlace, open it, approve from the notification, the run goes on |
| `ask` | in the app with a real model |

The program is RightPlace's sidecar `rightplace.robinpath`. A changed program is a new version on RightPlace's list, and
the person updates it in Settings, Sidecars. A Workflow that needs it raises `minVersion` in `applet.json`.
