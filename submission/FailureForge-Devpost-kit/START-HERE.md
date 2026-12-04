# Submit FailureForge to Kiroween 2026

**Submission deadline — 5 December 2026 at 6:00 a.m. Singapore time**, equivalent to 4 December at 2:00 p.m. Pacific. The event requires a publicly visible YouTube video under three minutes, a working application or downloadable test build, the public repository, and an explanation of how the entrant used Kiro. [Official rules, sections 5 and 6](https://kiroween.devpost.com/rules)

**Media rights to confirm before submitting.** A cookies-box prop in the bowl scene comes from NVIDIA’s HOPE dataset under CC BY-NC-SA 4.0. The competition asks entrants to have permission for submitted third-party material and allows the organizers to promote the entry. The prepared credits identify the asset and its terms. Confirm that your intended use is covered before making the rights declaration. [HOPE license](https://github.com/swtyree/hope-dataset#license) · [Kiroween rules, section 7](https://kiroween.devpost.com/rules)

## 1. Upload the bowl-robot film to YouTube

Upload **FailureForge-demo.mp4** (2 minutes 29.5 seconds). Copy the title, description and chapters from [youtube.md](youtube.md). Choose English as the video language, upload [captions.en.srt](captions.en.srt) with timing, and use [youtube-thumbnail.jpg](youtube-thumbnail.jpg) as the custom thumbnail if your channel has access. Set visibility to **Public** and copy the public watch URL into Devpost.

## 2. Give judges the runnable build

The packaged simulation engine is based on public commit `a8f2406cc21cbbd77dd91b06f80cf28ddc0ed641`. The attached ZIP includes the locally updated web interface. When creating the public release, choose the matching source revision if you have published the interface changes. A suggested tag is `kiroween-2026-demo`. Attach **FailureForge-judge-build.zip** as an asset and use its actual public download URL in Devpost’s **Try it out / functional application** field. Choose the attached judge ZIP when sharing the link. It includes the recorded experiments and prebuilt web interface. [Repository releases](https://github.com/PerynnNeo/FailureForge/releases)

**Judging instructions to paste**

> Download and extract FailureForge-judge-build.zip. Open a terminal in the extracted `FailureForge-judge` folder and run `python START.py` with Python 3.11–3.13, or `python3 START.py` on macOS or Linux. The first launch downloads dependencies and opens a browser guide. Choose **Open the bowl case** to inspect the matching start, replay both outcomes, and switch between main and wrist cameras. Choose **Inspect the bowl campaign** to see how the camera shift was found. Recorded replays run on an ordinary desktop. For a new simulation on the CPU, follow the thermal comparison instructions. Fresh robot-policy inference requires the configured GPU environment. No account is needed.

See the [testing guide](JUDGE-TESTING.md) for more detail and a source-build alternative.

## 3. Complete the Devpost form

| Field | Material to use |
| --- | --- |
| Project name | FailureForge |
| Elevator pitch, project story, built-with list and use of Kiro | Copy the matching sections from [entry.md](entry.md), including the media credits. Use its separate Kiro answer if the form asks for one. |
| Main category | **Frankenstein**. A vision-language robot controller, physics simulator and experiment workbench operate together. |
| Bonus | **Best Demo** if offered. Select team-specific prizes only if your team qualifies. |
| Source code | [PerynnNeo/FailureForge](https://github.com/PerynnNeo/FailureForge) |
| Functional application and demo video | The public judge ZIP download URL and public YouTube watch URL from the steps above. |
| Project image | [devpost-cover.jpg](devpost-cover.jpg) |
| Gallery | [Bowl replay](gallery-bowl.png), [lift threshold crossing](gallery-lift-crossing.png), and [thermal limit](gallery-thermal-limit.png). Captions are at the end of [entry.md](entry.md). |
| Entrant details | Fill in the actual team members and answer eligibility and consent fields from your records. |


Open both public links in a signed-out window. Confirm that the build downloads and the video plays, then use **Submit** on the event page and check that the entry shows as submitted to Kiroween 2026. [Kiroween on Devpost](https://kiroween.devpost.com/)
