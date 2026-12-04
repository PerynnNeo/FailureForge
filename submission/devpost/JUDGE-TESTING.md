# Run FailureForge

The judge build opens the FailureForge workbench in a desktop browser. It includes the bowl campaign from the film, the original camera recordings and traces from all 72 episodes, and three additional prototype examples. Use a computer with Python 3.11, 3.12 or 3.13. The first launch uses the internet to install five pinned Python packages and their dependencies from PyPI. After installation, all four examples and the included evidence are available locally. Playback needs only a CPU.

1. Extract the entire **FailureForge-judge-build.zip** into a writable folder. Open a terminal inside **FailureForge-judge**, beside **START.py**.
2. On Windows run `py -3.12 START.py`, substituting your installed Python version, or run `python START.py`. On macOS or Linux run `python3 START.py`. On Debian or Ubuntu you may also need the matching `python3-venv` package.
3. The launcher prints a local address and opens the judge guide in your browser. Keep the terminal open.

## Watch the bowl case

1. Choose **Open the bowl case**. In **Evidence → Matched execution comparison**, the initial selection is state 0, final verification. The robot has the same seed, starting arrangement and lighting in both runs. The main camera shifts +0.774 cm in the changed scene.
2. Choose **Play both recordings**, or drag the shared time slider. **Main** shows the table. **Wrist** switches both recordings to the gripper camera. The reference succeeds at step 89 (4.45 s). The changed run reaches its 280-step limit (14.00 s). These times come from recorded control steps at 20 Hz. The shorter video holds its final frame when scrubbing beyond its duration.
3. Open **Reduction** for the tested offsets and light levels. Open **Confirmation** for the ten held-out starts. Seven succeed under both settings, one changes from success to timeout, and two change from timeout to success. Reopen **Evidence** and use the paired-state selector to watch individual held-out or rerun recordings.
4. **Back to campaign**, or **Inspect the bowl campaign** on the guide, opens the eight-proposal campaign. Choose **Witness 1** to return to the case. **Provenance** identifies the selected case, and **Export evidence** produces a portable archive of the current saved case.
5. **Read the replay evidence** on the guide opens the original archive, the four selected video hashes and the RTX 5090 pilot receipt. The receipt documents a separate fresh inference run from the original archive with networking isolated. The two new state-0 episodes reproduced the 89-step success and 280-step timeout. Playing this saved case requires no new inference. Running **Fresh paired rerun** yourself requires the pinned policy, scene assets and a qualified Linux/CUDA robot worker. [Robot worker setup](https://github.com/PerynnNeo/FailureForge/blob/a8f2406cc21cbbd77dd91b06f80cf28ddc0ed641/docs/robotics-setup.md)

## Try another prototype

- **Open thermal comparison** shows the rod reaching 310 K in the reference and 320 K in the warmer enclosure against a 315 K limit. Play the synchronized cameras or choose **Show event in replay**.
- **Inspect press timing** shows a lift with the same 0.3 kg tray, 2.5 N press and 250 ms press duration in both runs. Delaying the press from 500 to 1000 ms changes the verdict. The late-press run records 10.0371 mm of error at 1.13 s.
- **Check the published physical trial** opens the NIST silicon cantilever example. Expand **Check against a physical trial** to read the 0.029957 N/m prediction and the independent 0.02868 ± 0.00024 N/m measurement.
- To create a new CPU simulation, open **Discover scenarios**, start **New scenario batch**, select the 300 K reference and enter “The enclosure reaches 340 K.” Choose **Run what-if tests**. The new peak is 325 K. Creating new camera videos requires FFmpeg and the optional MuJoCo dependency. The supplied videos are ready to play. Open-ended AI scenario suggestions require a configured local Ollama model.

Press Ctrl+C in the launch terminal to stop the server. Edits persist in `judge-workspace`. Extract a second copy for a separate clean workspace. For an unattended check of the saved campaign, selected videos and two solver comparisons, run the same Python command with `START.py --check`.

## Public source build

The judge build uses the simulation engine from public revision `a8f2406cc21cbbd77dd91b06f80cf28ddc0ed641` and a locally updated web interface. The judge ZIP includes that interface. For the exact camera evidence and prepared workspace, use the judge ZIP. The public source archive provides the application, Kiro files, benchmark receipts and models to exercise the CPU solver. [Download public source](https://github.com/PerynnNeo/FailureForge/archive/a8f2406cc21cbbd77dd91b06f80cf28ddc0ed641.zip) · [Repository and license](https://github.com/PerynnNeo/FailureForge/tree/a8f2406cc21cbbd77dd91b06f80cf28ddc0ed641)

Extract the source ZIP and open a terminal at its `README.md`. Install Python 3.11 or 3.12, Node.js 22 or later, and FFmpeg for new camera renders. On Windows run these commands.

```powershell
py -3.12 -m venv .venv
.venv/Scripts/python.exe -m pip install -e ".[project-robot]"
npm.cmd --prefix apps/web ci
npm.cmd --prefix apps/web run build
.venv/Scripts/python.exe -m failureforge --data-dir judge-data serve --host 127.0.0.1 --port 8000
```

On macOS or Linux use `python3 -m venv .venv`, `.venv/bin/python` and `npm` for the corresponding commands. Visit `http://127.0.0.1:8000`. Create a **Heat & cooling** project, open **Discover scenarios → Import a reference model from JSON**, select `examples/enclosure-temperature/reference.json`, and choose **Import and run reference**. Select the reference, enter “The enclosure reaches 330 K”, choose **Run what-if tests**, then **Compare replays**. The two solver peaks are 310 K and 320 K. [Reference model and physical assumptions](https://github.com/PerynnNeo/FailureForge/tree/a8f2406cc21cbbd77dd91b06f80cf28ddc0ed641/examples/enclosure-temperature)
