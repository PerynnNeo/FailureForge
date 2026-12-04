# YouTube upload

## Title

FailureForge | Why a 7.74 mm camera shift made this robot time out

## Description

```text
A simulated robot puts a bowl on a plate in 89 steps. Start it in exactly the same place, move only its main camera by 7.74 mm, and it uses all 280 steps without finishing. How would you find that sensitivity before reinstalling a real camera?

In this Kiroween 2026 demo, follow a FailureForge campaign from the first passing run to a simpler failing case. Compare actual main and wrist camera recordings, check ten previously unseen starting states, and see what another engineer gets in an exported case. The shift caused one new timeout on those ten starts, helped two succeed, and left seven successful in both conditions.

FailureForge joins a pretrained SmolVLA robot controller, LIBERO/MuJoCo simulation and an engineering workbench. It also supports mechanical and thermal models. Kiro Web built and tested the synchronized comparison for project campaigns in merged PR #1.

00:00 How precisely must a robot camera go back?
00:16 Open the benchmark and check the reference run
00:34 Vary camera placement and lighting
00:53 Isolate the camera shift
01:11 Compare the main and wrist recordings
01:32 Try ten unseen starting states
01:50 Export the case and reproduce the timeout
02:05 The Frankenstein combination and Kiro’s contribution

Source and testing instructions
https://github.com/PerynnNeo/FailureForge

Recorded experiment and held-out results
https://github.com/PerynnNeo/FailureForge/blob/main/docs/execution-host-results.md

Kiro’s merged comparison feature
https://github.com/PerynnNeo/FailureForge/pull/1

Benchmark and controller
https://lifelong-robot-learning.github.io/LIBERO/
https://huggingface.co/lerobot/smolvla_libero

Recorded in the FailureForge workbench and its LIBERO/robosuite MuJoCo simulator. The bowl, plate and ramekin use Google Scanned Objects (Google Research, CC BY 4.0). The cookies-box prop uses HOPE (© 2021 NVIDIA Corporation, CC BY-NC-SA 4.0). The video shows the assets as rendered in the recorded experiment.
https://research.google/blog/scanned-objects-by-google-research-a-dataset-of-3d-scanned-common-household-items/
https://creativecommons.org/licenses/by/4.0/
https://github.com/swtyree/hope-dataset#license
https://creativecommons.org/licenses/by-nc-sa/4.0/

English narration uses the Lara voice and Eleven Multilingual v2 from ElevenLabs. No music.
https://elevenlabs.io/
```

## Upload assets

Use **youtube-thumbnail.jpg** for the custom thumbnail. Under **Subtitles**, select English and upload **captions.en.srt** with timing.
