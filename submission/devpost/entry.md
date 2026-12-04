# FailureForge

## Devpost fields

**Project name**  
FailureForge

**Elevator pitch**  
Find the operating change that makes a prototype miss its target. Replay the same starting state twice, inspect the failure, and decide what to test on hardware.

**Main category**  
Frankenstein

**Built with**  
Kiro Web, Python, FastAPI, SQLite, NumPy, SciPy, React, TypeScript, MuJoCo, LIBERO, Hugging Face LeRobot, SmolVLA, PyTorch, Ollama

**Source code**  
[FailureForge on GitHub](https://github.com/PerynnNeo/FailureForge)

## Project story

### Inspiration

Suppose a robot places a bowl on a plate at one workbench. A technician remounts the camera at the next station. The arm, controller and task are the same. How much can the view change before the robot misses? And if a single run fails, how do you tell whether you found a repeatable problem?

FailureForge helps engineers ask that question before they commit to a physical test. The engineer supplies a prototype description, a model and a measurable task. A campaign varies supported operating conditions. The workbench keeps the reference, changed inputs, outcomes and camera views together.

### What it does

Our robotics benchmark runs a pretrained SmolVLA policy on a simulated Panda arm in LIBERO. The task is to put the black bowl from the center of the table onto the plate. We found a timeout while varying camera position and lighting. After twelve attempts to simplify the case, restoring the original lighting and shifting only the main camera by **7.74 mm** still reproduced it. The installation change alters the image the policy uses to choose its actions.

On the same starting state, the reference placed the bowl in **89 steps**. With the shifted camera, the simulator’s placement check was still unmet at the **280-step limit**. An independent process loaded the exported case and reproduced both outcomes with networking disabled. On ten additional starting states, the shift caused one new timeout, helped two states succeed, and left seven successful in both conditions. That makes this an installation sensitivity worth testing on a rig. The experiment establishes no universal camera tolerance. [Recorded runs and held-out results](https://github.com/PerynnNeo/FailureForge/blob/main/docs/execution-host-results.md) · [Machine-readable evidence](https://github.com/PerynnNeo/FailureForge/blob/main/output/verification/rtx5090-pilot.json)

### How we built it

Our Frankenstein combination brings together a vision-language-action policy that drives an arm, a physics simulator that tests the outcome, and a workbench that can reproduce a failure. The policy runs on an RTX 5090. The search reuses the same starting states across candidate scenes. The exported case identifies the task, policy revision, scene settings and recordings. Separately, a local language model can propose operating scenarios for engineers to review. Each model declares which changes the solver can execute.

The workbench also handles external forces and temperatures. On a packaging lift, delaying the same press force by half a second took the tray outside its 10 mm hold tolerance. On a rod, changing the surrounding fluid temperature moved the simulated peak from 310 K to 320 K. When we supplied only a fan speed, the app asked for the relationship between RPM and cooling and saved the unanswered question. [Lift comparison](https://github.com/PerynnNeo/FailureForge/blob/main/output/verification/lift-hold-replay.json) · [Thermal example](https://github.com/PerynnNeo/FailureForge/tree/main/examples/enclosure-temperature)

### Challenges and what we learned

The two robot runs have different lengths, and a camera change can help on some starting states. We needed visible end conditions, matched reference runs, and untouched states before making a claim about the effect. A numerical prediction also needs an independent check. We froze a nominal cantilever stiffness prediction before entering a published NIST result. Our prediction was **4.45% high**, outside the reported standard-uncertainty interval. The record preserves both the discrepancy and the assumptions behind the model. [Frozen prediction and physical measurement](https://github.com/PerynnNeo/FailureForge/tree/main/examples/nist-reference-cantilever) · [NIST study, Table 1](https://doi.org/10.6028/NIST.SP.260-227-upd1)

### What's next

We want to take a partner’s prototype from its original files to a prospective bench trial. We would freeze a prediction, measure the actual installation conditions and compare the observed threshold with the simulated one. The current robot-policy benchmark covers one policy and one task. Extending that workflow to a new device requires a model with the right physics, units and success rule.

## How we used Kiro

We asked Kiro Web to build **Compare with reference** for project campaigns. An engineer needed to select two conditions, see which inputs differed, read the measured outcome against the limit, and play the two recordings on a shared timeline. Kiro opened PR #1 with the comparison panel and tests for switching runs and synchronizing recordings of different lengths. [Kiro’s implementation](https://github.com/PerynnNeo/FailureForge/commit/aa7717d70bd845efeba324a649f87d1c6edbd553)

Review found that the panel could omit a nested robot acceptance check. Kiro fixed how the screen displayed it and added a regression test. We then checked threshold interpretation against saved results and corrected playback when one camera failed. The commit history distinguishes Kiro’s implementation from those follow-up changes. [Kiro’s review fixes](https://github.com/PerynnNeo/FailureForge/commit/905ea8dcff9fc632acc2cf6ace4bf4f7a1b40214) · [Merged PR #1](https://github.com/PerynnNeo/FailureForge/pull/1)

We used Kiro again to review hardware comparisons and coverage reporting. Its suggestions included a six-cell campaign with two blocked cases. We added regression tests and kept an on-demand evidence-review procedure in the root steering directory. Codex helped prepare the original project specification. [Project steering](https://github.com/PerynnNeo/FailureForge/blob/main/.kiro/steering/project.md) · [Evidence-review procedure](https://github.com/PerynnNeo/FailureForge/blob/main/.kiro/steering/review-prototype-evidence.md)

## Media credits for the Devpost story

We recorded the simulator and workbench. The bowl, plate and ramekin come from Google Scanned Objects (Google Research, CC BY 4.0). The cookies-box prop comes from HOPE (© 2021 NVIDIA Corporation, CC BY-NC-SA 4.0). The film shows those assets rendered in LIBERO. The English narration uses the Lara voice and Eleven Multilingual v2 from ElevenLabs. [Google Scanned Objects](https://research.google/blog/scanned-objects-by-google-research-a-dataset-of-3d-scanned-common-household-items/) · [HOPE](https://github.com/swtyree/hope-dataset#license) · [ElevenLabs](https://elevenlabs.io/)

## Optional gallery captions

**Bowl placement**  
The workbench shows the main and wrist views 2.85 seconds into the camera-shift run. This run used all 280 control steps. The reference finished in 89.

**Packaging lift**  
Delaying the press by 500 ms pushed the simulated lift outside its 10 mm hold tolerance. The first above-limit sample was at 1.13 s.

**Thermal rod**  
Both replays use the same temperature scale. The rod reached 315 K at 50 mm and exceeded the limit at the next saved station, 53.125 mm.
